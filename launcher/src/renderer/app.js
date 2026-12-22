'use strict';
/* ZerowClient UI. Talks to the main process only through window.zerow (preload). */
const Z = window.zerow;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const S = { state: null, versions: null, vfilter: new Set(['release']), vsearch: '', vshown: 120, ctab: 'mods', running: false, stats: [], crash: null };

// ---------------------------------------------------------------- universe background
(function universe() {
  const cv = $('#universe'), cx = cv.getContext('2d');
  let w, h, stars, t = 0;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function size() {
    w = cv.width = innerWidth * devicePixelRatio; h = cv.height = innerHeight * devicePixelRatio;
    stars = Array.from({ length: Math.round(w * h / 9000) }, () => ({ x: Math.random() * w, y: Math.random() * h, z: Math.random(), tw: Math.random() * 6.28 }));
  }
  function frame() {
    t += 1;
    cx.fillStyle = '#0C0C0C'; cx.fillRect(0, 0, w, h);
    // drifting nebula light in the theme colour
    const g1 = cx.createRadialGradient(w * (0.72 + 0.05 * Math.sin(t / 900)), h * 0.18, 0, w * 0.72, h * 0.18, w * 0.55);
    g1.addColorStop(0, 'rgba(242,242,242,0.10)'); g1.addColorStop(1, 'rgba(242,242,242,0)');
    cx.fillStyle = g1; cx.fillRect(0, 0, w, h);
    const g2 = cx.createRadialGradient(w * 0.15, h * (0.85 + 0.04 * Math.cos(t / 700)), 0, w * 0.15, h * 0.85, w * 0.5);
    g2.addColorStop(0, 'rgba(200,200,200,0.10)'); g2.addColorStop(1, 'rgba(200,200,200,0)');
    cx.fillStyle = g2; cx.fillRect(0, 0, w, h);
    for (const s of stars) {
      s.x -= (0.03 + s.z * 0.12) * devicePixelRatio; if (s.x < 0) s.x += w;
      const a = 0.25 + 0.55 * s.z * (0.6 + 0.4 * Math.sin(s.tw + t / 40));
      cx.fillStyle = s.z > 0.92 ? `rgba(255,255,255,${a})` : `rgba(255,255,255,${a})`;
      const r = (0.4 + s.z * 1.1) * devicePixelRatio; cx.fillRect(s.x, s.y, r, r);
    }
    if (!reduce && !document.hidden) requestAnimationFrame(frame); else setTimeout(() => requestAnimationFrame(frame), 1000);
  }
  addEventListener('resize', size); size(); frame();
})();

