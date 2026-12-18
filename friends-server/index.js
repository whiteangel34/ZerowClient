'use strict';
/**
 * ZerowClient friends broker (optional, self-hosted).
 * Only introduces players to each other (WebRTC signalling); game traffic, chat and
 * friend data never pass through it. Without it, ZerowClient uses the free public
 * PeerJS broker.
 *   PORT=9000 node index.js        ->  in ZerowClient: Settings -> Friends network
 */
const { PeerServer } = require('peer');

const port = +(process.env.PORT || process.env.SERVER_PORT || 9000);
const path = process.env.BROKER_PATH || '/zerow';
const key = process.env.BROKER_KEY || 'peerjs';

const host = process.env.BIND || '0.0.0.0';   // '::' for IPv6 + IPv4 where supported
const server = PeerServer({
  port, host, path, key,
  allow_discovery: false,           // nobody can list who is online
  alive_timeout: 60000,
  concurrent_limit: 5000,
  proxied: process.env.PROXIED === '1',
});
let online = 0;
server.on('connection', () => { online++; });
server.on('disconnect', () => { online = Math.max(0, online - 1); });
setInterval(() => { if (process.env.QUIET !== '1') console.log(`[zerow-broker] ${new Date().toISOString()} players online: ${online}`); }, 300000).unref();
server.on('error', (e) => { console.error(`[zerow-broker] ${e.message}`); process.exit(1); });
console.log(`[zerow-broker] listening on ${host}:${port}${path} (key "${key}")`);
