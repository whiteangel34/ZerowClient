'use strict';
// "Now playing" from Windows' media controls (Spotify, SoundCloud, YouTube in a browser, Apple Music, ...).
// One long-lived Windows PowerShell 5.1 process reads the WinRT media sessions every second.
// When several players are open it follows the one that is actually playing (Windows' own "current"
// session is often a paused Spotify while SoundCloud plays in a browser), and it names the source:
// from the player's app id, or for a browser from its window titles (SoundCloud, YouTube...).
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

const SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + '`' + String.raw`1' })[0]
function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $null = $task.Wait(3000); if ($task.IsCompleted) { $task.Result } else { $null } }
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType,Windows.Storage.Streams,ContentType=WindowsRuntime]
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$lastKey = ''
$script:lastId = ''
# window titles that name a music site, to tell which site a browser is playing
$canWin = $true
try {
  Add-Type -Language CSharp -TypeDefinition @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
public static class ZWin {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static string[] Titles(string pattern) {
    List<string> list = new List<string>();
    Regex re = new Regex(pattern, RegexOptions.IgnoreCase);
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      if (IsWindowVisible(h)) {
        StringBuilder sb = new StringBuilder(512);
        if (GetWindowText(h, sb, 512) > 0 && re.IsMatch(sb.ToString())) list.Add(sb.ToString());
      }
      return true;
    }, IntPtr.Zero);
    return list.ToArray();
  }
}
"@
} catch { $canWin = $false }
# the playing session wins; otherwise stay with the last one shown; otherwise Windows' current session
function Pick-Session {
  if (-not $mgr) { return $null }
  $all = @($mgr.GetSessions())
  $play = @($all | Where-Object { $_.GetPlaybackInfo().PlaybackStatus -eq 4 })
  $pick = $null
  if ($play.Count -gt 0) {
    $pick = $play | Where-Object { $_.SourceAppUserModelId -eq $script:lastId } | Select-Object -First 1
    if (-not $pick) { $pick = $play[0] }
  } else {
    $pick = $all | Where-Object { $_.SourceAppUserModelId -eq $script:lastId } | Select-Object -First 1
    if (-not $pick) { $pick = $mgr.GetCurrentSession() }
  }
  if ($pick) { $script:lastId = $pick.SourceAppUserModelId }
  return $pick
}
# commands from the launcher arrive on stdin (one per line): toggle / next / prev
$cmdTask = [Console]::In.ReadLineAsync()
while ($true) {
  $out = @{ playing = $false }
  $s = Pick-Session
  if ($s) {
    $p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    $t = $s.GetTimelineProperties()
    $pb = $s.GetPlaybackInfo()
    $out.app = $s.SourceAppUserModelId
    if ($canWin) { try { $out.titles = @([ZWin]::Titles('SoundCloud|YouTube|Spotify|Deezer|TIDAL|Apple Music|Bandcamp|Mixcloud|Audiomack')) } catch { } }
    $out.playing = ($pb.PlaybackStatus -eq 4)
    if ($p) { $out.title = $p.Title; $out.artist = $p.Artist; $out.album = $p.AlbumTitle }
    $out.posMs = [int64]$t.Position.TotalMilliseconds
    $out.durMs = [int64]($t.EndTime - $t.StartTime).TotalMilliseconds
    $out.updatedAgoMs = [int64]([DateTimeOffset]::Now - $t.LastUpdatedTime).TotalMilliseconds
    $key = "$($out.title)|$($out.artist)"
    if ($key -ne $lastKey -and $p -and $p.Thumbnail) {
      $stream = Await ($p.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
      if ($stream) {
        $net = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
        $ms = New-Object System.IO.MemoryStream
        $net.CopyTo($ms)
        $out.cover = [Convert]::ToBase64String($ms.ToArray())
        $ms.Dispose(); $net.Dispose()
      }
      $lastKey = $key
    }
  }
  [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
  for ($i = 0; $i -lt 10; $i++) {
    if ($cmdTask.IsCompleted) {
      $cmd = $cmdTask.Result
      if ($cmd -eq $null) { exit }
      $s = Pick-Session
      if ($s) {
        switch ($cmd.Trim()) {
          'toggle' { $null = Await ($s.TryTogglePlayPauseAsync()) ([bool]) }
          'next'   { $null = Await ($s.TrySkipNextAsync()) ([bool]) }
          'prev'   { $null = Await ($s.TrySkipPreviousAsync()) ([bool]) }
        }
      }
      $cmdTask = [Console]::In.ReadLineAsync()
      Start-Sleep -Milliseconds 120
      break
    }
    Start-Sleep -Milliseconds 100
  }
}
`;

// ---------------------------------------------------------------- source names