// ---------------------------------------------------------------- helpers
function toast(text, kind = 'info', action = null) {
  const el = document.createElement('div');
  el.className = 'toast ' + kind; el.textContent = text;
  const actions = Array.isArray(action) ? action : action ? [action] : [];
  for (const a of actions) {
    const b = document.createElement('button');
    b.className = (a.ghost ? 'ghost' : 'gold') + ' xs'; b.textContent = a.label;
    b.onclick = async () => {
      el.remove();
      try {
        const r = await call(a.call, a.arg, a.arg2);
        if (r && r.name && a.call === 'social:join') toast(r.launching ? `Starting ${r.instance} and joining ${r.name}...` : `Joining ${r.name}'s world...`, 'ok');
        else if (a.done) toast(a.done, 'ok');
      } catch { /* shown */ }
    };
    el.appendChild(b);
  }
  const life = actions.length ? 30000 : kind === 'error' ? 7000 : 3800;
  el.style.setProperty('--life', life + 'ms');
  $('#toasts').appendChild(el);
  setTimeout(() => { el.classList.add('zout'); setTimeout(() => el.remove(), 360); }, life);
}
async function call(ch, ...a) { try { return await Z.call(ch, ...a); } catch (e) { toast(e.message, 'error'); throw e; } }
const fmtMs = (ms) => { const s = Math.floor((ms || 0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const fmtPlay = (ms) => { const m = Math.floor((ms || 0) / 60000); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
const ago = (t) => { if (!t) return 'never'; const d = (Date.now() - t) / 1000; return d < 3600 ? `${Math.max(1, d / 60 | 0)} min ago` : d < 86400 ? `${d / 3600 | 0} h ago` : `${d / 86400 | 0} d ago`; };
const sel = () => S.state.instances.find((i) => i.id === S.state.selected) || S.state.instances[0];
const zerowOk = (inst) => inst.loader === 'fabric' && S.state.zerowVersions.includes(inst.version);

function headHtml(acc, cls = 'head') {
  if (acc && acc.skinUrl) {
    return `<span class="${cls}" style="background-image:url('${esc(acc.skinUrl)}');background-size:800%;background-position:14.2857% 14.2857%"></span>`;
  }
  return `<span class="${cls}">${esc((acc ? acc.name : '?')[0].toUpperCase())}</span>`;
}

// ---------------------------------------------------------------- navigation
function go(page) {
  $$('#nav > button').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
  $$('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + page));
  const btn = $(`#nav > button[data-page="${page}"]`);
  $('#navpill').style.transform = `translateY(${btn.offsetTop - 14}px)`;
  $('#navpill').style.top = '14px';
  window.ZMotion?.enterPage(page);
  if (page === 'versions') loadVersions();
  if (page === 'content') renderContent();
  if (page === 'performance') renderPerformance();
  if (page === 'settings') renderSettings();
}
$$('#nav > button').forEach((b) => b.addEventListener('click', () => go(b.dataset.page)));
$$('[data-win]').forEach((b) => b.addEventListener('click', () => Z.call('win', b.dataset.win)));
$$('[data-open]').forEach((b) => b.addEventListener('click', () => Z.call('open', b.dataset.open)));
$('#accountChip').addEventListener('click', () => go('settings'));

// ---------------------------------------------------------------- state
async function refresh() {
  S.state = await call('state');
  renderChrome();
  renderPlay();
}

function renderChrome() {
  const acc = S.state.accounts.list.find((a) => a.uuid === S.state.accounts.active);
  $('#accountChip').innerHTML = acc
    ? `${headHtml(acc)}<div><b>${esc(acc.name)}</b><small>${acc.type === 'msa' ? 'MICROSOFT' : 'OFFLINE'}</small></div>`
    : `<span class="head">+</span><div><b>Add account</b><small>NOT SIGNED IN</small></div>`;
}

// ---------------------------------------------------------------- play
function renderPlay() {
  const inst = sel();
  const s = S.state.settings;
  $('#heroName').textContent = inst.name;
  $('#heroMeta').innerHTML = [`Minecraft ${esc(inst.version)}`, inst.loader === 'fabric' ? 'Fabric' : 'Vanilla', `played ${fmtPlay(inst.playtimeMs)}`, `last ${ago(inst.lastPlayed)}`]
    .map(esc).join('<span class="dotsep">·</span>');
  const chips = [
    ['GPU ROUTING', s.gpuRouting], ['GPU FOCUS', s.gpuFocus !== false], [`JAVA ${s.ramMode === 'auto' ? 'AUTO RAM' : (s.ramMB / 1024).toFixed(1) + ' GB'}`, true], [s.gc === 'zgc' ? 'ZGC' : 'G1 TUNED', true],
    ['ZEROW ENGINE', zerowOk(inst)], ['IN-GAME UI', zerowOk(inst)], ['SHADERS', inst.shaders],
  ];
  if (inst.loader === 'fabric') chips.splice(3, 0, [inst.shaders || inst.engine === 'opengl' || inst.vulkanFailed ? 'OPENGL · SODIUM' : inst.engine === 'vulkan' ? 'VULKAN' : 'AUTO ENGINE', true]);
  $('#engineLine').innerHTML = chips.map(([t, on]) => `<span class="${on ? 'on' : ''}">${on ? '● ' : '○ '}${esc(t)}</span>`).join('');
  const pb = $('#playBtn');
  pb.classList.toggle('running', S.running);
  pb.querySelector('span').textContent = S.running ? 'RUNNING' : 'PLAY';
  $('#livePanel').hidden = !S.running;

  $('#profiles').innerHTML = S.state.instances.map((i) => `
    <div class="profile glass ${i.id === S.state.selected ? 'sel' : ''}" data-id="${esc(i.id)}">
      <h4><i class="sock">${zicon(zerowOk(i) ? 'zerow' : i.loader === 'fabric' ? 'cube' : 'play')}</i>${esc(i.name)}</h4>
      <p>${esc(i.version)} · ${fmtPlay(i.playtimeMs)}</p>
      <div class="pfoot">${i.loader === 'fabric' ? '<span class="chip fabric">FABRIC</span>' : '<span class="chip">VANILLA</span>'}${zerowOk(i) ? '<span class="chip zerow">ZEROW</span>' : ''}<button class="edit" data-edit="${esc(i.id)}">Edit</button></div>
    </div>`).join('');
  $$('#profiles .profile').forEach((el) => el.addEventListener('click', async (e) => {
    if (e.target.dataset.edit) { profileModal(S.state.instances.find((x) => x.id === e.target.dataset.edit)); return; }
    await call('instance:select', el.dataset.id); await refresh();
  }));
}

$('#playBtn').addEventListener('click', async () => {
  if (S.running) return;
  if (!S.state.accounts.active) { toast('Add an account first.', 'error'); go('settings'); return; }
  $('#playBtn').disabled = true;
  $('#reactor').classList.add('on');
  $('#progress').hidden = false;
  try { await call('launch', sel().id); } catch { stopLoading(); }
  $('#playBtn').disabled = false;
});
function stopLoading() { $('#reactor').classList.remove('on'); $('#progress').hidden = true; $('#reactorPct').textContent = ''; }
$('#killBtn').addEventListener('click', () => call('kill'));
$('#newProfileBtn').addEventListener('click', () => profileModal(null));

Z.on('progress', (p) => {
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  $('#pfill').style.width = pct + '%';
  $('#reactorPct').textContent = pct + '%';
  $('#ptext').textContent = `${p.stage}${p.total > 1 ? ` · ${p.done}/${p.total}` : ''}${p.totalBytes ? ` · ${(p.bytes / 1048576).toFixed(0)} MB` : ''}`;
});
Z.on('game-state', (g) => {
  if (g.running) { stopLoading(); S.running = true; if (g.bridge) $('#liveGpu').textContent = 'connected'; }
  else { S.running = false; S.stats = []; }
  renderPlay();
});
Z.on('stats', (m) => {
  S.stats.push(m); if (S.stats.length > 120) S.stats.shift();
  const N = window.ZMotion?.num;
  if (N) { N($('#sFps'), m.fps); N($('#sLow'), m.low1); N($('#sFrame'), +m.frameMs, { decimals: 1, suffix: ' ms' }); }
  else { $('#sFps').textContent = m.fps; $('#sLow').textContent = m.low1; $('#sFrame').textContent = (+m.frameMs).toFixed(1) + ' ms'; }
  $('#sRam').textContent = `${(m.mem / 1024).toFixed(1)} / ${(m.memMax / 1024).toFixed(1)} GB`; if (N) N($('#sCull'), m.culled); else $('#sCull').textContent = m.culled;
  $('#liveGpu').textContent = m.gpu || 'GPU';
  drawGraph();
});
function drawGraph() {
  const cv = $('#fpsGraph'), c = cv.getContext('2d');
  const W = cv.width, H = cv.height, d = S.stats.slice(-60);
  c.clearRect(0, 0, W, H);
  if (d.length < 2) return;
  const max = Math.max(60, ...d.map((x) => x.fps)) * 1.1;
  const line = (key, color, fill) => {
    c.beginPath();
    d.forEach((x, i) => { const px = (i / 59) * W, py = H - (x[key] / max) * H; i ? c.lineTo(px, py) : c.moveTo(px, py); });
    c.strokeStyle = color; c.lineWidth = 2; c.stroke();
    if (fill) { c.lineTo(((d.length - 1) / 59) * W, H); c.lineTo(0, H); c.fillStyle = fill; c.fill(); }
  };
  line('fps', '#F2F2F2', 'rgba(242,242,242,.12)');
  line('low1', 'rgba(227,227,227,.8)');
}
Z.on('toast', (t) => toast(t.text, t.kind, t.action || null));
Z.on('navigate', (p) => go(p));
// a setting changed in the game's pause menu: show it here too
Z.on('settings-changed', async () => { S.state = await call('state'); renderSettings(); });
Z.on('crash', (r) => { S.crash = r; $('#crashBadge').hidden = false; renderCrash(r); go('doctor'); toast('The game crashed. The AI Doctor checked why.', 'error'); });

// media card in the sidebar
let mediaState = null;
Z.on('media', (m) => { mediaState = m; renderMedia(); });
function renderMedia() {
  const m = mediaState;
  $('#nowPlaying').hidden = !(m && m.title);
  if (!m || !m.title) return;
  $('#npTitle').textContent = m.title; $('#npArtist').textContent = m.source ? `${m.artist || ''}${m.artist ? ' · ' : ''}${m.source}` : m.artist;
  $('#npCover').src = m.cover ? 'data:image/png;base64,' + m.cover : 'assets/icon.png';
  const pos = m.playing ? m.posMs + (Date.now() - m.at) : m.posMs;
  $('#npFill').style.width = (m.durMs ? Math.min(100, (pos / m.durMs) * 100) : 0) + '%';
  $('#npPos').textContent = fmtMs(Math.min(pos, m.durMs || pos)); $('#npDur').textContent = fmtMs(m.durMs);
}
setInterval(renderMedia, 1000);

// ---------------------------------------------------------------- profile modal
async function profileModal(inst) {
  if (!S.versions) await loadVersions(true);
  const isNew = !inst;
  inst = inst || { name: 'New profile', version: S.versions.latest.release, loader: 'fabric', shaders: false };
  const opts = S.versions.versions.filter((v) => v.type === 'release' || S.state.settings.showSnapshots).slice(0, 400)
    .map((v) => `<option value="${esc(v.id)}" ${v.id === inst.version ? 'selected' : ''}>${esc(v.id)}${v.zerow ? '  ✦ Zerow' : v.fabric ? '  · Fabric' : ''}</option>`).join('');
  modal(`
    <h3>${isNew ? 'New profile' : 'Edit profile'}</h3>
    <div class="row"><label>Name</label><input class="field" id="mName" value="${esc(inst.name)}" maxlength="32"></div>
    <div class="row"><label>Version</label><select id="mVer">${opts}</select></div>
    <div class="row"><label>Loader<small>Fabric is needed for mods and the Zerow in-game engine.</small></label><div class="seg" id="mLoader"><button data-v="vanilla">Vanilla</button><button data-v="fabric">Fabric</button></div></div>
    <div class="row"><label>Folder</label><button class="ghost sm" id="mFolder" ${isNew ? 'disabled' : ''}>Open</button></div>
    <div class="foot">${isNew ? '' : '<button class="ghost danger sm" id="mDel">Delete</button>'}<button class="ghost sm" id="mCancel">Cancel</button><button class="gold sm" id="mSave">Save</button></div>`);
  let loader = inst.loader;
  const seg = $('#mLoader');
  const paint = () => $$('button', seg).forEach((b) => b.classList.toggle('on', b.dataset.v === loader));
  $$('button', seg).forEach((b) => b.addEventListener('click', () => { loader = b.dataset.v; paint(); }));
  paint();
  $('#mCancel').onclick = closeModal;
  if (!isNew) {
    $('#mFolder').onclick = () => call('instance:openFolder', inst.id);
    $('#mDel').onclick = async () => { if (confirm(`Delete the profile "${inst.name}"? Its folder stays on disk.`)) { await call('instance:remove', inst.id); closeModal(); refresh(); } };
  }
  $('#mSave').onclick = async () => {
    const version = $('#mVer').value;
    const v = S.versions.versions.find((x) => x.id === version);
    if (loader === 'fabric' && v && !v.fabric) { toast(`Fabric is not available for ${version}. Use Vanilla.`, 'error'); return; }
    const saved = await call('instance:save', { ...inst, name: $('#mName').value.trim() || 'Profile', version, loader });
    if (isNew) await call('instance:select', saved.id);
    closeModal(); refresh();
  };
}
function modal(html) {
  const m = $('#modal');
  clearTimeout(m._zt); m.classList.remove('zclosing');
  $('#modalBox').innerHTML = html; m.hidden = false;
}
function closeModal() {
  const m = $('#modal');
  if (m.hidden || m.classList.contains('zclosing')) return;
  m.classList.add('zclosing');
  m._zt = setTimeout(() => { m.hidden = true; m.classList.remove('zclosing'); }, 220);
}
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

// ---------------------------------------------------------------- versions
async function loadVersions(silent) {
  if (!S.versions) {
    try { S.versions = await Z.call('versions', false); } catch (e) { if (!silent) $('#vlist').innerHTML = `<div class="empty">Could not load versions: ${esc(e.message)}</div>`; return; }
  }
  renderVersions();
}
$$('#vfilters button').forEach((b) => b.addEventListener('click', () => {
  b.classList.toggle('on');
  S.vfilter = new Set($$('#vfilters button.on').map((x) => x.dataset.t));
  S.vshown = 120; renderVersions();
}));
$('#vsearch').addEventListener('input', (e) => { S.vsearch = e.target.value.trim().toLowerCase(); S.vshown = 120; renderVersions(); });
function renderVersions() {
  if (!S.versions) return;
  const list = S.versions.versions.filter((v) => S.vfilter.has(v.type) && (!S.vsearch || v.id.toLowerCase().includes(S.vsearch)));
  const typeChip = (t) => (t === 'release' ? '' : t === 'snapshot' ? '<span class="chip snapshot">SNAPSHOT</span>' : `<span class="chip old">${t === 'old_beta' ? 'BETA' : 'ALPHA'}</span>`);
  $('#vlist').innerHTML = list.slice(0, S.vshown).map((v) => `
    <div class="vrow"><b>${esc(v.id)}</b>
      <span class="chips">${typeChip(v.type)}${v.fabric ? '<span class="chip fabric">FABRIC</span>' : ''}${v.zerow ? '<span class="chip zerow">ZEROW</span>' : ''}</span>
      <time>${esc((v.releaseTime || '').slice(0, 10))}</time>
      <button class="ghost sm" data-v="${esc(v.id)}"><span class="bi">${zicon('plus')}</span>Profile</button></div>`).join('')
    + (list.length > S.vshown ? `<button class="ghost sm more" id="vmore">Show more (${list.length - S.vshown})</button>` : '')
    + (list.length ? '' : '<div class="empty">No versions match.</div>');
  $$('#vlist button[data-v]').forEach((b) => b.addEventListener('click', async () => {
    const v = S.versions.versions.find((x) => x.id === b.dataset.v);
    const saved = await call('instance:save', { name: `${v.id}${v.fabric ? '' : ' Vanilla'}`, version: v.id, loader: v.fabric ? 'fabric' : 'vanilla' });
    await call('instance:select', saved.id); await refresh();
    toast(`Profile for ${v.id} created.`, 'ok'); go('play');
  }));
  const more = $('#vmore'); if (more) more.onclick = () => { S.vshown += 200; renderVersions(); };
}

// ---------------------------------------------------------------- sliders & toggles
function buildSlider(el, value, onChange, { disabled } = {}) {
  const min = +el.dataset.min, max = +el.dataset.max, step = +el.dataset.step, unit = el.dataset.unit || '';
  const label = el.dataset.label || ({ ramMB: 'Memory', renderDistance: 'Render distance', simulationDistance: 'Simulation distance', maxFps: 'Max FPS', fov: 'Field of view',
    entityDistance: 'Entity render distance', blockEntityDistance: 'Chest & sign distance', particleLimit: 'Particle limit', unfocusedFps: 'FPS when tabbed out' })[el.dataset.key] || el.dataset.key;
  el.innerHTML = `<div class="shead"><span>${esc(label)}</span><b></b></div><div class="track"><div class="rail"></div><div class="ticks"></div><div class="fill"></div><div class="knob"></div></div>`;
  el.classList.toggle('disabled', !!disabled);
  const track = $('.track', el);
  let v = value;
  const show = () => {
    const p = (v - min) / (max - min);
    $('.fill', el).style.width = p * 100 + '%'; $('.knob', el).style.left = p * 100 + '%';
    let txt = el.dataset.key === 'ramMB' ? (v / 1024).toFixed(v % 1024 ? 2 : 0) : String(v), u = el.dataset.key === 'ramMB' ? 'GB' : unit;
    if (el.dataset.maxLabel && v >= max) { txt = el.dataset.maxLabel; u = ''; }
    if (el.dataset.minLabel && v <= min) { txt = el.dataset.minLabel; u = ''; }
    $('.shead b', el).innerHTML = `${esc(txt)}<small>${esc(u)}</small>`;
  };
  const fromX = (x) => {
    const r = track.getBoundingClientRect();
    const raw = min + Math.min(1, Math.max(0, (x - r.left) / r.width)) * (max - min);
    return Math.min(max, Math.max(min, Math.round(raw / step) * step));
  };
  let commit;
  const set = (nv, final) => { if (nv !== v) { v = nv; show(); } clearTimeout(commit); commit = setTimeout(() => onChange(v), final ? 0 : 250); };
  track.addEventListener('pointerdown', (e) => {
    track.setPointerCapture(e.pointerId); el.classList.add('drag'); set(fromX(e.clientX));
    const move = (ev) => set(fromX(ev.clientX));
    const up = () => { el.classList.remove('drag'); track.removeEventListener('pointermove', move); track.removeEventListener('pointerup', up); set(v, true); };
    track.addEventListener('pointermove', move); track.addEventListener('pointerup', up);
  });
  track.tabIndex = 0;
  track.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { set(Math.min(max, v + step), true); e.preventDefault(); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { set(Math.max(min, v - step), true); e.preventDefault(); }
  });
  show();
}

function bindToggle(el, on, onChange) {
  el.classList.toggle('on', !!on);
  el.onclick = () => { const nv = !el.classList.contains('on'); el.classList.toggle('on', nv); onChange(nv); };
}
function bindSeg(el, value, onChange) {
  $$('button', el).forEach((b) => {
    b.classList.toggle('on', b.dataset.v === String(value));
    b.onclick = () => { $$('button', el).forEach((x) => x.classList.toggle('on', x === b)); onChange(b.dataset.v); };
  });
}
async function setSetting(patch) { S.state.settings = await call('settings:set', patch); renderPlay(); }

// ---------------------------------------------------------------- performance page
async function renderEngine() {
  const inst = sel();
  $('#engineProfile').textContent = `· ${inst.name}`;
  const fabric = inst.loader === 'fabric';
  $('#engineSeg').classList.toggle('disabled', !fabric);
  bindSeg($('#engineSeg'), inst.engine || 'auto', async (v) => {
    Object.assign(inst, await call('instance:save', { id: inst.id, engine: v, ...(v !== 'opengl' ? { vulkanFailed: false } : {}) }));
    renderEngine(); renderPlay();
  });
  bindToggle($('#boostToggle'), inst.boost !== false, async (v) => { Object.assign(inst, await call('instance:save', { id: inst.id, boost: v })); renderEngine(); });
  const p = await call('engine:preview', inst.id);
  const names = { vulkan: 'VULKAN', opengl: 'OPENGL · SODIUM', vanilla: 'VANILLA', own: 'YOUR OWN MODS' };
  const st = $('#engineStatus');
  st.dataset.engine = p.engine;
  $('.engname', st).textContent = names[p.engine] || p.engine;
  $('.engwhy', st).textContent = !fabric ? 'Engines need a Fabric profile.' : p.reason + (p.vulkan ? '' : ' · no Vulkan driver detected');
  $('.engmods', st).innerHTML = p.mods.map((m) => `<span>${esc(m)}</span>`).join('');
  // what Auto measured on this PC (FPS in real gameplay)
  const m = p.measured || {};
  const box = $('#engineMeasure');
  box.hidden = !(m.vulkan || m.opengl) || !fabric;
  const top = Math.max(m.vulkan ? m.vulkan.fps : 0, m.opengl ? m.opengl.fps : 0, 1);
  $('.engbars', box).innerHTML = [['VULKAN', m.vulkan], ['OPENGL', m.opengl]].map(([n, x]) =>
    `<div class="engbar ${x && x.fps === top ? 'best' : ''}"><small>${n}</small><i><b style="width:${x ? (x.fps / top * 100).toFixed(1) : 0}%"></b></i><em>${x ? Math.round(x.fps) + ' FPS' : 'not measured yet'}</em></div>`).join('');
  $('#remeasure').onclick = async () => { Object.assign(inst, await call('instance:save', { id: inst.id, engineFps: null, engine: 'auto', vulkanFailed: false })); toast('Auto measures both engines again over your next two sessions.', 'ok'); renderEngine(); };
}

$('#maxPerf').addEventListener('click', async () => {
  const r = await call('perf:max', sel().id);
  S.state = await call('state');
  toast(r.changes.length ? `Max performance on: ${r.changes.join(', ')}. Nothing you see changes.` : 'Everything is already at max performance.', 'ok');
  renderPerformance(); renderPlay();
});

async function renderPerformance() {
  renderEngine();
  const s = S.state.settings, inst = sel();
  $('#perfProfileName').textContent = `· ${inst.name}`;
  const rec = await call('ram:recommend', { modded: inst.loader !== 'vanilla', shaders: inst.shaders });
  $('#ramHint').textContent = `recommended ${(rec / 1024).toFixed(1)} GB · PC has ${(S.state.system.ramMB / 1024).toFixed(0)} GB`;
  const ramEl = $('[data-key="ramMB"]');
  ramEl.dataset.max = String(Math.min(32768, Math.floor(S.state.system.ramMB * 0.75 / 256) * 256));
  const drawRam = () => buildSlider(ramEl, s.ramMode === 'auto' ? rec : s.ramMB, (v) => setSetting({ ramMB: v, ramMode: 'manual' }), { disabled: s.ramMode === 'auto' });
  bindSeg($('#ramMode'), s.ramMode, async (v) => { await setSetting({ ramMode: v }); s.ramMode = v; drawRam(); });
  drawRam();
  $$('[data-setting]').forEach((el) => {
    const k = el.dataset.setting;
    if (el.classList.contains('toggle')) bindToggle(el, s[k], (v) => setSetting({ [k]: v }));
    else if (el.classList.contains('seg')) bindSeg(el, s[k], (v) => setSetting({ [k]: v === 'true' ? true : v === 'false' ? false : v }));
  });
  $$('.slider[data-scope="settings"]').forEach((el) => { if (el.dataset.key !== 'ramMB') buildSlider(el, s[el.dataset.key], (v) => setSetting({ [el.dataset.key]: v })); });

  // per-profile game options
  const defaults = { renderDistance: 12, simulationDistance: 8, maxFps: 260, fov: 70, enableVsync: false };
  const o = { ...defaults, ...(inst.options || {}) };
  const saveOpt = async (patch) => { const next = await call('instance:save', { id: inst.id, preset: null, options: { ...o, ...patch } }); Object.assign(inst, next); Object.assign(o, next.options); bindSeg($('#presetSeg'), '', applyPreset); };
  const applyPreset = async (p) => {
    if (!p) return;
    const vals = { balanced: [12, 8, 260, false], competitive: [8, 6, 260, false], potato: [5, 5, 260, false] }[p];
    const options = { ...o, renderDistance: vals[0], simulationDistance: vals[1], maxFps: vals[2], enableVsync: vals[3] };
    Object.assign(inst, await call('instance:save', { id: inst.id, preset: p, options }));
    renderPerformance();
  };
  bindSeg($('#presetSeg'), inst.preset || '', applyPreset);
  $$('.slider[data-scope="options"]').forEach((el) => buildSlider(el, o[el.dataset.key], (v) => saveOpt({ [el.dataset.key]: v })));
  bindToggle($('[data-option="enableVsync"]'), o.enableVsync, (v) => saveOpt({ enableVsync: v }));

  // detected GPUs + power plan
  Z.call('perf:gpus').then((gpus) => {
    $('#gpuList').innerHTML = (gpus || []).map((g) => `<div><i class="sock">${zicon('gpu')}</i>${esc(g.name)}<span class="chip ${/intel|radeon\(tm\) graphics|vega \d+ graphics/i.test(g.name) ? '' : 'zerow'}">${/intel|radeon\(tm\) graphics|vega \d+ graphics/i.test(g.name) ? 'INTEGRATED' : 'DEDICATED'}</span></div>`).join('')
      || '<div>GPU list is shown on Windows.</div>';
  }).catch(() => {});
  Z.call('perf:power').then((p) => { $('#powerPlan').textContent = p ? p.name : '–'; }).catch(() => {});
}

// ---------------------------------------------------------------- content page
$$('#ctabs button').forEach((b) => b.addEventListener('click', () => {
  $$('#ctabs button').forEach((x) => x.classList.toggle('on', x === b)); S.ctab = b.dataset.k; renderContent();
}));
async function renderContent() {
  const inst = sel();
  $('#contentProfile').textContent = `· ${inst.name} (${inst.version})`;
  const kind = S.ctab;
  $('#reloadLive').hidden = !(S.running && kind !== 'mods');
  $('#shaderSupport').hidden = kind !== 'shaderpacks';
  if (kind === 'shaderpacks') bindToggle($('#shaderToggle'), inst.shaders, async (v) => {
    if (inst.loader !== 'fabric') { toast('Shader support needs a Fabric profile.', 'error'); $('#shaderToggle').classList.remove('on'); return; }
    Object.assign(inst, await call('instance:save', { id: inst.id, shaders: v }));
    toast(v ? 'Iris + Sodium are installed on the next launch.' : 'Iris + Sodium are removed on the next launch.', 'ok');
  });
  const items = await call('content:list', inst.id, kind);
  $('#items').innerHTML = items.map((m) => `
    <div class="item glass ${m.enabled ? '' : 'off'}">
      ${m.icon ? `<img src="${m.icon}" alt="">` : `<span class="noicon">${zicon(kind === 'mods' ? 'cube' : kind === 'shaderpacks' ? 'sun' : 'layers')}</span>`}
      <div class="meta"><b>${esc(m.name)}${m.version ? ` <span class="num" style="display:inline;font-size:12px">${esc(m.version)}</span>` : ''}</b>
        <span>${m.managed ? 'Installed by Shader support · ' : ''}${m.pending ? `Applies after the game closes (${esc(m.pending)}) · ` : ''}${esc(m.description || m.file)}</span></div>
      ${m.managed ? '' : `<div class="toggle ${m.enabled ? 'on' : ''}" data-file="${esc(m.file)}"></div><button class="x" data-del="${esc(m.file)}" title="Delete">✕</button>`}
    </div>`).join('') || `<div class="empty">Nothing here yet.</div>`;
  $$('#items .toggle').forEach((t) => t.addEventListener('click', async () => {
    const on = !t.classList.contains('on');
    const r = await call('content:toggle', inst.id, kind, t.dataset.file, on);
    if (r.queued) toast('The game is running: this change applies when it closes.');
    renderContent();
  }));
  $$('#items [data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm(`Delete ${b.dataset.del}?`)) return;
    const r = await call('content:remove', inst.id, kind, b.dataset.del);
    if (r.queued) toast('The game is running: the file is deleted when it closes.');
    renderContent();
  }));
}
$('#addFiles').addEventListener('click', async () => { const r = await call('content:pick', sel().id, S.ctab); afterImport(r); });
$('#openFolder').addEventListener('click', () => call('instance:openFolder', sel().id, S.ctab));
$('#reloadLive').addEventListener('click', async () => { await call('content:reload', S.ctab); toast(S.ctab === 'shaderpacks' ? 'Shaders reloading in game.' : 'Resource packs reloading in game.', 'ok'); });
$('#relaunchBtn').addEventListener('click', () => call('content:relaunch'));

function afterImport(added) {
  if (!added || !added.length) return;
  const ok = added.filter((a) => a.kind);
  for (const a of added.filter((x) => !x.kind)) toast(`${a.file}: ${a.error}`, 'error');
  if (ok.length) {
    const live = S.running ? ok.filter((a) => a.kind !== 'mods').length : 0;
    const mods = S.running ? ok.filter((a) => a.kind === 'mods').length : 0;
    toast(`Added ${ok.length} file(s).${live ? ` ${live} loading in game now.` : ''}${mods ? ` ${mods} mod(s) need a quick relaunch.` : ''}`, 'ok');
    if (mods) { $('#stagedBar').hidden = false; $('#stagedBadge').hidden = false; $('#stagedBadge').textContent = mods; }
  }
  renderContent();
}

// drag & drop anywhere in the window
let dragDepth = 0;
addEventListener('dragenter', (e) => { if ([...e.dataTransfer.types].includes('Files')) { dragDepth++; $('#dropOverlay').hidden = false; } });
addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#dropOverlay').hidden = true; } });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', async (e) => {
  e.preventDefault(); dragDepth = 0; $('#dropOverlay').hidden = true;
  const files = [...e.dataTransfer.files].map((f) => Z.pathFor(f)).filter(Boolean);
  if (!files.length) return;
  afterImport(await call('content:import', sel().id, files));
});

