param([Parameter(Mandatory=$true)][string]$Encoder,[ValidateSet('proposal','traditional','wedding','honeymoon')][string[]]$Scenes=@('proposal','traditional','wedding','honeymoon'))
$ErrorActionPreference='Stop'
$projectRoot=Resolve-Path (Join-Path $PSScriptRoot '../..')
$outputFolder=Join-Path $projectRoot 'assets/editorial/hero-cinematic'
New-Item -ItemType Directory -Force -Path $outputFolder | Out-Null
foreach($scene in $Scenes) {
  $source=Join-Path $PSScriptRoot "$scene.png"
  if(-not (Test-Path -LiteralPath $source)){throw "Missing generated scene: $source"}
  $video=Join-Path $outputFolder "$scene.mp4"
  $poster=Join-Path $outputFolder "$scene.jpg"
  & $Encoder -hide_banner -loglevel error -loop 1 -i $source -vf "scale=3344:-2,zoompan=z='1+0.00015*on':x='(iw-iw/zoom)*0.7':y='(ih-ih/zoom)*0.45':d=300:s=1280x720:fps=25,fade=t=in:d=0.4,fade=t=out:st=11.6:d=0.4" -t 12 -an -c:v libx264 -preset fast -crf 24 -pix_fmt yuv420p -movflags +faststart -y $video
  if($LASTEXITCODE -ne 0){throw "Video encoding failed: $scene"}
  & $Encoder -hide_banner -loglevel error -ss 3 -i $video -frames:v 1 -q:v 2 -y $poster
  if($LASTEXITCODE -ne 0){throw "Poster extraction failed: $scene"}
}
