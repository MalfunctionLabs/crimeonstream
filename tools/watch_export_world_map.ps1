# Watch Live City design pack and republish crimeonstream.live/map when it changes.
# Preferred over one-shot export: leave this running on the build machine.
#
#   pwsh -File watch_export_world_map.ps1
#   pwsh -File watch_export_world_map.ps1 -NoPush   # export + mirror only
#
# Debounces rapid Team3 writes, exports world-map.json + basemap PNG, mirrors to
# website/, then commits and pushes so the public map poll picks up the new rev.

[CmdletBinding()]
param(
  [switch]$NoPush,
  [int]$DebounceMs = 2500
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$WebsiteRoot = (Resolve-Path (Join-Path $RepoRoot "..\website")).Path
$DesignDir = "Z:\Crime on Stream\world\design\v1"
$WatchNames = @(
  "Live_City_Unity_XZ.json",
  "Live_City_Team3_Map.png"
)
$ExportPy = Join-Path $PSScriptRoot "export_world_map.py"

if (-not (Test-Path $DesignDir)) { throw "Design dir missing: $DesignDir" }
if (-not (Test-Path $ExportPy)) { throw "Missing $ExportPy" }

$script:pending = $false
$script:timer = $null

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

function Queue-Export {
  $script:pending = $true
  if ($script:timer) {
    $script:timer.Stop()
    $script:timer.Dispose()
  }
  $script:timer = New-Object System.Timers.Timer $DebounceMs
  $script:timer.AutoReset = $false
  Register-ObjectEvent -InputObject $script:timer -EventName Elapsed -Action {
    $script:timer.Stop()
    if (-not $script:pending) { return }
    $script:pending = $false
    try { Invoke-MapExport }
    catch { Write-Host "ERROR: $_" }
  } | Out-Null
  $script:timer.Start()
}

Write-Host "Watching $DesignDir for $($WatchNames -join ', ')"
Write-Host "Debounce ${DebounceMs}ms · Push=$(-not $NoPush) · Ctrl+C to stop"
Invoke-MapExport

$fsw = New-Object System.IO.FileSystemWatcher $DesignDir, "*.*"
$fsw.IncludeSubdirectories = $false
$fsw.NotifyFilter = [IO.NotifyFilters]::LastWrite -bor [IO.NotifyFilters]::FileName -bor [IO.NotifyFilters]::Size
$fsw.EnableRaisingEvents = $true

$handler = {
  $name = $Event.SourceEventArgs.Name
  if ($WatchNames -contains $name) {
    Write-Host ("[{0:HH:mm:ss}] change {1}" -f (Get-Date), $name)
    Queue-Export
  }
}
Register-ObjectEvent $fsw Changed -Action $handler | Out-Null
Register-ObjectEvent $fsw Created -Action $handler | Out-Null
Register-ObjectEvent $fsw Renamed -Action $handler | Out-Null

try {
  while ($true) { Start-Sleep -Seconds 1 }
}
finally {
  $fsw.EnableRaisingEvents = $false
  $fsw.Dispose()
  Get-EventSubscriber | Where-Object { $_.SourceObject -eq $fsw -or $_.SourceObject -eq $script:timer } | Unregister-Event
  if ($script:timer) { $script:timer.Dispose() }
}
