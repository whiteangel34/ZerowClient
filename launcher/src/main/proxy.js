'use strict';
// Private connection: the game reaches servers through the player's SOCKS5 proxy (a VPN provider's
// SOCKS5 server, their own server, ...), so servers only see the proxy's IP address.
// The password is encrypted with the Windows login (secure-store.js) and handed to the game over the
// local launcher link, never on the command line.
const net = require('net');
const path = require('path');
const { P } = require('./paths');
const secure = require('./secure-store');

const passFile = () => path.join(P.root, 'proxy.key');
let passMem = '';   // when Windows encryption is unavailable: this session only

function getPassword() {
  if (passMem) return passMem;
  return (secure.read(passFile()).text || '');
}

function setPassword(pass) {
  if (!pass) { passMem = ''; secure.shred(passFile()); return; }
  passMem = secure.write(passFile(), String(pass)) ? '' : String(pass);
}

const HOST_RE = /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*|\d{1,3}(?:\.\d{1,3}){3}|\[?[0-9a-fA-F:]+\]?)$/;

/** The proxy the game should use, or null when private connection is off. Throws on bad settings. */
function fromSettings(s) {
  if (!s.privateConnection) return null;
  const host = String(s.proxyHost || '').trim();
  const port = Number(s.proxyPort);
  if (!host || !HOST_RE.test(host)) throw new Error('Private connection is on, but the proxy address is missing or invalid (Settings → Privacy).');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Private connection is on, but the proxy port is invalid (Settings → Privacy).');
  return { host: host.replace(/^\[|\]$/g, ''), port, user: String(s.proxyUser || ''), pass: getPassword() };
}

/** Reads exactly n bytes from a socket. */
function reader(sock) {
  let buf = Buffer.alloc(0);
  const waiters = [];
  let ended = null;
  const pump = () => {
    while (waiters.length && buf.length >= waiters[0].n) {
      const w = waiters.shift();
      const out = buf.subarray(0, w.n); buf = buf.subarray(w.n);
      w.resolve(out);
    }
    if (ended) while (waiters.length) waiters.shift().reject(ended);
  };
  sock.on('data', (d) => { buf = Buffer.concat([buf, d]); pump(); });
  const end = (e) => { ended = e || new Error('The proxy closed the connection.'); pump(); };
  sock.on('end', () => end()); sock.on('close', () => end()); sock.on('error', (e) => end(e));
  return {
    take: (n) => new Promise((resolve, reject) => { waiters.push({ n, resolve, reject }); pump(); }),
    rest: () => { const r = buf; buf = Buffer.alloc(0); return r; },
  };
}

/** Opens a tunnel through a SOCKS5 proxy (RFC 1928/1929). Resolves with the connected socket. */
async function socksConnect(proxy, host, port, timeoutMs = 8000) {
  const sock = net.connect({ host: proxy.host, port: proxy.port });
  const timer = setTimeout(() => sock.destroy(new Error('The proxy did not answer in time.')), timeoutMs);
  try {
    await new Promise((resolve, reject) => {
      sock.once('connect', resolve);
      sock.once('error', (e) => reject(new Error(
        e.code === 'ECONNREFUSED' ? `Nothing answers at ${proxy.host}:${proxy.port} - is the proxy running and the port right?`
          : e.code === 'ENOTFOUND' ? `Can't find the proxy ${proxy.host} - check the address.`
            : `Can't reach the proxy (${e.code || e.message}).`)));
    });
    const r = reader(sock);
    const auth = !!proxy.user;
    sock.write(Buffer.from(auth ? [5, 2, 0, 2] : [5, 1, 0]));
    const [ver, method] = await r.take(2);
    if (ver !== 5) throw new Error('That address is not a SOCKS5 proxy.');
    if (method === 2) {
      if (!auth) throw new Error('The proxy needs a username and password.');
      const u = Buffer.from(proxy.user), p = Buffer.from(proxy.pass || '');
      sock.write(Buffer.concat([Buffer.from([1, u.length]), u, Buffer.from([p.length]), p]));
      const [, ok] = await r.take(2);
      if (ok !== 0) throw new Error('The proxy rejected the username or password.');
    } else if (method !== 0) throw new Error(auth ? 'The proxy refused every login method.' : 'The proxy needs a username and password.');
    const h = Buffer.from(host);
    sock.write(Buffer.concat([Buffer.from([5, 1, 0, 3, h.length]), h, Buffer.from([port >> 8, port & 255])]));
    const head = await r.take(4);
    if (head[1] !== 0) throw new Error(`The proxy could not open the connection (code ${head[1]}).`);
    const len = head[3] === 1 ? 6 : head[3] === 4 ? 18 : (await r.take(1))[0] + 2;
    await r.take(len);
    const rest = r.rest();
    sock.removeAllListeners('data'); sock.removeAllListeners('end'); sock.removeAllListeners('close'); sock.removeAllListeners('error');
    if (rest.length) sock.unshift(rest);
    return sock;
  } catch (e) {
    sock.destroy();
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * "Test": logs in to the proxy and asks a public IP echo service (through the proxy) which address
 * the world sees. echo can be overridden for tests.
 */
async function test(proxy, echo = { host: 'api.ipify.org', port: 80 }) {
  const sock = await socksConnect(proxy, echo.host, echo.port);
  try {
    sock.write(`GET / HTTP/1.1\r\nHost: ${echo.host}\r\nUser-Agent: ZerowClient\r\nConnection: close\r\n\r\n`);
    const body = await new Promise((resolve) => {
      let data = '';
      const t = setTimeout(() => resolve(data), 8000);
      sock.on('data', (d) => { data += d.toString('latin1'); if (data.length > 4096) sock.destroy(); });
      sock.on('close', () => { clearTimeout(t); resolve(data); });
      sock.on('error', () => { clearTimeout(t); resolve(data); });
    });
    const ip = (body.split('\r\n\r\n')[1] || '').trim().split(/\s/)[0];
    return { ok: true, ip: /^[0-9a-fA-F.:]{3,45}$/.test(ip) ? ip : '' };
  } finally {
    sock.destroy();
  }
}

module.exports = { fromSettings, getPassword, setPassword, socksConnect, test, HOST_RE };
