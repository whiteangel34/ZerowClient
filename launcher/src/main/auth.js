'use strict';
// Microsoft -> Xbox Live -> XSTS -> Minecraft login (device-code flow) and offline accounts.
// Tokens are encrypted with the OS key store (Windows DPAPI) through Electron's safeStorage.
const fs = require('fs');
const crypto = require('crypto');
const { P } = require('./paths');
const net = require('./net');

const MS = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const SCOPE = 'XboxLive.signin offline_access';

let safeStorage = null;
if (process.versions.electron) { try { safeStorage = require('electron').safeStorage; } catch { /* not ready */ } }

function load() {
  if (!fs.existsSync(P.accounts)) return { active: null, list: [] };
  let raw;
  try { raw = fs.readFileSync(P.accounts); } catch { return { active: null, list: [] }; }
  // encrypted (normal), or plain JSON written while Windows encryption was not available
  const tries = [];
  if (safeStorage && safeStorage.isEncryptionAvailable()) tries.push(() => safeStorage.decryptString(raw));
  tries.push(() => raw.toString('utf8'));
  for (const t of tries) {
    try {
      const store = JSON.parse(t());
      if (store && Array.isArray(store.list)) return store;
    } catch { /* next */ }
  }
  // unreadable: keep a copy instead of overwriting it with an empty list on the next save
  try { fs.copyFileSync(P.accounts, P.accounts + '.unreadable-' + Date.now()); } catch { /* ignore */ }
  return { active: null, list: [] };
}
function save(store) {
  const txt = JSON.stringify(store);
  fs.writeFileSync(P.accounts, safeStorage && safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(txt) : txt);
}

async function postForm(url, data) {
  const res = await net.fetchRetry(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(data) });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
async function postJson(url, body, headers = {}) {
  const res = await net.fetchRetry(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

const XERR = {
  2148916233: 'This Microsoft account has no Xbox profile yet. Sign in once at xbox.com, then try again.',
  2148916235: 'Xbox Live is not available in your country.',
  2148916236: 'This account needs adult verification on xbox.com (South Korea).',
  2148916237: 'This account needs adult verification on xbox.com (South Korea).',
  2148916238: 'This is a child account. An adult must add it to a Microsoft family first.',
};

/** Step 1: ask Microsoft for a device code. The user enters it at microsoft.com/link. */
async function startDeviceLogin(clientId) {
  if (!clientId) throw new Error('No Azure client ID set. See Settings > Account for the one-time setup.');
  const r = await postForm(`${MS}/devicecode`, { client_id: clientId, scope: SCOPE });
  if (r.status !== 200) throw new Error(r.json.error_description || `Microsoft login failed (${r.status}).`);
  return r.json; // { device_code, user_code, verification_uri, expires_in, interval, message }
}

/** Step 2: poll until the user finished, then turn the Microsoft token into a Minecraft session. */
async function finishDeviceLogin(clientId, dc, isCancelled = () => false) {
  let interval = (dc.interval || 5) * 1000;
  const deadline = Date.now() + dc.expires_in * 1000;
  while (Date.now() < deadline) {
    if (isCancelled()) throw new Error('Login cancelled.');
    await new Promise((r) => setTimeout(r, interval));
    const r = await postForm(`${MS}/token`, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: clientId, device_code: dc.device_code });
    if (r.status === 200) return addMicrosoft(await minecraftFromMs(r.json.access_token), r.json.refresh_token);
    const err = r.json.error;
    if (err === 'authorization_pending') continue;
    if (err === 'slow_down') { interval += 5000; continue; }
    throw new Error(r.json.error_description || err || 'Microsoft login failed.');
  }
  throw new Error('The login code expired. Try again.');
}

async function minecraftFromMs(msToken) {
  const xbl = await postJson('https://user.auth.xboxlive.com/user/authenticate', {
    Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: 'd=' + msToken },
    RelyingParty: 'http://auth.xboxlive.com', TokenType: 'JWT',
  });
  if (xbl.status !== 200) throw new Error('Xbox Live sign-in failed.');
  const xsts = await postJson('https://xsts.auth.xboxlive.com/xsts/authorize', {
    Properties: { SandboxId: 'RETAIL', UserTokens: [xbl.json.Token] },
    RelyingParty: 'rp://api.minecraftservices.com/', TokenType: 'JWT',
  });
  if (xsts.status !== 200) throw new Error(XERR[xsts.json.XErr] || 'Xbox (XSTS) authorization failed.');
  const uhs = xsts.json.DisplayClaims.xui[0].uhs;
  const mc = await postJson('https://api.minecraftservices.com/authentication/login_with_xbox', { identityToken: `XBL3.0 x=${uhs};${xsts.json.Token}` });
  if (mc.status === 403) throw new Error('Mojang has not approved this Azure app for the Minecraft API yet (see Settings > Account).');
  if (mc.status !== 200) throw new Error(`Minecraft login failed (${mc.status}).`);
  const token = mc.json.access_token;
  const prof = await net.fetchRetry('https://api.minecraftservices.com/minecraft/profile', { headers: { Authorization: 'Bearer ' + token } });
  if (prof.status === 404) throw new Error('This account does not own Minecraft: Java Edition.');
  if (!prof.ok) throw new Error(`Could not load the Minecraft profile (${prof.status}).`);
  const p = await prof.json();
  const skin = (p.skins || []).find((s) => s.state === 'ACTIVE') || (p.skins || [])[0];
  return {
    type: 'msa', uuid: p.id, name: p.name, accessToken: token, xuid: xsts.json.DisplayClaims.xui[0].xid || '',
    expires: Date.now() + (mc.json.expires_in || 86400) * 1000,
    skinUrl: skin ? skin.url : null, skinVariant: skin ? skin.variant : 'CLASSIC',
  };
}

