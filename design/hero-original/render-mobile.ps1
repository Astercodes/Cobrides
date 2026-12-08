param([Parameter(Mandatory=$true)][string]$Encoder)
$ErrorActionPreference='Stop'
$projectRoot=Resolve-Path (Join-Path $PSScriptRoot '../..')
$sourceFolder=Join-Path $projectRoot 'assets/editorial/hero-motion'
$outputFolder=Join-Path $sourceFolder 'mobile'
New-Item -ItemType Directory -Force -Path $outputFolder | Out-Null
foreach($scene in @('proposal','traditional','wedding','honeymoon')){
 & $Encoder -hide_banner -loglevel error -i (Join-Path $sourceFolder "$scene.mp4") -vf 'crop=960:720:250:0,scale=720:540' -an -c:v libx264 -preset fast -crf 27 -maxrate 850k -bufsize 1700k -pix_fmt yuv420p -movflags +faststart -y (Join-Path $outputFolder "$scene.mp4")
 if($LASTEXITCODE -ne 0){throw "Mobile encoding failed: $scene"}
 & $Encoder -hide_banner -loglevel error -ss 3 -i (Join-Path $outputFolder "$scene.mp4") -frames:v 1 -q:v 3 -y (Join-Path $outputFolder "$scene.jpg")
 if($LASTEXITCODE -ne 0){throw "Mobile poster extraction failed: $scene"}
}