// ---------------------------------------------------------------- doctor
function findingHtml(f, withActions = true) {
  return `<div class="finding ${esc(f.severity)}"><b>${esc(f.title)}</b><p>${esc(f.cause)}</p>
    ${f.fixes && f.fixes.length ? `<ul>${f.fixes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${withActions && f.actions && f.actions.length ? `<div class="btns">${f.actions.map((a, i) => `<button class="gold sm" data-act='${esc(JSON.stringify(a))}'>${esc(a.label)}</button>`).join('')}</div>` : ''}</div>`;
}
function bindActions(root) {
  $$('[data-act]', root).forEach((b) => b.addEventListener('click', async () => {
    const a = JSON.parse(b.dataset.act);
    await call('doctor:action', a, sel().id);
    b.textContent = '✓ Done'; b.disabled = true;
    S.state = await call('state'); renderPlay();
  }));
}
function renderCrash(r) {
  if (!r) return;
  $('#crashSub').textContent = r.exitCode != null ? `exit code ${r.exitCode}` : 'latest log';
  $('#crashOut').innerHTML = (r.description ? `<div class="suspects">Crash report says: <b>${esc(r.description)}</b></div>` : '')
    + (r.findings.map((f) => findingHtml(f)).join('') || '<div class="empty">No known cause found in the logs. Try the AI deep analysis.</div>')
    + (r.suspects && r.suspects.length ? `<div class="suspects">Mods in the crash's call stack: ${r.suspects.map((s) => `<b>${esc(s.name)}</b> (${s.n})`).join(', ')}</div>` : '');
  bindActions($('#crashOut'));
}
function aiHtml(a) {
  return `<div class="ai"><h4><span class="bi">${zicon('spark')}</span>${esc(a.summary)}<span class="conf">${esc((a.confidence || '').toUpperCase())}</span></h4><p>${esc(a.cause)}</p>
    ${(a.fixes || []).map((f) => `<div class="finding medium"><b>${esc(f.title)}</b>${f.steps && f.steps.length ? `<ul>${f.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
      ${f.action ? `<div class="btns"><button class="gold sm" data-act='${esc(JSON.stringify({ ...f.action, label: f.title }))}'>Apply fix</button></div>` : ''}</div>`).join('')}</div>`;
}
async function withSpinner(btn, fn) {
  const t = btn.textContent; btn.disabled = true; btn.textContent = 'Thinking…';
  try { await fn(); } finally { btn.disabled = false; btn.textContent = t; }
}
$('#scanLatest').addEventListener('click', async () => { S.crash = await call('doctor:scanLatest', sel().id); renderCrash(S.crash); });
$('#aiCrash').addEventListener('click', (e) => withSpinner(e.target, async () => {
  if (!S.crash) S.crash = await call('doctor:scanLatest', sel().id);
  const a = await call('doctor:ask', { kind: 'crash', instanceId: sel().id });
  $('#aiCrashOut').innerHTML = aiHtml(a); bindActions($('#aiCrashOut'));
}));
$('#runPerf').addEventListener('click', async () => {
  const r = await call('doctor:performance', sel().id);
  $('#perfOut').innerHTML = r.findings.map((f) => findingHtml(f)).join(''); bindActions($('#perfOut'));
});
$('#aiPerf').addEventListener('click', (e) => withSpinner(e.target, async () => {
  const a = await call('doctor:ask', { kind: 'performance', instanceId: sel().id });
  $('#aiPerfOut').innerHTML = aiHtml(a); bindActions($('#aiPerfOut'));
}));
async function ask() {
  const q = $('#askInput').value.trim(); if (!q) return;
  $('#askInput').value = '';
  const chat = $('#chat');
  chat.insertAdjacentHTML('beforeend', `<div class="q">${esc(q)}</div>`);
  const ph = document.createElement('div'); ph.className = 'a'; ph.textContent = 'Thinking…'; chat.appendChild(ph); chat.scrollTop = chat.scrollHeight;
  try {
    const a = await Z.call('doctor:ask', { kind: S.crash ? 'question+crash' : 'question', question: q, instanceId: sel().id });
    ph.innerHTML = `<b>${esc(a.summary)}</b>${a.cause ? `<p>${esc(a.cause)}</p>` : ''}${(a.fixes || []).map((f) => `<div><b>→ ${esc(f.title)}</b>${(f.steps || []).map((s) => `<div>· ${esc(s)}</div>`).join('')}</div>`).join('')}`;
  } catch (e) { ph.textContent = e.message; }
  chat.scrollTop = chat.scrollHeight;
}
$('#askBtn').addEventListener('click', ask);
$('#askInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') ask(); });

// ---------------------------------------------------------------- settings
function renderSettings() {
  const s = S.state.settings;
  const accs = S.state.accounts;
  $('#accounts').innerHTML = accs.list.map((a) => `<div class="acc ${a.uuid === accs.active ? 'on' : ''}" data-uuid="${esc(a.uuid)}">${headHtml(a)}<div><b>${esc(a.name)}</b><small>${a.type === 'msa' ? 'MICROSOFT' : 'OFFLINE'}</small></div><button class="ghost danger sm" data-rm="${esc(a.uuid)}">Remove</button></div>`).join('')
    || '<div class="empty">No account yet.</div>';
  $$('#accounts .acc').forEach((el) => el.addEventListener('click', async (e) => {
    if (e.target.dataset.rm) { await call('account:remove', e.target.dataset.rm); }
    else await call('account:select', el.dataset.uuid);
    await refresh(); renderSettings();
  }));
  $$('#page-settings [data-setting]').forEach((el) => {
    const k = el.dataset.setting;
    if (el.classList.contains('toggle')) bindToggle(el, s[k], (v) => setSetting(k === 'musicWidget' ? { musicWidget: v, clockWidget: v, profileWidget: v } : { [k]: v }));
    else bindSeg(el, s[k], (v) => setSetting({ [k]: v === 'true' ? true : v === 'false' ? false : v }));
  });
  $$('[data-setting-text]').forEach((el) => { el.value = s[el.dataset.settingText] || ''; el.onchange = () => setSetting({ [el.dataset.settingText]: el.value.trim() }); });
  $('#keyState').textContent = s.hasAiKey ? 'saved' : 'not set';
  $('#proxyPassState').textContent = s.hasProxyPass ? 'saved' : 'not set';
  if (document.activeElement !== $('#proxyPort')) $('#proxyPort').value = s.proxyPort || '';
}
$('#saveKey').addEventListener('click', async () => { await call('ai:setKey', $('#aiKey').value.trim()); $('#aiKey').value = ''; S.state = await call('state'); renderSettings(); toast('Saved.', 'ok'); });
$('#openData').addEventListener('click', () => call('data:openFolder'));
$('#proxyPort').addEventListener('change', () => {
  const v = Number($('#proxyPort').value.trim());
  if (!Number.isInteger(v) || v < 1 || v > 65535) { toast('The port is a number from 1 to 65535.', 'error'); $('#proxyPort').value = S.state.settings.proxyPort || ''; return; }
  setSetting({ proxyPort: v });
});
$('#saveProxyPass').addEventListener('click', async () => {
  await call('proxy:setPassword', $('#proxyPass').value);
  $('#proxyPass').value = '';
  S.state = await call('state'); renderSettings(); toast('Saved (encrypted).', 'ok');
});
$('#testProxy').addEventListener('click', async () => {
  const out = $('#proxyResult');
  out.textContent = 'Testing…';
  try {
    const r = await call('proxy:test');
    out.textContent = r.ok ? (r.ip ? `Works. Servers will see ${r.ip} instead of your own IP.` : 'Works: the proxy accepted the login and opened a connection.') : r.error;
    out.classList.toggle('bad', !r.ok);
  } catch (e) { out.textContent = e.message; out.classList.add('bad'); }
});
$('#offlineBtn').addEventListener('click', () => {
  modal(`<h3>Offline account</h3><p class="note">Works in singleplayer and on servers with online-mode off.</p>
    <div class="row"><label>Name</label><input class="field" id="offName" maxlength="16" placeholder="Steve"></div>
    <div class="foot"><button class="ghost sm" id="offCancel">Cancel</button><button class="gold sm" id="offAdd">Add</button></div>`);
  $('#offCancel').onclick = closeModal;
  $('#offAdd').onclick = async () => { await call('account:offline', $('#offName').value.trim()); closeModal(); await refresh(); renderSettings(); };
});
$('#msLogin').addEventListener('click', async () => {
  const box = $('#loginBox');
  const r = await call('account:msStart');
  box.hidden = false;
  box.innerHTML = `Open <b>${esc(r.url)}</b> and enter this code:<div class="code">${esc(r.code)}</div><div class="btns" style="justify-content:center"><button class="gold sm" id="msOpen">Open page</button><button class="ghost sm" id="msCancel">Cancel</button></div>`;
  $('#msOpen').onclick = () => Z.call('open', r.url);
  $('#msCancel').onclick = () => { Z.call('account:msCancel'); box.hidden = true; };
});
Z.on('login', async (r) => {
  $('#loginBox').hidden = true;
  if (r.ok) { toast(`Signed in as ${r.account.name}.`, 'ok'); await refresh(); renderSettings(); } else toast(r.error, 'error');
});

// ---------------------------------------------------------------- start
applyIcons();
refresh().then(() => { go((location.hash || '#play').slice(1)); call('doctor:lastCrash').then((r) => { if (r) { S.crash = r; renderCrash(r); } }).catch(() => {}); });

// ================================================================ friends
const F = { snap: null, sel: null, chats: new Map() };

/** 8x8 face (+ hat layer) from a skin, drawn crisp; falls back to a lettered hexagon. */
function faceUrl(skin) {
  if (!skin) return '';
  if (faceUrl.cache.has(skin)) return faceUrl.cache.get(skin);
  faceUrl.cache.set(skin, '');
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas'); c.width = 8; c.height = 8;
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
    g.drawImage(img, 8, 8, 8, 8, 0, 0, 8, 8); g.drawImage(img, 40, 8, 8, 8, 0, 0, 8, 8);
    faceUrl.cache.set(skin, c.toDataURL()); renderFriends();
  };
  img.src = skin;
  return '';
}
faceUrl.cache = new Map();

function avatar(f, size = 34) {
  const u = faceUrl(f.skin);
  const ring = f.online ? 'on' : '';
  return `<span class="fav ${ring}" style="--s:${size}px">${u ? `<img src="${u}" alt="">` : `<b>${esc((f.name || '?')[0].toUpperCase())}</b>`}<i></i></span>`;
}

function statusText(f) {
  if (!f.online) return 'Offline';
  const s = f.status || {};
  if (s.app !== 'game') return 'In the launcher';
  const v = s.version ? ` · ${s.version}` : '';
  switch (s.where) {
    case 'hosting': return `Hosting "${s.world || 'a world'}"${v}`;
    case 'singleplayer': return `Playing "${s.world || 'a world'}"${v}`;
    case 'server': return `On ${s.server || 'a server'}${v}`;
    case 'friend': return `In ${s.host || 'a friend'}'s world${v}`;
    default: return `In the menu${v}`;
  }
}

