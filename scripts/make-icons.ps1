$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root 'extension/icons'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

function New-RoundedPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

$size = 512
$bmp = New-Object System.Drawing.Bitmap($size, $size)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'
$g.PixelOffsetMode = 'HighQuality'
$g.Clear([System.Drawing.Color]::Transparent)

$bg = New-RoundedPath 24 24 464 464 108
$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
  (New-Object System.Drawing.Point(24, 24)),
  (New-Object System.Drawing.Point(488, 488)),
  [System.Drawing.Color]::FromArgb(255, 74, 122, 255),
  [System.Drawing.Color]::FromArgb(255, 28, 58, 190))
$g.FillPath($brush, $bg)

$tileBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(235, 255, 255, 255))
$positions = @(@(104, 104), @(272, 104), @(104, 272), @(272, 272))
foreach ($p in $positions) {
  $tile = New-RoundedPath $p[0] $p[1] 136 136 32
  $g.FillPath($tileBrush, $tile)
  $tile.Dispose()
}

foreach ($dim in 16, 32, 48, 128) {
  $resized = New-Object System.Drawing.Bitmap($dim, $dim)
  $rg = [System.Drawing.Graphics]::FromImage($resized)
  $rg.InterpolationMode = 'HighQualityBicubic'
  $rg.PixelOffsetMode = 'HighQuality'
  $rg.DrawImage($bmp, 0, 0, $dim, $dim)
  $target = Join-Path $outDir ("icon-{0}.png" -f $dim)
  $resized.Save($target, [System.Drawing.Imaging.ImageFormat]::Png)
  $rg.Dispose()
  $resized.Dispose()
}

foreach ($dim in 16, 32, 48) {
  $toolbar = New-Object System.Drawing.Bitmap($dim, $dim)
  $tg = [System.Drawing.Graphics]::FromImage($toolbar)
  $tg.SmoothingMode = 'AntiAlias'
  $tg.PixelOffsetMode = 'HighQuality'
  $tg.Clear([System.Drawing.Color]::Transparent)

  $bgPath = New-RoundedPath 0.5 0.5 ($dim - 1) ($dim - 1) ($dim * 0.24)
  $toolbarBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    (New-Object System.Drawing.Point(0, 0)),
    (New-Object System.Drawing.Point($dim, $dim)),
    [System.Drawing.Color]::FromArgb(255, 74, 122, 255),
    [System.Drawing.Color]::FromArgb(255, 28, 58, 190))
  $tg.FillPath($toolbarBrush, $bgPath)

  $margin = [Math]::Max(2, [int]($dim * 0.2))
  $inner = $dim - 2 * $margin
  $radius = [Math]::Max(1.5, $dim * 0.12)
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(240, 255, 255, 255), [Math]::Max(1, $dim / 14))
  $pen.StartCap = 'Round'
  $pen.EndCap = 'Round'
  $outline = New-RoundedPath $margin $margin $inner $inner $radius
  $tg.DrawPath($pen, $outline)
  $center = $dim / 2
  $tg.DrawLine($pen, $center, $margin, $center, $dim - $margin)
  $tg.DrawLine($pen, $margin, $center, $dim - $margin, $center)

  $target = Join-Path $outDir ("toolbar-{0}.png" -f $dim)
  $toolbar.Save($target, [System.Drawing.Imaging.ImageFormat]::Png)
  $outline.Dispose()
  $bgPath.Dispose()
  $pen.Dispose()
  $tg.Dispose()
  $toolbar.Dispose()
}

$g.Dispose()
$bmp.Dispose()
Write-Output "icons written to $outDir"