const APPS = [
  [/soundcloud/, 'SoundCloud'], [/spotify/, 'Spotify'], [/applemusic|appleinc\.apple/, 'Apple Music'],
  [/deezer/, 'Deezer'], [/tidal/, 'TIDAL'], [/amazon.*music/, 'Amazon Music'], [/youtube/, 'YouTube'],
  [/zunemusic|mediaplayer/, 'Media Player'], [/vlc/, 'VLC'],
];
const BROWSERS = [
  [/msedge|microsoftedge/, 'Edge'], [/chrome/, 'Chrome'], [/firefox|308046b0af4a39cb/, 'Firefox'],
  [/opera/, 'Opera'], [/brave/, 'Brave'], [/vivaldi/, 'Vivaldi'], [/arc/, 'Arc'],
];
// sites a browser tab can play from, as they appear in window titles (most specific first)
const SITES = [
  ['YouTube Music', /youtube music/i], ['SoundCloud', /soundcloud/i], ['YouTube', /youtube/i], ['Spotify', /spotify/i],
  ['Deezer', /deezer/i], ['TIDAL', /tidal/i], ['Apple Music', /apple music/i], ['Bandcamp', /bandcamp/i],
  ['Mixcloud', /mixcloud/i], ['Audiomack', /audiomack/i],
];

const norm = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Names where the music comes from. memory (a Map) keeps the last site found per browser, so a
 * SoundCloud tab that goes to the background keeps its name until another site shows up.
 */
function sourceOf(m, memory = new Map()) {
  const app = String(m.app || '').toLowerCase();
  for (const [re, name] of APPS) if (re.test(app)) return name;
  const browser = BROWSERS.find(([re]) => re.test(app));
  if (!browser) return '';
  const titles = (Array.isArray(m.titles) ? m.titles : m.titles ? [m.titles] : []).map(String);
  const track = norm(m.title).slice(0, 28);
  const siteIn = (t) => (SITES.find(([, re]) => re.test(t)) || [])[0];
  // strong: a window shows the site and this very track
  if (track) {
    for (const t of titles) {
      const site = siteIn(t);
      if (site && norm(t).includes(track)) { memory.set(app, site); return site; }
    }
  }
  // weak: exactly one music site is open in a window
  const open = [...new Set(titles.map(siteIn).filter(Boolean))];
  if (open.length === 1) { memory.set(app, open[0]); return open[0]; }
  return memory.get(app) || browser[1];
}

class MediaWatcher extends EventEmitter {
  constructor(toPng) {
    super();
    this.toPng = toPng; // (Buffer) => Buffer (PNG, small)
    this.proc = null;
    this.state = null;
    this.sites = new Map();
  }

  start() {
    if (process.platform !== 'win32' || this.proc) return;
    this.stopped = false;
    const encoded = Buffer.from(SCRIPT, 'utf16le').toString('base64');
    this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { windowsHide: true });
    let buf = '';
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith('{')) continue;
        try { this._update(JSON.parse(line)); } catch { /* skip */ }
      }
    });
    this.proc.stdin.on('error', () => { /* helper died while we wrote to it */ });
    this.proc.on('error', () => { /* powershell.exe missing or blocked: handled by 'exit'/restart below */ });
    const proc = this.proc;
    const startedAt = Date.now();
    let closed = false;
    proc.on('close', () => {
      if (closed) return;
      closed = true;
      if (this.proc === proc) this.proc = null;
      if (this.stopped) return;
      // crashed or blocked: try again, waiting longer each time it dies quickly (max 5 min)
      this.failures = Date.now() - startedAt < 60000 ? (this.failures || 0) + 1 : 0;
      const wait = Math.min(300000, 2000 * 2 ** Math.min(this.failures, 8));
      clearTimeout(this.restartTimer);
      this.restartTimer = setTimeout(() => this.start(), wait);
    });
    if (!proc.pid) proc.emit('close');
  }

  _update(m) {
    const now = Date.now();
    // Spotify & co. update the timeline rarely: extrapolate while playing.
    const pos = m.playing ? (m.posMs || 0) + Math.max(0, m.updatedAgoMs || 0) : (m.posMs || 0);
    const next = {
      title: m.title || '', artist: m.artist || '', album: m.album || '', app: m.app || '', source: m.title ? sourceOf(m, this.sites) : '',
      playing: !!m.playing, durMs: Math.max(0, m.durMs || 0), posMs: Math.min(pos, m.durMs || pos), at: now,
    };
    let cover;
    if (m.cover) {
      try { cover = this.toPng(Buffer.from(m.cover, 'base64')).toString('base64'); } catch { cover = null; }
    }
    const trackChanged = !this.state || this.state.title !== next.title || this.state.artist !== next.artist;
    if (cover !== undefined) next.cover = cover; else if (!trackChanged && this.state) next.cover = this.state.cover;
    this.state = next;
    this.emit('update', next, { trackChanged, coverChanged: cover !== undefined });
  }

  /** Play/pause, next or previous on whatever player Windows shows in its media controls. */
  control(action) {
    if (!['toggle', 'next', 'prev'].includes(action) || !this.proc || !this.proc.stdin.writable) return false;
    this.proc.stdin.write(action + '\n');
    return true;
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.restartTimer);
    if (this.proc) this.proc.kill();
    this.proc = null;
  }
}

module.exports = { MediaWatcher, SCRIPT, sourceOf };