function chatAgo(t) {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : new Date(t).toLocaleDateString();
}

function renderFriends() {
  const s = F.snap;
  if (!s) return;
  const total = s.enabled ? s.friends.reduce((n, f) => n + f.unread + (f.invite ? 1 : 0), 0) + s.incoming.length + s.joinRequests.length : 0;
  $('#friendsBadge').hidden = !total; $('#friendsBadge').textContent = total;
  const off = !s.enabled;
  $('#friendsOff').hidden = !off; $('#friendsOn').hidden = off;
  if (!off) { $('#fAllowReq').classList.toggle('on', s.allowRequests !== false); $('#fShare').classList.toggle('on', s.shareActivity !== false); }
  if (off) {
    $('#friendsOffText').textContent = s.reason || 'Friends are off.';
    $('#friendsOffAction').hidden = !/Microsoft/.test(s.reason || '');
    return;
  }
  // me
  $('#fMe').innerHTML = `${avatar({ name: s.me.name, online: s.ready, skin: null }, 40)}<div><b>${esc(s.me.name)}</b><small class="${s.ready ? 'ok' : 'warn'}">${s.ready ? `ONLINE · ${s.online} FRIEND${s.online === 1 ? '' : 'S'} ONLINE` : esc(s.reason || 'CONNECTING')}</small></div>`;
  // join requests (host)
  $('#fJoinReqs').innerHTML = s.joinRequests.length ? `<h4>Wants to join your world</h4>` + s.joinRequests.map((r) => `<div class="freq"><b>${esc(r.name)}</b><button class="gold xs" data-allow="${r.uuid}">Allow</button><button class="ghost xs" data-deny="${r.uuid}">Deny</button></div>`).join('') : '';
  // friend requests
  const reqs = [...s.incoming.map((r) => ({ ...r, dir: 'in' })), ...s.outgoing.map((r) => ({ ...r, dir: 'out' }))];
  $('#fRequests').innerHTML = reqs.length ? `<h4>Requests</h4>` + reqs.map((r) => r.dir === 'in'
    ? `<div class="freq"><b>${esc(r.name)}</b><button class="gold xs" data-accept="${r.uuid}">Accept</button><button class="ghost xs" data-decline="${r.uuid}">Decline</button></div>`
    : `<div class="freq out"><b>${esc(r.name)}</b><small>Pending · they need ZerowClient open</small><button class="ghost xs" data-decline="${r.uuid}">Cancel</button></div>`).join('') : '';
  // list
  $('#fList').innerHTML = s.friends.length ? `<h4>Friends <small>${s.online} / ${s.friends.length} online</small></h4>` + s.friends.map((f) => `
    <div class="fitem ${f.uuid === F.sel ? 'sel' : ''} ${f.online ? 'on' : ''}" data-id="${f.uuid}">
      ${avatar(f)}<div class="fwho"><b>${esc(f.name)}</b><small>${esc(f.invite ? `Invited you to "${f.invite.world}"` : statusText(f))}</small></div>
      ${f.unread ? `<em class="badge">${f.unread}</em>` : f.invite ? '<em class="badge gold">!</em>' : ''}
    </div>`).join('') : '<div class="empty">No friends yet. Add one by their Minecraft name above. They need ZerowClient too.</div>';
  // hosting card
  const me = s.myStatus || {};
  const inSp = me.where === 'singleplayer' || me.where === 'hosting';
  $('#fHost').innerHTML = `<div class="fhost-l"><i class="sock" data-icon="zerow"></i><div><b>${inSp ? (s.hosting.open ? `Hosting "${esc(me.world || 'your world')}"` : `In "${esc(me.world || 'your world')}"`) : 'Your world'}</b>
    <small>${inSp ? (s.hosting.open ? 'Friends you let in are connected directly to your game.' : 'Invite a friend, or let all friends join without asking.') : 'Open a singleplayer world to invite friends.'}</small></div></div>
    <div class="fhost-r"><label>Friends can join without asking</label><div class="toggle ${s.openToFriends ? 'on' : ''}" id="fOpenToggle"></div></div>`;
  applyIcons($('#fHost'));
  $('#fOpenToggle').onclick = () => call('social:open', !s.openToFriends);
  // selected friend panel
  const f = s.friends.find((x) => x.uuid === F.sel);
  $('#fEmpty').hidden = !!f; $('#fPanel').hidden = !f;
  if (f) {
    const st = f.status || {};
    const canJoin = f.online && st.joinable;
    const canInvite = f.online && inSp;
    $('#fHead').innerHTML = `${avatar(f, 52)}<div class="fwho"><b>${esc(f.name)}</b><small class="${f.online ? 'ok' : ''}">${esc(statusText(f))}</small></div>
      <div class="factions">
        ${canJoin || f.invite ? `<button class="gold sm" data-join="${f.uuid}"><span class="bi" data-icon="join"></span>Join${f.invite ? ' invite' : ''}</button>` : ''}
        ${canInvite ? `<button class="ghost sm" data-invite="${f.uuid}"><span class="bi" data-icon="invite"></span>Invite</button>` : ''}
        <button class="ghost danger xs" data-remove="${f.uuid}" title="Remove friend">Remove</button>
      </div>`;
    applyIcons($('#fHead'));
    renderChat();
  }
}

