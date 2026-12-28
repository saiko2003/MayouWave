param([string]$Ids, [int]$Samples = 4)
$want = $Ids.Split(','); $sum = 0.0; $n = 0
for ($i = 0; $i -lt $Samples; $i++) { $t = @{}; Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | ForEach-Object { if ($_.Name -match '^pid_(\d+)_.*engtype_(.+)$' -and $want -contains $Matches[1]) { $t[$Matches[2]] += [double]$_.UtilizationPercentage } }; $m = ($t.Values | Measure-Object -Maximum).Maximum; if ($m) { $sum += $m }; $n++; Start-Sleep -Milliseconds 700 }
([math]::Round($sum / $n, 1)).ToString([Globalization.CultureInfo]::InvariantCulture)
