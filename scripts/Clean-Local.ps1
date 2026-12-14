param([switch]$Preview)
$ErrorActionPreference='Stop'
$projectRoot=[IO.Path]::GetFullPath((Split-Path $PSScriptRoot -Parent)).TrimEnd('\','/')
$rootPrefix=$projectRoot+[IO.Path]::DirectorySeparatorChar
$processes=@(Get-Process -ErrorAction SilentlyContinue)
$runningPaths=@($processes | ForEach-Object {try{$_.Path}catch{}} | Where-Object {$_ -and $_.StartsWith($rootPrefix,[StringComparison]::OrdinalIgnoreCase)})
$visualStudioOpen=@($processes | Where-Object ProcessName -eq 'devenv').Count -gt 0
$buildOpen=@($processes | Where-Object {$_.ProcessName -in @('MSBuild','dotnet')}).Count -gt 0
$testRunning=@($runningPaths | Where-Object {$_ -match '\\tests\\|\\bin\\(?!Release\\)'}).Count -gt 0
$candidates=[Collections.Generic.List[string]]::new()
function SafePath([string]$path) {
 $full=[IO.Path]::GetFullPath($path)
 if(!$full.StartsWith($rootPrefix,[StringComparison]::OrdinalIgnoreCase)){throw "Outside project: $full"}
 $check=$full
 while($check -ne $projectRoot){
  if(Test-Path -LiteralPath $check){if((Get-Item -LiteralPath $check -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw "Linked path skipped: $check"}}
  $check=Split-Path $check -Parent
 }
 return $full
}
function AddCandidate([string]$path) {
 if(!(Test-Path -LiteralPath $path)){return}
 $full=SafePath $path
 if(@($runningPaths | Where-Object {$_ -eq $full -or $_.StartsWith($full+'\',[StringComparison]::OrdinalIgnoreCase)}).Count){return}
 $candidates.Add($full)
}
if(!$visualStudioOpen -and !$buildOpen -and !$testRunning){
 foreach($category in @('src','tests')){
  foreach($project in Get-ChildItem -LiteralPath (Join-Path $projectRoot $category) -Directory){
   $bin=Join-Path $project.FullName 'bin'
   if(Test-Path -LiteralPath $bin){foreach($configuration in Get-ChildItem -LiteralPath $bin -Directory){
    # These binaries are the offline demo launcher's entry points.
    if($category -eq 'src' -and $project.Name -in @('BatterySwapping.Server','BatterySwapping.App.Wpf') -and $configuration.Name -eq 'Release'){continue}
    AddCandidate $configuration.FullName
   }}
   $obj=Join-Path $project.FullName 'obj'
   # Keep project.assets.json and NuGet metadata so cached/offline builds still work.
   if(Test-Path -LiteralPath $obj){Get-ChildItem -LiteralPath $obj -Directory | ForEach-Object {AddCandidate $_.FullName}}
  }
 }
 AddCandidate (Join-Path $projectRoot '.vs')
 Get-ChildItem -LiteralPath $projectRoot -File -Force -Filter '*.user' | ForEach-Object {AddCandidate $_.FullName}
}
$runtime=Join-Path $projectRoot '.runtime'
if(Test-Path -LiteralPath $runtime){
 if(!$testRunning){
  foreach($name in @('cabinet-capacity-tests','cooldown-tests','guided-demo','report-audit','report-tests','safety-capture','web3d-recovery')){AddCandidate (Join-Path $runtime $name)}
 }
 $keep=@('server.json','passwords','mosquitto.conf','acl','processes.json','inventory-consistency.json')
 # A running process may still have its current stdout/stderr file open.
 $activeLogs=@('server.out.log','server.err.log','broker.out.log','broker.err.log','connection-broker.out.log','connection-broker.err.log')
 foreach($file in Get-ChildItem -LiteralPath $runtime -File -Force){
  if($file.Name -in $keep -or $file.Name -like 'before-*.json'){continue}
  if($file.Name -in $activeLogs){continue}
  if($testRunning){continue}
  if($file.Extension -in @('.log','.sql','.py','.cjs','.png','.html','.txt','.pid') -or $file.Name -eq 'business-ui.json'){AddCandidate $file.FullName}
 }
}
[long]$bytes=0
foreach($path in $candidates){
 $item=Get-Item -LiteralPath $path -Force
 if($item.PSIsContainer){$bytes+=(Get-ChildItem -LiteralPath $path -File -Recurse -Force -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum}
 else{$bytes+=$item.Length}
}
if($Preview){
 $candidates | ForEach-Object {$_.Substring($rootPrefix.Length)}
 Write-Output ("Preview: {0} targets, approximately {1:N1} MiB. Nothing removed." -f $candidates.Count,($bytes/1MB))
 return
}
foreach($path in $candidates){
 $full=SafePath $path
 Remove-Item -LiteralPath $full -Recurse -Force
}
# Preserve the pre-change cabinet snapshots, but keep them out of the runtime root.
if(Test-Path -LiteralPath $runtime){
 $snapshots=@(Get-ChildItem -LiteralPath $runtime -File -Filter 'before-*.json')
 if($snapshots.Count){
  $backups=SafePath (Join-Path $runtime 'backups')
  New-Item -ItemType Directory -Path $backups -Force | Out-Null
  foreach($snapshot in $snapshots){
   $target=SafePath (Join-Path $backups $snapshot.Name)
   if(Test-Path -LiteralPath $target){$target=SafePath (Join-Path $backups ($snapshot.BaseName+'-'+[Guid]::NewGuid().ToString('N')+$snapshot.Extension))}
   Move-Item -LiteralPath (SafePath $snapshot.FullName) -Destination $target
  }
 }
}
Write-Output ("Cleaned {0} targets, approximately {1:N1} MiB. Source, reports, runtime settings, Mosquitto and demo Release binaries preserved." -f $candidates.Count,($bytes/1MB))
if($visualStudioOpen -or $buildOpen -or $testRunning){Write-Output 'Build caches were preserved because Visual Studio, dotnet/MSBuild or a project test is running.'}
