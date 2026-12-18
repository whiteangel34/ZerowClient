'use strict';
// Downloads with hash checks, retries, atomic writes and a concurrency pool.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { P, ensure } = require('./paths');

const UA = 'ZerowClient/1.0';

// Inside the app, use Chromium's network stack (respects Windows proxy settings and
// certificate store); outside (tests) fall back to Node's fetch.
let doFetch = (...a) => fetch(...a);
if (process.versions.electron) {
  try { const { net } = require('electron'); if (net && net.fetch) doFetch = (...a) => net.fetch(...a); } catch { /* not ready */ }
}

async function fetchRetry(url, opts = {}, tries = 4) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await doFetch(url, { ...opts, headers: { 'User-Agent': UA, ...(opts.headers || {}) } });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status} for ${url}`);
      return res;
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 400 * 2 ** i));
    }
  }
  throw last;
}

// Mojang moved old file links from launcher.mojang.com to piston-data.mojang.com (same paths).
function mirrors(url) {
  const list = [url];
  if (/^https:\/\/launcher\.mojang\.com\//.test(url)) list.push(url.replace('launcher.mojang.com', 'piston-data.mojang.com'));
  if (/^https:\/\/launchermeta\.mojang\.com\//.test(url)) list.push(url.replace('launchermeta.mojang.com', 'piston-meta.mojang.com'));
  return list;
}

async function getJson(url, { cacheFor = 0, headers } = {}) {
  const cacheFile = path.join(P.cache, 'http', crypto.createHash('sha1').update(url).digest('hex') + '.json');
  if (cacheFor > 0) {
    try {
      const st = fs.statSync(cacheFile);
      if (Date.now() - st.mtimeMs < cacheFor) return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    } catch { /* no cache */ }
  }
  try {
    let res, err;
    for (const u of mirrors(url)) {
      try { res = await fetchRetry(u, { headers }, 3); if (res.ok) break; err = new Error(`HTTP ${res.status} for ${u}`); } catch (e) { err = e; res = null; }
    }
    if (!res || !res.ok) throw err;
    const json = await res.json();
    if (cacheFor > 0) { ensure(path.dirname(cacheFile)); fs.writeFileSync(cacheFile, JSON.stringify(json)); }
    return json;
  } catch (e) {
    // Offline: fall back to a stale cache if we have one
    if (fs.existsSync(cacheFile)) return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    throw e;
  }
}

function hashFile(file, algo) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash(algo);
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

// "fast": trust files whose size matches (normal launches, thousands of assets).
// "full": hash everything (Verify game files, and every fresh download).
let mode = 'fast';
function setVerifyMode(m) { mode = m; }

/** True if the file exists and matches the expected hash/size (when given). */
async function isValid(file, { sha1, sha512, size } = {}, full = mode === 'full') {
  let st;
  try { st = fs.statSync(file); } catch { return false; }
  if (!st.isFile()) return false;
  if (size != null && st.size !== size) return false;
  if (!full && size != null) return true;
  if (sha1) return (await hashFile(file, 'sha1')) === sha1.toLowerCase();
  if (sha512) return (await hashFile(file, 'sha512')) === sha512.toLowerCase();
  return st.size > 0;
}

async function download(url, dest, expect = {}, onBytes) {
  if (await isValid(dest, expect)) return false;
  ensure(path.dirname(dest));
  const tmp = dest + '.part' + process.pid;
  const urls = mirrors(url);
  let lastErr;
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetchRetry(urls[i % urls.length], {}, 2);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const out = fs.createWriteStream(tmp);
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!out.write(value)) await new Promise((r) => out.once('drain', r));
        if (onBytes) onBytes(value.length);
      }
      await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
      if (!(await isValid(tmp, expect, true))) throw new Error(`Checksum mismatch for ${path.basename(dest)}`);
      fs.renameSync(tmp, dest);
      return true;
    } catch (e) {
      lastErr = e;
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
      await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
  }
  throw lastErr;
}

/**
 * Runs download jobs with limited concurrency.
 * jobs: [{url, dest, sha1?, sha512?, size?}], progress({done, total, bytes, totalBytes, file})
 */
async function downloadAll(jobs, progress, concurrency = 16) {
  const total = jobs.length;
  const totalBytes = jobs.reduce((a, j) => a + (j.size || 0), 0);
  let done = 0, bytes = 0, idx = 0;
  const errors = [];
  async function worker() {
    while (idx < jobs.length) {
      const j = jobs[idx++];
      try {
        await download(j.url, j.dest, j, (n) => { bytes += n; });
      } catch (e) {
        errors.push(`${path.basename(j.dest)}: ${e.message}`);
      }
      done++;
      if (progress) progress({ done, total, bytes, totalBytes, file: path.basename(j.dest) });
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length || 1) }, worker));
  if (errors.length) throw new Error(`${errors.length} file(s) failed to download:\n` + errors.slice(0, 8).join('\n'));
}

module.exports = { mirrors, setVerifyMode, getJson, download, downloadAll, isValid, hashFile, fetchRetry, UA };