function renderChat() {
  const msgs = F.chats.get(F.sel) || [];
  const me = F.snap.me.uuid;
  const box = $('#fChat');
  const stick = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
  box.innerHTML = msgs.length ? msgs.map((m) => `<div class="msg ${m.from === me ? 'mine' : ''}" data-id="${esc(m.id)}"><p>${esc(m.text)}</p><small>${chatAgo(m.at)}${m.from === me ? (m.delivered ? ' · delivered' : ' · sending') : ''}</small></div>`).join('')
    : '<div class="empty">No messages yet. Say hi.</div>';
  if (stick || !box._init) { box.scrollTop = box.scrollHeight; box._init = true; }
}

async function selectFriend(uuid) {
  F.sel = uuid;
  $('#fChat')._init = false;
  F.chats.set(uuid, await call('social:chat', uuid));
  renderFriends();
  setTimeout(() => $('#fSendText').focus(), 50);
}

$('#page-friends').addEventListener('click', async (e) => {
  const t = e.target.closest('button, .fitem');
  if (!t) return;
  const d = t.dataset;
  try {
    if (t.classList.contains('fitem')) return selectFriend(d.id);
    if (d.accept) { const r = await call('social:accept', d.accept); toast(`You and ${r.name} are friends now.`, 'ok'); }
    else if (d.decline) await call('social:decline', d.decline);
    else if (d.allow) await call('social:answer', d.allow, true);
    else if (d.deny) await call('social:answer', d.deny, false);
    else if (d.invite) { const r = await call('social:invite', d.invite); toast(`Invited ${r.name}.`, 'ok'); }
    else if (d.join) {
      t.disabled = true; t.classList.add('busy');
      const r = await call('social:join', d.join).finally(() => { t.disabled = false; t.classList.remove('busy'); });
      toast(r.launching ? `Starting ${r.instance} and joining ${r.name}...` : `Joining ${r.name}'s world...`, 'ok');
    } else if (d.remove) {
      const f = F.snap.friends.find((x) => x.uuid === d.remove);
      if (f && confirm(`Remove ${f.name} from your friends?`)) { await call('social:remove', d.remove); F.sel = null; }
    }
  } catch { /* toast shown */ }
});

