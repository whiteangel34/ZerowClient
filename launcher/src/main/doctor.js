'use strict';
// Zerow AI Doctor: finds why the game crashed or lags.
// Layer 1: a local rule engine (works offline, instant, no data leaves the PC).
// Layer 2 (optional): Claude reads the trimmed logs + rule findings and explains/fixes.
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const net = require('./net');

const CLASS_TO_JAVA = { 52: 8, 53: 9, 54: 10, 55: 11, 56: 12, 57: 13, 58: 14, 59: 15, 60: 16, 61: 17, 62: 18, 63: 19, 64: 20, 65: 21, 66: 22, 67: 23, 68: 24, 69: 25, 70: 26 };

// ------------------------------------------------------------------ inputs
function newestFile(dir, re, since = 0) {
  try {
    return fs.readdirSync(dir).filter((f) => re.test(f)).map((f) => path.join(dir, f))
      .filter((f) => fs.statSync(f).mtimeMs >= since).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] || null;
  } catch { return null; }
}
function readSafe(f, max = 400000) {
  try { const s = fs.readFileSync(f, 'utf8'); return s.length > max ? s.slice(0, max) : s; } catch { return ''; }
}

/** Reads fabric.mod.json from every jar: id, name, file, and top-level packages (to blame stack frames). */
function scanMods(gameDir) {
  const dir = path.join(gameDir, 'mods');
  const mods = [];
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /\.jar$/i.test(f)); } catch { return mods; }
  for (const f of files) {
    const m = { file: f, id: f.replace(/\.jar$/i, ''), name: f, packages: new Set() };
    try {
      const zip = new AdmZip(path.join(dir, f));
      const meta = zip.getEntry('fabric.mod.json');
      if (meta) {
        const j = JSON.parse(meta.getData().toString('utf8').replace(/^\uFEFF/, ''));
        m.id = j.id; m.name = j.name || j.id; m.version = j.version;
      }
      for (const e of zip.getEntries()) {
        if (!e.entryName.endsWith('.class')) continue;
        const parts = e.entryName.split('/');
        if (parts.length > 3) m.packages.add(parts.slice(0, 3).join('.'));
      }
    } catch { m.broken = true; }
    mods.push(m);
  }
  return mods;
}

function collect({ gameDir, exitCode, log = [], since = 0 }) {
  const crashFile = newestFile(path.join(gameDir, 'crash-reports'), /^crash-.*\.txt$/, since);
  const hsErr = newestFile(gameDir, /^hs_err_pid\d+\.log$/, since);
  const latest = path.join(gameDir, 'logs', 'latest.log');
  return {
    exitCode,
    crash: crashFile ? readSafe(crashFile) : '',
    crashFile,
    hsErr: hsErr ? readSafe(hsErr, 60000) : '',
    log: log.length ? log.join('\n') : readSafe(latest),
    mods: scanMods(gameDir),
  };
}

