'use strict';
// "Now playing" from Windows' media controls (Spotify, YouTube in a browser, Apple Music, ...).
// One long-lived Windows PowerShell 5.1 process reads the WinRT media session every second.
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
# commands from the launcher arrive on stdin (one per line): toggle / next / prev
$cmdTask = [Console]::In.ReadLineAsync()
while ($true) {
  $out = @{ playing = $false }
  $s = $null; if ($mgr) { $s = $mgr.GetCurrentSession() }
  if ($s) {
    $p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    $t = $s.GetTimelineProperties()
    $pb = $s.GetPlaybackInfo()
    $out.app = $s.SourceAppUserModelId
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
      $s = $null; if ($mgr) { $s = $mgr.GetCurrentSession() }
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

class MediaWatcher extends EventEmitter {
  constructor(toPng) {
    super();
    this.toPng = toPng; // (Buffer) => Buffer (PNG, small)
    this.proc = null;
    this.state = null;
  }

  start() {
    if (process.platform !== 'win32' || this.proc) return;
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
    this.proc.on('exit', () => { this.proc = null; });
  }

  _update(m) {
    const now = Date.now();
    // Spotify & co. update the timeline rarely: extrapolate while playing.
    const pos = m.playing ? (m.posMs || 0) + Math.max(0, m.updatedAgoMs || 0) : (m.posMs || 0);
    const next = {
      title: m.title || '', artist: m.artist || '', album: m.album || '', app: m.app || '',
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

  stop() { if (this.proc) this.proc.kill(); this.proc = null; }
}

module.exports = { MediaWatcher, SCRIPT };