$('#wipeLogs').addEventListener('click', async () => {
  try { const n = await call('privacy:wipeLogs'); toast(n ? `Deleted ${n} log file${n === 1 ? '' : 's'}.` : 'No logs to delete.'); } catch (e) { toast(e.message, 'error'); }
});
$('#wipeChats').addEventListener('click', () => {
  modal(`<h3>Delete chat history?</h3><p>Every friend chat on this PC is deleted. Your friends keep their own copy.</p><div class="btns"><button class="ghost sm" id="wcNo">Cancel</button><button class="gold sm danger" id="wcYes">Delete</button></div>`);
  $('#wcNo').onclick = closeModal;
  $('#wcYes').onclick = async () => { closeModal(); try { await call('privacy:wipeChats'); F.chats.clear(); toast('Chat history deleted.'); } catch (e) { toast(e.message, 'error'); } };
});
$('#fShare').addEventListener('click', async () => {
  const on = !$('#fShare').classList.contains('on');
  try { await call('social:shareActivity', on); toast(on ? 'Friends see which world or server you are in.' : 'Friends only see that you are in game.'); } catch (e) { toast(e.message, 'error'); }
});
$('#fAllowReq').addEventListener('click', async () => {
  const on = !$('#fAllowReq').classList.contains('on');
  try { await call('social:allowRequests', on); toast(on ? 'Anyone can send you friend requests.' : 'Only people you add yourself can become your friends.'); } catch (e) { toast(e.message, 'error'); }
});
$('#fAddForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('#fAddName').value.trim();
  if (!name) return;
  try { const r = await call('social:add', name); $('#fAddName').value = ''; toast(r && r.name ? `Friend request sent to ${r.name}.` : 'Friend request sent.', 'ok'); } catch { /* toast shown */ }
});
$('#fSendForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('#fSendText').value.trim();
  if (!text || !F.sel) return;
  $('#fSendText').value = '';
  try { await call('social:msg', F.sel, text); } catch { $('#fSendText').value = text; }
});
$('#friendsOffAction').addEventListener('click', () => { go('settings'); $('#msLogin').click(); });

Z.on('social', (snap) => { F.snap = snap; if (F.sel && !(snap.friends || []).some((f) => f.uuid === F.sel)) F.sel = null; renderFriends(); });
Z.on('social-chat', ({ uuid, messages }) => {
  F.chats.set(uuid, messages);
  if (uuid === F.sel && $('#page-friends').classList.contains('active')) { call('social:chat', uuid); renderChat(); }
});
call('social:state').then((snap) => { F.snap = snap; renderFriends(); }).catch(() => {});
setInterval(() => { if (F.sel && $('#page-friends').classList.contains('active')) renderChat(); }, 30000);
