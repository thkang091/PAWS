param([switch]$Apply)
$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$auditDirectory = Join-Path $taskRoot 'docs/qa/handheld-front-2026-11-12'
[IO.Directory]::CreateDirectory($auditDirectory) | Out-Null
# Explicit old task directories only. New handheld files and app tutorial assets
# are outside this list. No recursive directory deletion is used.
$legacyDirectories = @(
  '.expo/dog-perception-fresh-inspect',
  '.expo/hold-validation-cloud', '.expo/hold-validation-corpus',
  '.expo/hold-validation-dog-perception-dual-archive', '.expo/hold-validation-dog-perception-dual-cloud',
  '.expo/hold-validation-final-archive', '.expo/hold-validation-full-archive',
  '.expo/hold-validation-media', '.expo/hold-validation-pilot-archive',
  '.expo/hold-validation-probe-archive', '.expo/hold-validation-probe-cloud',
  '.expo/hold-validation-solo-v2-archive', '.expo/hold-validation-solo-v2-cloud',
  '.expo/hold-validation-v2-archive', '.expo/hold-validation-v2-cloud',
  '.expo/hold-validation-v2-inspect', '.expo/hold-validation-v2-media',
  '.expo/hold-validation-v3-reserve-archive', '.expo/hold-validation-v3-reserve-cloud',
  'docs/qa/dog-perception-2026-11-11/visuals'
)
$mediaExtensions = @('.mp4', '.mov', '.m4v', '.avi', '.webm', '.jpg', '.jpeg', '.png', '.gif')
$targets = [Collections.Generic.List[object]]::new()
foreach ($relative in $legacyDirectories) {
  $candidate = [IO.Path]::GetFullPath((Join-Path $taskRoot $relative))
  if (-not $candidate.StartsWith($taskRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Directory escapes workspace' }
  if (-not (Test-Path -LiteralPath $candidate)) { continue }
  $resolvedBase = (Resolve-Path -LiteralPath $candidate).Path
  Get-ChildItem -LiteralPath $resolvedBase -File -Recurse | Where-Object { $mediaExtensions -contains $_.Extension.ToLowerInvariant() } | ForEach-Object {
    $resolvedFile = (Resolve-Path -LiteralPath $_.FullName).Path
    if (-not $resolvedFile.StartsWith($resolvedBase + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Media target escapes selected directory' }
    $targets.Add([pscustomobject]@{ absolutePath = $resolvedFile; path = [IO.Path]::GetRelativePath($taskRoot, $resolvedFile).Replace('\','/'); bytes = $_.Length; sha256 = (Get-FileHash -LiteralPath $resolvedFile -Algorithm SHA256).Hash.ToLowerInvariant() })
  }
}
# All existing root-level private validation clips belonged to the retired sets.
# New work uses .hold-validation-media/handheld-front-v1 and is not enumerated.
$oldMediaRoot = Join-Path $taskRoot '.hold-validation-media'
if (Test-Path -LiteralPath $oldMediaRoot) {
  $resolvedMediaRoot = (Resolve-Path -LiteralPath $oldMediaRoot).Path
  Get-ChildItem -LiteralPath $resolvedMediaRoot -File | Where-Object { $mediaExtensions -contains $_.Extension.ToLowerInvariant() } | ForEach-Object {
    $resolvedFile = (Resolve-Path -LiteralPath $_.FullName).Path
    if ([IO.Path]::GetDirectoryName($resolvedFile) -ne $resolvedMediaRoot) { throw 'Unexpected root-level media target' }
    $targets.Add([pscustomobject]@{ absolutePath = $resolvedFile; path = [IO.Path]::GetRelativePath($taskRoot, $resolvedFile).Replace('\','/'); bytes = $_.Length; sha256 = (Get-FileHash -LiteralPath $resolvedFile -Algorithm SHA256).Hash.ToLowerInvariant() })
  }
}
$audit = [ordered]@{ version = 1; createdAt = [DateTime]::UtcNow.ToString('o'); requestedBy = 'User rejected the side-view validation premise'; applied = [bool]$Apply; count = $targets.Count; totalBytes = ($targets | Measure-Object bytes -Sum).Sum; files = @($targets | Select-Object path, bytes, sha256); scope = 'Local derived validation media only; original training assets and historical numeric/source evidence retained as invalidated audit. Previously uploaded EAS retention is not proven erased by local deletion.' }
$auditName = if ($Apply) { 'retired-media-deletion.json' } else { 'retired-media-inventory.json' }
$auditPath = Join-Path $auditDirectory $auditName
if (Test-Path -LiteralPath $auditPath) { throw 'Choose a new explicit audit before repeating cleanup; do not overwrite prior deletion evidence.' }
$audit | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $auditPath -Encoding utf8
if ($Apply) {
  foreach ($target in $targets) {
    $resolvedFile = (Resolve-Path -LiteralPath $target.absolutePath).Path
    if (-not $resolvedFile.StartsWith($taskRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Deletion target escapes workspace' }
    if ((Get-FileHash -LiteralPath $resolvedFile -Algorithm SHA256).Hash.ToLowerInvariant() -ne $target.sha256) { throw 'File changed after inventory' }
    Remove-Item -LiteralPath $resolvedFile
    if (Test-Path -LiteralPath $resolvedFile) { throw 'Media deletion did not complete' }
  }
}
[pscustomobject]@{ applied = [bool]$Apply; count = $targets.Count; bytes = $audit.totalBytes; audit = $auditPath } | ConvertTo-Json