// ------------------------------------------------------------------ rules
// Each rule returns null or a finding { id, severity, title, cause, fixes:[], actions:[] }.
const RULES = [
  (c) => /Manually triggered debug crash/.test(c.crash) && {
    id: 'manual', severity: 'info', title: 'You crashed it on purpose (F3 + C)',
    cause: 'Holding F3 + C for 10 seconds makes Minecraft crash deliberately, for testing. Nothing is broken.',
    fixes: ['Just start the game again.'], actions: [],
  },
  (c) => /java\.lang\.OutOfMemoryError|Could not allocate|GC overhead limit exceeded/.test(c.all) && {
    id: 'oom', severity: 'high', title: 'Out of memory',
    cause: 'Minecraft used up all the RAM it was given.',
    fixes: ['Give the game more RAM (Performance > Memory), 1 GB more is usually enough.', 'Lower render distance, or use smaller resource packs (512x packs use a lot of RAM).'],
    actions: [{ type: 'ramPlus', label: 'Add 1 GB RAM' }],
  },
  (c) => /Could not reserve enough space for (object heap|\d+KB object heap)|Invalid maximum heap size/.test(c.all) && {
    id: 'heap', severity: 'high', title: 'Java could not reserve the RAM',
    cause: 'More RAM was requested than Windows could give Java (too high a setting, or other programs using memory).',
    fixes: ['Set Memory to Auto, or lower it.', 'Close RAM-heavy programs (browsers) before playing.'],
    actions: [{ type: 'ramAuto', label: 'Set memory to Auto' }],
  },
  (c) => {
    const m = c.all.match(/class file version (\d+)\.\d+.*?(?:up to|recognizes class file versions up to) (\d+)/);
    if (!m) return null;
    const need = CLASS_TO_JAVA[m[1]] || m[1], have = CLASS_TO_JAVA[m[2]] || m[2];
    return { id: 'java-version', severity: 'high', title: `Needs Java ${need}, ran on Java ${have}`,
      cause: 'A mod (or the game) was built for a newer Java than the one used.',
      fixes: ['Remove the mod made for a newer Minecraft version, or set Java back to Automatic in Settings.'], actions: [] };
  },
  (c) => {
    if (!/Incompatible mods? found|Mod resolution encountered an incompatible mod set|requires (?:any version|version) .* of/i.test(c.all)) return null;
    const lines = [...c.all.matchAll(/^\s*-\s*(?:Mod|Install|Remove|Replace)[^\n]{5,200}$/gim)].map((x) => x[0].trim()).slice(0, 8);
    return { id: 'fabric-deps', severity: 'high', title: 'Mods are missing something or clash',
      cause: 'Fabric found mods that need another mod, or a different version of one.',
      fixes: lines.length ? lines : ['Read the list above the crash in the log: it names the exact mod and version needed.'], actions: [] };
  },
  (c) => {
    const m = c.all.match(/Mixin apply (?:for mod (\S+) )?failed[^\n]*|InvalidInjectionException[^\n]*?\[(?:.*?)from mod ([\w-]+)\]|Critical injection failure[^\n]*?from mod ([\w-]+)/);
    if (!m) return null;
    const mod = m[1] || m[2] || m[3];
    return { id: 'mixin', severity: 'high', title: mod ? `${mod} broke while loading` : 'A mod failed to patch the game',
      cause: 'The mod changes game code that is different in this Minecraft version (wrong version, or clashes with another mod).',
      fixes: [mod ? `Update or remove ${mod}.` : 'Update or remove the mod named in the log.'],
      actions: mod ? [{ type: 'disableMod', modId: mod, label: `Disable ${mod}` }] : [] };
  },
  (c) => {
    const m = c.all.match(/Duplicate (?:mods?|mod id)[^\n]*|Mod ID [`'"]?([\w-]+)[`'"]? is present multiple times|found duplicate mod[^\n]*/i);
    return m && { id: 'dupe', severity: 'high', title: 'The same mod is installed twice',
      cause: 'Two versions of one mod are in the mods folder.', fixes: ['Delete the older copy in Content > Mods.'], actions: [] };
  },
  (c) => c.mods.some((m) => /optifine|optifabric/i.test(m.file)) && {
    id: 'optifine', severity: 'high', title: 'OptiFine does not work here',
    cause: 'OptiFine is not a Fabric mod and breaks with Zerow\'s optimizations and most Fabric mods.',
    fixes: ['Remove OptiFine. Zerow already does the FPS work, and shader packs run through Shader support.'],
    actions: c.mods.filter((m) => /optifine|optifabric/i.test(m.file)).map((m) => ({ type: 'disableFile', file: m.file, label: `Disable ${m.file}` })),
  },
  // Minecraft 26.x picks Vulkan or OpenGL itself and stops when neither starts
  (c) => /BackendCreationException|Failed to create backend (?:Vulkan|OpenGL)/.test(c.all) && {
    id: 'backend', severity: 'high', title: 'Minecraft could not start its graphics',
    cause: 'This Minecraft version tries Vulkan and then OpenGL, and your graphics driver accepted neither. Usually an old or missing driver, or Java starting on a GPU without a working driver.',
    fixes: ['Install the newest driver from NVIDIA, AMD or Intel (not Windows Update), then restart the PC.', 'Keep "Route to dedicated GPU" on (Performance).'],
    actions: [{ type: 'gpuRoute', label: 'Route Java to the dedicated GPU' }],
  },
  (c) => /VK_ERROR_\w+|vkCreateInstance|vkCreateDevice|Failed to find GPUs with Vulkan support|No suitable Vulkan|Vulkan (?:is )?not supported|org\.lwjgl\.vulkan|net\.vulkanmod\.vulkan\.\w+(?:Exception|Error)/.test(c.all) && {
    id: 'vulkan', severity: 'high', title: 'The Vulkan engine could not start',
    cause: 'VulkanMod needs a graphics card and driver with Vulkan 1.2. Your driver refused it, or the game started on a GPU without Vulkan.',
    fixes: ['ZerowClient switches this profile to the OpenGL engine (Sodium) automatically.', 'Install the newest driver from NVIDIA, AMD or Intel, then set Engine back to Auto or Vulkan.'],
    actions: [{ type: 'engine', value: 'opengl', label: 'Use the OpenGL engine' }],
  },
  (c) => /Pixel format not accelerated|WGL: The driver does not appear to support OpenGL|GLFW error 65542|No OpenGL context|OpenGL 3\.2 is not supported|GL_VERSION.*1\.1\.0/.test(c.all) && {
    id: 'opengl', severity: 'high', title: 'Graphics driver problem',
    cause: 'Java could not open OpenGL on your graphics card. Usually an old/missing driver, or Java running on the wrong GPU.',
    fixes: ['Install the newest driver from NVIDIA, AMD or Intel (not Windows Update).', 'Keep "Route to dedicated GPU" on (Performance).'],
    actions: [{ type: 'gpuRoute', label: 'Route Java to the dedicated GPU' }],
  },
  (c) => {
    const m = c.hsErr.match(/Problematic frame:[\s\S]{0,200}?\[(\w+\.dll)/i);
    if (!m && !(c.exitCode === -1073741819 || c.exitCode === 3221225477)) return null;
    const dll = m ? m[1].toLowerCase() : '';
    const vendor = /^nvogl|^nvd3d/.test(dll) ? 'NVIDIA' : /^atio|^amdx|^atig/.test(dll) ? 'AMD' : /^ig\w*icd/.test(dll) ? 'Intel' : null;
    return { id: 'native-crash', severity: 'high', title: vendor ? `${vendor} driver crashed` : 'Native crash (access violation)',
      cause: vendor ? `The crash happened inside ${dll}, part of the ${vendor} graphics driver.` : 'The game crashed in native code, most often the graphics driver.',
      fixes: [vendor ? `Clean-install the newest ${vendor} driver.` : 'Update your graphics driver.', 'If it happens with shaders: try a lighter shader pack or turn shaders off.'],
      actions: [{ type: 'disableShaders', label: 'Turn shaders off' }] };
  },
  (c) => /ZipException|invalid LOC header|zip END header not found|Truncated class file|error in opening zip file/.test(c.all) && {
    id: 'corrupt', severity: 'high', title: 'A game file is damaged',
    cause: 'A jar file is broken (interrupted download or disk error).',
    fixes: ['Verify files: Zerow re-checks every file and downloads broken ones again.'], actions: [{ type: 'verify', label: 'Verify game files' }],
  },
  (c) => /(Failed to (load|compile|link) (shader|program))|ShaderCompileException|Iris.*(error|failed)/i.test(c.all) && {
    id: 'shader', severity: 'medium', title: 'Shader pack failed',
    cause: 'The shader pack does not compile on your GPU/driver or this Iris version.',
    fixes: ['Pick another shader pack or update it.', 'Turn shaders off to play now.'], actions: [{ type: 'disableShaders', label: 'Turn shaders off' }],
  },
  (c) => /Ticking (entity|block entity)/.test(c.crash) && {
    id: 'ticking', severity: 'medium', title: 'A broken entity or block in the world',
    cause: 'One entity or block entity in the world crashes the game every time it updates.',
    fixes: ['The crash report names its position (Entity\'s Exact location / Block location). Remove it with a world editor or a /kill command on a server.'], actions: [],
  },
  (c) => /(NoSuchMethodError|NoSuchFieldError|NoClassDefFoundError|ClassNotFoundException)/.test(c.crash) && {
    id: 'wrong-version-mod', severity: 'medium', title: 'A mod is for a different Minecraft version',
    cause: 'Code a mod expects does not exist in this game version.',
    fixes: ['Check the suspected mod below and download its build for this exact Minecraft version.'], actions: [],
  },
];

/** Blames mods from stack frames (package -> mod jar). */
function suspects(c) {
  const text = c.crash || c.log.slice(-60000);
  const frames = [...text.matchAll(/\bat ([\w$.]+)\.[\w$<>]+\(/g)].map((m) => m[1]).slice(0, 80);
  const hits = new Map();
  for (const fr of frames) {
    if (/^(java|jdk|sun|com\.mojang|net\.minecraft|org\.lwjgl|net\.fabricmc|org\.spongepowered|com\.google|io\.netty|it\.unimi)\./.test(fr)) continue;
    const pkg = fr.split('.').slice(0, 3).join('.');
    for (const m of c.mods) if (m.packages.has(pkg)) hits.set(m.id, { id: m.id, name: m.name, file: m.file, n: (hits.get(m.id)?.n || 0) + 1 });
  }
  // Mixin-transformed frames name the mixin config owner
  for (const mm of text.matchAll(/\$([a-z][\w]*)\$[\w$]+\(/gi)) {
    const id = mm[1].toLowerCase();
    const mod = c.mods.find((m) => m.id && m.id.replace(/[-_]/g, '') === id.replace(/[-_]/g, ''));
    if (mod) hits.set(mod.id, { id: mod.id, name: mod.name, file: mod.file, n: (hits.get(mod.id)?.n || 0) + 1 });
  }
  return [...hits.values()].sort((a, b) => b.n - a.n).slice(0, 5);
}

function analyzeCrash(input) {
  const c = collect(input);
  c.all = [c.crash, c.hsErr, c.log.slice(-200000)].join('\n');
  const findings = RULES.map((r) => { try { return r(c); } catch { return null; } }).filter(Boolean);
  const sus = suspects(c);
  if (!findings.length && sus.length) {
    findings.push({ id: 'suspect', severity: 'medium', title: `Probably caused by ${sus[0].name}`,
      cause: `${sus[0].name} appears in the crash's call stack ${sus[0].n} time(s).`,
      fixes: [`Update ${sus[0].name}, or disable it to test.`], actions: [{ type: 'disableFile', file: sus[0].file, label: `Disable ${sus[0].name}` }] });
  }
  const descr = (c.crash.match(/^Description: (.+)$/m) || [])[1] || null;
  return { findings, suspects: sus, description: descr, exitCode: c.exitCode, crashFile: c.crashFile,
    context: { crash: c.crash, hsErr: c.hsErr, logTail: c.log.split('\n').slice(-300).join('\n'), mods: c.mods.map((m) => `${m.name} ${m.version || ''} (${m.file})`) } };
}

// ------------------------------------------------------------------ performance analysis
/**
 * samples: [{fps, low1, frameMs, mem, memMax, gpu, entities, chunks, focused}] (one per second from the mod)
 * env: { gpus: [{name}], ram, renderDistance, shaders, maxFps, vsync, powerPlan }
 */
function analyzePerformance(samples, env = {}) {
  const out = [];
  const s = samples.filter((x) => x.focused !== false);
  if (s.length < 5) return { findings: [{ id: 'nodata', severity: 'info', title: 'Play for a bit first', cause: 'The Doctor needs a few seconds of live stats from the game.', fixes: [], actions: [] }] };
  const avg = (k) => s.reduce((a, x) => a + (x[k] || 0), 0) / s.length;
  const fps = avg('fps'), low = avg('low1'), memPct = avg('mem') / Math.max(1, avg('memMax'));
  const gpu = (s[s.length - 1].gpu || '');
  const dGpu = (env.gpus || []).find((g) => !/intel|microsoft basic|radeon\(tm\) graphics|vega \d+ graphics/i.test(g.name || ''));

  if (dGpu && /intel|radeon\(tm\) graphics|vega \d+ graphics|llvmpipe|basic render/i.test(gpu)) {
    out.push({ id: 'wrong-gpu', severity: 'high', title: 'The game runs on your weak GPU',
      cause: `Minecraft is rendering on "${gpu}" although you have "${dGpu.name}".`,
      fixes: ['Turn on "Route to dedicated GPU" and restart the game.', 'Laptop: plug in the charger, some laptops lock the dedicated GPU on battery.'],
      actions: [{ type: 'gpuRoute', label: 'Route Java to the dedicated GPU' }] });
  }
  if (env.vsync && fps < 200 && Math.abs(fps - Math.round(fps / 60) * 60) < 3) {
    out.push({ id: 'vsync', severity: 'medium', title: 'VSync caps your FPS', cause: 'FPS sits exactly at your monitor\'s refresh rate.', fixes: ['Turn VSync off for more FPS (may tear).'], actions: [{ type: 'set', key: 'enableVsync', value: false, label: 'Turn VSync off' }] });
  }
  if (env.maxFps && env.maxFps < 260 && fps > env.maxFps - 5) {
    out.push({ id: 'cap', severity: 'low', title: `FPS limit is ${env.maxFps}`, cause: 'You hit your own FPS limit.', fixes: ['Raise Max FPS if you want more.'], actions: [] });
  }
  if (memPct > 0.88) {
    out.push({ id: 'ram-tight', severity: 'high', title: 'RAM is almost full', cause: `The game uses ${(memPct * 100) | 0}% of its memory, so Java cleans up constantly (stutter).`,
      fixes: ['Give 1 GB more RAM.'], actions: [{ type: 'ramPlus', label: 'Add 1 GB RAM' }] });
  }
  if ((env.ram || 0) > 10240 && low < fps * 0.4) {
    out.push({ id: 'ram-big', severity: 'medium', title: 'Too much RAM causes long freezes', cause: 'Huge heaps make each garbage collection pause longer.',
      fixes: ['Set Memory to Auto (usually 4-6 GB).'], actions: [{ type: 'ramAuto', label: 'Set memory to Auto' }] });
  }
  if (low > 0 && low < fps * 0.35) {
    out.push({ id: 'stutter', severity: 'medium', title: 'Stutter: 1% lows are much lower than average',
      cause: `Average ${fps | 0} FPS but 1% lows ${low | 0} FPS: some frames take very long (chunk loading, GC or a heavy mod).`,
      fixes: ['Lower Simulation Distance and Render Distance by 2.', 'Keep Occlusion Culling on.'], actions: [{ type: 'renderDown', label: 'Render distance -2' }] });
  }
  if (avg('entities') > 400) {
    out.push({ id: 'entities', severity: 'medium', title: 'Lots of entities around you', cause: `About ${avg('entities') | 0} entities are loaded (mob farms, item drops).`,
      fixes: ['Lower Entity render distance in the in-game Zerow menu.'], actions: [{ type: 'set', key: 'entityDistance', value: 40, label: 'Entity distance 40' }] });
  }
  if (env.shaders && fps < 50) {
    out.push({ id: 'shaders', severity: 'medium', title: 'Shaders cost most of your FPS', cause: 'Shader packs often halve FPS or worse.', fixes: ['Use the shader pack\'s Low/Medium profile, or a lighter pack.'], actions: [{ type: 'disableShaders', label: 'Turn shaders off' }] });
  }
  if (env.powerPlan && env.powerPlan.kind === 'saver') {
    out.push({ id: 'power', severity: 'high', title: 'Windows is in Power saver', cause: 'Power saver slows your CPU and GPU down.', fixes: ['Turn on "Performance power plan while playing".'], actions: [{ type: 'set', key: 'powerBoost', value: true, label: 'Boost power plan while playing' }] });
  }
  if (!out.length) out.push({ id: 'ok', severity: 'info', title: 'Nothing wrong found', cause: `Average ${fps | 0} FPS, 1% lows ${low | 0} FPS, RAM ${(memPct * 100) | 0}%.`, fixes: [], actions: [] });
  return { findings: out, summary: { fps, low, memPct, gpu } };
}

// ------------------------------------------------------------------ Claude
const ACTIONS = ['ramPlus', 'ramAuto', 'disableMod', 'disableFile', 'disableShaders', 'gpuRoute', 'verify', 'renderDown', 'set'];

function scrub(text) {
  return String(text || '')
    .split('\n').filter((l) => !/\[CHAT\]|whispers to you/.test(l)).join('\n')     // chat stays on this PC
    .replace(/(--accessToken\s+|--session\s+)\S+/g, '$1<hidden>')
    .replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g, '<token>')
    .replace(/(C:\\Users\\)[^\\\s]+/gi, '$1<user>')
    .replace(/([A-Z]:\/Users\/)[^/\s]+/gi, '$1<user>')                    // Java also prints C:/Users/<name>/...
    .replace(/token:[\w.-]{20,}(:[0-9a-f]{32})?/g, 'token:<hidden>')
    .replace(/(\/home\/|\/Users\/)[^/\s]+/g, '$1<user>');
}

/**
 * Asks Claude for a deeper explanation. Returns { summary, cause, confidence, fixes:[{title, steps, action?}] }.
 */
async function askClaude({ apiKey, model, kind, local, question, system }) {
  if (!apiKey) throw new Error('Add your Anthropic API key in Settings to use the AI.');
  const ctx = local.context || {};
  const userText = [
    `Kind: ${kind}`,
    question ? `Player question: ${question}` : '',
    `System: ${JSON.stringify(system || {})}`,
    `Local rule findings: ${JSON.stringify((local.findings || []).map(({ id, title, cause }) => ({ id, title, cause })))}`,
    `Suspected mods: ${JSON.stringify(local.suspects || [])}`,
    ctx.mods ? `Mods:\n${ctx.mods.join('\n')}` : '',
    ctx.crash ? `Crash report (start):\n${scrub(ctx.crash).slice(0, 18000)}` : '',
    ctx.hsErr ? `JVM native crash log (start):\n${scrub(ctx.hsErr).slice(0, 6000)}` : '',
    ctx.logTail ? `Last log lines:\n${scrub(ctx.logTail).slice(-16000)}` : '',
    local.samples ? `Live performance samples (last 60 s): ${JSON.stringify(local.samples.slice(-60))}` : '',
  ].filter(Boolean).join('\n\n');

  const res = await net.fetchRetry('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: model || 'claude-sonnet-5-5',
      max_tokens: 1500,
      system: 'You are the Zerow AI Doctor inside a Minecraft launcher (ZerowClient, Fabric based, with its own built-in FPS optimizations). ' +
        'Explain to a player, in short plain sentences, what caused the crash, lag or bug, and give concrete fixes in order of likelihood. ' +
        'Only name causes the logs support; say when you are unsure. ' +
        `Reply with JSON only: {"summary": string, "cause": string, "confidence": "high"|"medium"|"low", "fixes": [{"title": string, "steps": [string], "action": null | {"type": one of ${JSON.stringify(ACTIONS)}, "modId"?: string, "file"?: string, "key"?: string, "value"?: any}}]}`,
      messages: [{ role: 'user', content: userText }],
    }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j.error && j.error.message) || `AI request failed (${res.status}).`);
  const text = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  const m = text.match(/\{[\s\S]*\}/);
  let out;
  try { out = JSON.parse(m ? m[0] : text); } catch { out = { summary: text.trim(), cause: '', confidence: 'low', fixes: [] }; }
  out.fixes = (out.fixes || []).map((f) => ({ ...f, action: f.action && ACTIONS.includes(f.action.type) ? f.action : null }));
  return out;
}

module.exports = { analyzeCrash, analyzePerformance, askClaude, scanMods, suspects, scrub, RULES };
