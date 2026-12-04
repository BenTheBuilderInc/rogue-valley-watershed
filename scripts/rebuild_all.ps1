# Rebuild the watershed pages.
#   quick (default): check the live feeds, refresh the build-date snapshots (Agate, Willow Lake, reservoir medians), rebuild the pages.
#   full:            also re-pull fish, burned areas, NOAA gauge ids, flood peaks, climate, barriers, boating, water rights,
#                    and rerun the speed check and the storm calibration, the USGS and OWRD daily flows, the 1991-2020
#                    flow normals (normals.py) and the leave-one-out flow check.
# Each run adds a dated entry to "CHANGELOG Watershed.md" in the project folder. It only writes inside this folder.
# It publishes nothing. To run it weekly (Mondays 5 AM), register it once in Task Scheduler (see README); remove with:
#   Unregister-ScheduledTask -TaskName "BTB watershed rebuild" -Confirm:$false
param([string]$mode = "quick")
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$log = Join-Path (Split-Path $PSScriptRoot) "CHANGELOG Watershed.md"
$notes = New-Object System.Collections.Generic.List[string]
function Step($name, [scriptblock]$b) { Write-Host "== $name"; & $b; if ($LASTEXITCODE -ne 0) { $notes.Add("FAILED: $name (exit $LASTEXITCODE)"); throw "$name failed" } }
try {
  Step "feed check" { py -3.11 feed_check.py }
  $fs = Get-Content (Join-Path (Split-Path $PSScriptRoot) "data\feed_status.json") -Raw | ConvertFrom-Json
  if ($fs.failing.Count) { $notes.Add("Live feeds failing at check time: " + ($fs.failing -join ", ")) } else { $notes.Add("All live feeds answered.") }
  Step "conditions snapshot" { py -3.11 fetch_conditions.py }
  Step "accuracy log (last 7 days)" { py -3.11 flow_test.py log }
  if ($mode -eq "full") {
    Step "fish" { py -3.11 fetch_extras.py }
    Step "burned areas" { py -3.11 fetch_extras.py fires }
    Step "NOAA gauge ids" { py -3.11 fetch_extras.py nwps }
    Step "flood peaks" { py -3.11 fetch_floods.py }
    Step "climate" { py -3.11 fetch_climate.py }
    Step "barriers, boating, water rights" { py -3.11 fetch_reference.py }
    Step "speed and travel-time check" { py -3.11 validate_travel.py }
    Step "calibrate storm speeds" { py -3.11 calibrate.py }
    Step "daily gauge flows" { py -3.11 fetch_daily.py }
    Step "OWRD gauges" { py -3.11 fetch_owrd.py }
    Step "recent flow normals" { py -3.11 normals.py }
    Step "flow check" { py -3.11 flow_test.py }
    Step "StreamStats check at gauges" { py -3.11 streamstats_check.py }
  }
  Step "data" { py -3.11 build_data.py }
  Step "pages" { py -3.11 build_pages.py }
  $pages = Get-ChildItem (Split-Path $PSScriptRoot) -Filter "Watershed *.html" | ForEach-Object { "{0} ({1:N0} KB)" -f $_.BaseName, ($_.Length / 1KB) }
  $notes.Add("Rebuilt $($pages.Count) pages: " + ($pages -join "; "))
} finally {
  $entry = "`n## $(Get-Date -Format 'yyyy-MM-dd HH:mm'), $mode rebuild`n" + (($notes | ForEach-Object { "- $_" }) -join "`n") + "`n"
  [IO.File]::AppendAllText($log, $entry, (New-Object Text.UTF8Encoding $false))
}
Write-Host "Done. Run html_check.py on the pages before sharing them."