function addMicrosoft(acc, refreshToken) {
  const store = load();
  store.list = store.list.filter((a) => a.uuid !== acc.uuid);
  store.list.push({ ...acc, refreshToken });
  store.active = acc.uuid;
  save(store);
  return publicAccount(acc);
}

/** Offline profile: same UUID the vanilla server computes for offline players. */
function offlineUuid(name) {
  const md5 = crypto.createHash('md5').update('OfflinePlayer:' + name).digest();
  md5[6] = (md5[6] & 0x0f) | 0x30;
  md5[8] = (md5[8] & 0x3f) | 0x80;
  return md5.toString('hex');
}
function addOffline(name) {
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) throw new Error('Names are 3-16 letters, digits or _.');
  const acc = { type: 'offline', uuid: offlineUuid(name), name, accessToken: '0', xuid: '' };
  const store = load();
  store.list = store.list.filter((a) => a.uuid !== acc.uuid);
  store.list.push(acc);
  store.active = acc.uuid;
  save(store);
  return publicAccount(acc);
}

/** Returns a ready-to-use session, refreshing Microsoft tokens when they are close to expiry. */
async function activeSession(clientId) {
  const store = load();
  const acc = store.list.find((a) => a.uuid === store.active);
  if (!acc) return null;
  if (acc.type === 'msa' && (!acc.expires || acc.expires - Date.now() < 10 * 60 * 1000)) {
    const r = await postForm(`${MS}/token`, { grant_type: 'refresh_token', client_id: clientId, refresh_token: acc.refreshToken, scope: SCOPE });
    if (r.status !== 200) {
      const gone = r.json && (r.json.error === 'invalid_grant' || r.json.error === 'interaction_required');
      throw new Error(gone ? 'Your Microsoft login expired. Please sign in again.'
        : `Couldn't reach Microsoft to refresh your login (${r.status}). Check your internet and try again.`);
    }
    const fresh = await minecraftFromMs(r.json.access_token);
    Object.assign(acc, fresh, { refreshToken: r.json.refresh_token || acc.refreshToken });
    save(store);
  }
  return acc;
}

function publicAccount(a) { return a && { type: a.type, uuid: a.uuid, name: a.name, skinUrl: a.skinUrl || null, skinVariant: a.skinVariant || 'CLASSIC' }; }
function listAccounts() { const s = load(); return { active: s.active, list: s.list.map(publicAccount) }; }
function setActive(uuid) { const s = load(); if (s.list.some((a) => a.uuid === uuid)) { s.active = uuid; save(s); } return listAccounts(); }
function remove(uuid) { const s = load(); s.list = s.list.filter((a) => a.uuid !== uuid); if (s.active === uuid) s.active = s.list[0] ? s.list[0].uuid : null; save(s); return listAccounts(); }

module.exports = { startDeviceLogin, finishDeviceLogin, addOffline, activeSession, listAccounts, setActive, remove, offlineUuid };
