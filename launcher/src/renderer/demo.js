'use strict';
/* Demo mode: when the page is opened outside the desktop app (preview), this fakes the
   launcher backend with sample data so every page can be looked at and clicked through. */
if (!window.zerow) {
  const listeners = {};
  const emit = (ch, d) => (listeners[ch] || []).forEach((f) => f(d));
  const versions = [];
  const rel = ['1.21.11', '1.21.10', '1.21.9', '1.21.8', '1.21.4', '1.21.1', '1.20.6', '1.20.4', '1.20.1', '1.19.4', '1.19.2', '1.18.2', '1.17.1', '1.16.5', '1.15.2', '1.14.4', '1.12.2', '1.8.9', '1.7.10'];
  rel.forEach((id, i) => versions.push({ id, type: 'release', releaseTime: new Date(Date.UTC(2025, 11 - i, 9)).toISOString(), fabric: i < 16, installed: i < 2, zerow: id === '1.21.11' }));
  ['26.1-snapshot-1', '25w46a'].forEach((id) => versions.unshift({ id, type: 'snapshot', releaseTime: '2026-12-10T00:00:00Z', fabric: true }));
  ['b1.7.3', 'b1.6.6'].forEach((id) => versions.push({ id, type: 'old_beta', releaseTime: '2011-07-08T00:00:00Z' }));
  ['a1.2.6', 'rd-132211'].forEach((id) => versions.push({ id, type: 'old_alpha', releaseTime: '2010-12-03T00:00:00Z' }));
  const state = {
    settings: { ramMode: 'auto', ramMB: 4096, gc: 'g1', priority: 'above', gpuRouting: true, powerBoost: false, gpuFocus: true, hideFromServerLists: true, guardPacks: true, guardTransfers: true, guardLinks: true, cleanOldLogs: true, afterLaunch: 'minimize', showSnapshots: false,
      occlusionCulling: true, entityDistance: 64, blockEntityDistance: 48, particleLimit: 2000, unfocusedFps: 30, musicWidget: true, clockWidget: true, profileWidget: true, clock24h: true, fxGlass: true, fxBlur: true, fxBloom: true, fxHolo: true,
      msClientId: '', aiModel: 'claude-sonnet-5-5', hasAiKey: true, privateConnection: false, proxyHost: '', proxyPort: 1080, proxyUser: '', hasProxyPass: false },
    instances: [
      { id: 'zerow-main', name: 'Zerow', version: '1.21.11', loader: 'fabric', shaders: false, preset: 'balanced', options: { renderDistance: 12, simulationDistance: 8, maxFps: 260, fov: 70, enableVsync: false }, playtimeMs: 49 * 3600e3 + 12 * 60e3, lastPlayed: Date.now() - 2 * 3600e3 },
      { id: 'pvp', name: 'PvP 1.8.9', version: '1.8.9', loader: 'vanilla', shaders: false, preset: 'competitive', options: {}, playtimeMs: 7 * 3600e3, lastPlayed: Date.now() - 4 * 86400e3 },
      { id: 'shader', name: 'Shader showcase', version: '1.21.11', loader: 'fabric', shaders: true, preset: 'balanced', options: {}, playtimeMs: 95 * 60e3, lastPlayed: Date.now() - 9 * 86400e3 },
    ],
    selected: 'zerow-main',
    accounts: { active: 'a1', list: [{ type: 'msa', uuid: 'a1', name: 'TomboyHunters' }, { type: 'offline', uuid: 'a2', name: 'TestBot' }] },
    running: false, system: { ramMB: 32768, cpus: 16, cpu: 'AMD Ryzen 7 7800X3D', platform: 'win32' }, zerowVersions: ['1.21.11'],
  };
  const items = {
    mods: [
      { file: 'appleskin-fabric-3.0.7.jar', name: 'AppleSkin', version: '3.0.7', description: 'Food and saturation values in the HUD.', enabled: true },
      { file: 'modmenu-16.0.0.jar', name: 'Mod Menu', version: '16.0.0', description: 'Adds a mod menu to view the list of mods you have installed.', enabled: true },
      { file: 'xaeros-minimap-25.2.jar', name: "Xaero's Minimap", version: '25.2', description: 'Minimap with waypoints.', enabled: false },
    ],
    resourcepacks: [{ file: 'Faithful 32x.zip', name: 'Faithful 32x.zip', description: 'Faithful to the original, at twice the resolution.', enabled: true }, { file: 'Low Fire.zip', name: 'Low Fire.zip', description: 'Lower fire overlay for PvP.', enabled: true }],
    shaderpacks: [{ file: 'ComplementaryUnbound_r5.6.zip', name: 'ComplementaryUnbound_r5.6.zip', description: 'Shader pack', enabled: true }, { file: 'BSL_v10.0.zip', name: 'BSL_v10.0.zip', description: 'Shader pack', enabled: true }],
  };
  const crash = { exitCode: -1, description: 'Rendering overlay', findings: [
    { id: 'mixin', severity: 'high', title: 'xaerominimap broke while loading', cause: 'The mod changes game code that is different in this Minecraft version (wrong version, or clashes with another mod).', fixes: ['Update or remove xaerominimap.'], actions: [{ type: 'disableMod', modId: 'xaerominimap', label: 'Disable xaerominimap' }] },
  ], suspects: [{ id: 'xaerominimap', name: "Xaero's Minimap", n: 7 }] };
  const handlers = {
    state: () => state,
    versions: () => ({ latest: { release: '1.21.11', snapshot: '26.1-snapshot-1' }, versions }),
    'settings:set': (p) => Object.assign(state.settings, p),
    'instance:save': (inst) => {
      let i = state.instances.find((x) => x.id === inst.id);
      if (!i) { i = { id: 'i' + Date.now(), loader: 'vanilla', shaders: false, preset: 'balanced', options: {}, playtimeMs: 0, lastPlayed: 0 }; state.instances.push(i); }
      Object.assign(i, inst); return i;
    },
    'instance:select': (id) => { state.selected = id; },
    'instance:remove': (id) => { state.instances = state.instances.filter((x) => x.id !== id); state.selected = state.instances[0].id; },
    'ram:recommend': (o) => (o && o.shaders ? 5120 : 4096),
    'perf:gpus': () => [{ name: 'NVIDIA GeForce RTX 4070 Laptop GPU' }, { name: 'AMD Radeon(TM) Graphics' }],
    'perf:power': () => ({ name: 'Balanced', kind: 'balanced' }),
    'social:state': () => {
      const now = Date.now();
      return {
        enabled: true, ready: true, reason: '', me: { uuid: 'me', name: 'TomboyHunters' }, online: 3, allowRequests: true, shareActivity: true,
        friends: [
          { uuid: 'a1', name: 'Nimlot', online: true, status: { app: 'game', where: 'hosting', world: 'Hungergames Map', version: '1.21.11', joinable: true }, unread: 2, last: { text: 'come join', at: now, mine: false }, invite: { world: 'Hungergames Map', version: '1.21.11' }, skin: null },
          { uuid: 'a2', name: 'Steve_Builds', online: true, status: { app: 'game', where: 'server', server: 'play.zerow.net', version: '1.21.11' }, unread: 0, last: null, invite: null, skin: null },
          { uuid: 'a3', name: 'Alex', online: true, status: { app: 'launcher' }, unread: 0, last: null, invite: null, skin: null },
          { uuid: 'a4', name: 'Mira', online: false, status: null, unread: 0, last: null, invite: null, skin: null },
        ],
        incoming: [{ uuid: 'r1', name: 'Kai_77', at: now }], outgoing: [{ uuid: 'r2', name: 'Luna', at: now }],
        joinRequests: [], hosting: { open: false, port: 0 }, openToFriends: false,
        myStatus: { app: 'game', where: 'singleplayer', world: 'New World', version: '1.21.11', joinable: true },
      };
    },
    'social:chat': (uuid) => uuid === 'a1' ? [
      { id: '1', from: 'a1', text: 'yo, finished the arena', at: Date.now() - 600000 },
      { id: '2', from: 'me', text: 'nice! show me', at: Date.now() - 540000, delivered: true },
      { id: '3', from: 'a1', text: 'opened my world, invite sent', at: Date.now() - 60000 },
      { id: '4', from: 'a1', text: 'come join', at: Date.now() - 30000 },
    ] : [],
    'social:invite': () => ({ name: 'Nimlot' }), 'social:join': () => ({ joined: true, name: 'Nimlot', world: 'Hungergames Map' }),
    'social:add': (n) => ({ name: n }), 'social:accept': () => ({ name: 'Kai_77' }), 'social:open': () => null, 'social:allowRequests': () => null, 'social:shareActivity': () => null, 'privacy:wipeLogs': () => 3, 'proxy:setPassword': () => true, 'proxy:test': () => ({ ok: true, ip: '185.65.135.42' }), 'privacy:wipeChats': () => 12,
    'perf:max': () => { Object.assign(state.settings, { gpuRouting: true, powerBoost: true }); return { changes: ['High performance power plan'] }; },
    'engine:preview': (id) => {
      const i = state.instances.find((x) => x.id === id) || {};
      if (i.loader !== 'fabric') return { engine: 'vanilla', reason: 'Vanilla profile', mods: [], vulkan: true };
      const e = i.shaders || i.engine === 'opengl' ? 'opengl' : 'vulkan';
      const why = i.shaders ? 'Shaders on: OpenGL + Sodium + Iris' : i.engine === 'opengl' ? 'OpenGL chosen' : i.engine === 'vulkan' ? 'Vulkan chosen' : 'Fastest available';
      const mods = e === 'vulkan' ? ['VulkanMod'] : ['Sodium', ...(i.shaders ? ['Iris'] : [])];
      if (i.boost !== false) mods.push('Lithium', 'FerriteCore', 'BadOptimizations', 'Krypton', 'Moonrise', ...(e === 'opengl' ? ['ImmediatelyFast'] : []));
      return { engine: e, reason: i.engineFps !== null ? 'Measured on your PC: Vulkan 412 FPS, OpenGL 298 FPS' : why, mods, vulkan: true, measured: i.engineFps === null ? null : { vulkan: { fps: 412 }, opengl: { fps: 298 } } };
    },
    'content:list': (_id, k) => items[k],
    'content:toggle': (_id, k, f, on) => { const it = items[k].find((x) => x.file === f); if (it) it.enabled = on; return { queued: false }; },
    'content:remove': (_id, k, f) => { items[k] = items[k].filter((x) => x.file !== f); return { queued: false }; },
    'doctor:lastCrash': () => crash,
    'doctor:scanLatest': () => crash,
    'doctor:performance': () => ({ findings: [
      { id: 'wrong-gpu', severity: 'high', title: 'The game runs on your weak GPU', cause: 'Minecraft is rendering on "AMD Radeon(TM) Graphics" although you have "NVIDIA GeForce RTX 4070 Laptop GPU".', fixes: ['Turn on "Route to dedicated GPU" and restart the game.', 'Laptop: plug in the charger, some laptops lock the dedicated GPU on battery.'], actions: [{ type: 'gpuRoute', label: 'Route Java to the dedicated GPU' }] },
      { id: 'stutter', severity: 'medium', title: 'Stutter: 1% lows are much lower than average', cause: 'Average 212 FPS but 1% lows 58 FPS.', fixes: ['Lower Simulation Distance and Render Distance by 2.'], actions: [{ type: 'renderDown', label: 'Render distance -2' }] },
    ] }),
    'doctor:ask': () => new Promise((r) => setTimeout(() => r({ summary: "Xaero's Minimap is built for an older Minecraft version", cause: "The crash report shows a failed mixin from xaerominimap into the HUD renderer, which changed in 1.21.11.", confidence: 'high',
      fixes: [{ title: "Update Xaero's Minimap to its 1.21.11 build", steps: ['Download the 1.21.11 Fabric version from Modrinth.', 'Replace the old jar in Content > Mods.'], action: null }, { title: 'Disable it for now', steps: ['Play without the minimap until it is updated.'], action: { type: 'disableMod', modId: 'xaerominimap' } }] }), 900)),
    'account:msStart': () => ({ code: 'ZRW-7K4Q', url: 'https://www.microsoft.com/link' }),
    launch: () => {
      const stages = ['Fabric', 'Libraries', 'Assets', 'Java 21', 'Preparing'];
      let i = 0;
      const t = setInterval(() => {
        emit('progress', { stage: stages[Math.min(4, i / 8 | 0)], done: i % 8 + 1, total: 8 });
        if (++i > 36) {
          clearInterval(t); emit('game-state', { running: true, bridge: true });
          let k = 0; setInterval(() => emit('stats', { fps: 230 + Math.round(Math.sin(k / 3) * 25 + Math.random() * 20), low1: 140 + Math.round(Math.random() * 25), frameMs: 4.3, mem: 2100 + (k++ % 30) * 20, memMax: 4096, culled: 180 + Math.round(Math.random() * 40), gpu: 'NVIDIA GeForce RTX 4070 Laptop GPU' }), 1000);
        }
      }, 60);
    },
  };
  window.zerow = {
    call: async (ch, ...a) => { const h = handlers[ch]; return h ? h(...a) : null; },
    on: (ch, fn) => { (listeners[ch] = listeners[ch] || []).push(fn); return () => {}; },
    pathFor: () => '',
  };
  setTimeout(() => emit('media', { title: 'Midnight City', artist: 'M83', source: 'SoundCloud', playing: true, posMs: 83000, durMs: 243000, at: Date.now(), cover: '' }), 600);
}
