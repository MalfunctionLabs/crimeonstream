# Watch Live City design pack and republish crimeonstream.live/map when it changes.
# Preferred over one-shot export: leave this running on the build machine.
#
#   pwsh -File watch_export_world_map.ps1
#   pwsh -File watch_export_world_map.ps1 -NoPush   # export + mirror only
#
# Polls design mtimes, debounces rapid Team3 writes, exports world-map.json +
# basemap PNG, mirrors to website/, then commits and pushes so /map/ poll
# (world-map.meta.json ~45s) picks up the new rev.

[CmdletBinding()]
param(
  [switch]$NoPush,
  [int]$DebounceMs = 2500,
  [int]$PollMs = 1500
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$WebsiteRoot = (Resolve-Path (Join-Path $RepoRoot "..\website")).Path
$DesignDir = "Z:\Crime on Stream\world\design\v1"
$FeedDir = "Z:\Crime on Stream\world\map-feed"
$WatchNames = @(
  "Live_City_Unity_XZ.json",
  "Live_City_Team3_Map.png",
  "Key_Locations.csv",
  "DayZero_Facilities.json"
)
$FeedWatchNames = @("live.json")
if (-not (Test-Path $FeedDir)) {
  New-Item -ItemType Directory -Force -Path $FeedDir | Out-Null
}
$ExportPy = Join-Path $PSScriptRoot "export_world_map.py"

if (-not (Test-Path $DesignDir)) { throw "Design dir missing: $DesignDir" }
if (-not (Test-Path $ExportPy)) { throw "Missing $ExportPy" }

function Get-WatchStamp {
  $parts = @()
  foreach ($name in $WatchNames) {
    $p = Join-Path $DesignDir $name
    if (Test-Path $p) {
      $i = Get-Item $p
      $parts += ("{0}:{1}:{2}" -f $name, $i.Length, $i.LastWriteTimeUtc.Ticks)
    } else {
      $parts += ("{0}:missing" -f $name)
    }
  }
  foreach ($name in $FeedWatchNames) {
    $p = Join-Path $FeedDir $name
    if (Test-Path $p) {
      $i = Get-Item $p
      $parts += ("feed/{0}:{1}:{2}" -f $name, $i.Length, $i.LastWriteTimeUtc.Ticks)
    } else {
      $parts += ("feed/{0}:missing" -f $name)
    }
  }
  return ($parts -join "|")
}

function Sync-WebsiteMirror {
  $pairs = @(
    @{ Src = "map\world-map.json"; Dst = "map\world-map.json" },
    @{ Src = "map\world-map.meta.json"; Dst = "map\world-map.meta.json" },
    @{ Src = "media\world-map.png"; Dst = "media\world-map.png" }
  )
  foreach ($p in $pairs) {
    $from = Join-Path $RepoRoot $p.Src
    $to = Join-Path $WebsiteRoot $p.Dst
    if (Test-Path $from) {
      New-Item -ItemType Directory -Force -Path (Split-Path $to) | Out-Null
      Copy-Item $from $to -Force
    }
  }
}

function Invoke-MapExport {
  Write-Host ("[{0:HH:mm:ss}] export_world_map.py" -f (Get-Date))
  & python $ExportPy
  if ($LASTEXITCODE -ne 0) { throw "export_world_map.py exit $LASTEXITCODE" }
  Sync-WebsiteMirror
  if ($NoPush) {
    Write-Host "mirrored to website/ (no push)"
    return
  }
  Push-Location $RepoRoot
  try {
    git add -- map/world-map.json map/world-map.meta.json media/world-map.png
    $dirty = git status --porcelain -- map/world-map.json map/world-map.meta.json media/world-map.png
    if (-not $dirty) {
      Write-Host "no map pack changes"
      return
    }
    $meta = Get-Content (Join-Path $RepoRoot "map\world-map.meta.json") -Raw | ConvertFrom-Json
    $msg = "map: publish $($meta.rev)"
    git commit -m $msg
    git push origin main
    Write-Host "pushed $msg"
  }
  finally {
    Pop-Location
  }
}

Write-Host "Watching $DesignDir for $($WatchNames -join ', ')"
Write-Host "Watching $FeedDir for $($FeedWatchNames -join ', ')"
Write-Host "Poll ${PollMs}ms · Debounce ${DebounceMs}ms · Push=$(-not $NoPush) · Ctrl+C to stop"

$lastStamp = Get-WatchStamp
$dirtySince = $null
Invoke-MapExport
$lastStamp = Get-WatchStamp

while ($true) {
  Start-Sleep -Milliseconds $PollMs
  $stamp = Get-WatchStamp
  if ($stamp -ne $lastStamp) {
    if (-not $dirtySince) {
      Write-Host ("[{0:HH:mm:ss}] design changed — debounce {1}ms" -f (Get-Date), $DebounceMs)
    }
    $dirtySince = Get-Date
    $lastStamp = $stamp
  }
  if ($dirtySince -and ((Get-Date) - $dirtySince).TotalMilliseconds -ge $DebounceMs) {
    $dirtySince = $null
    try {
      Invoke-MapExport
      $lastStamp = Get-WatchStamp
    }
    catch {
      Write-Host "ERROR: $_"
    }
  }
}
