Add-Type -AssemblyName System.Drawing

$srcPath = "C:\Users\colch\.gemini\antigravity\brain\a5130109-35ee-4846-a694-1e63fe658b8e\.user_uploaded\media_1795907312746_71fcda28.jpg"
if (-not (Test-Path $srcPath)) {
    Write-Error "Source image not found: $srcPath"
    exit 1
}

$srcImg = [System.Drawing.Image]::FromFile($srcPath)
Write-Output "Loaded source logo: $($srcImg.Width)x$($srcImg.Height)"

function Resize-Image {
    param(
        [System.Drawing.Image]$Image,
        [int]$Width,
        [int]$Height,
        [string]$OutPath,
        [bool]$Maskable = $false
    )

    $bmp = New-Object System.Drawing.Bitmap $Width, $Height
    $gfx = [System.Drawing.Graphics]::FromImage($bmp)
    
    $gfx.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $gfx.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $gfx.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $gfx.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality

    # Dark background color matching logo #071329
    $bgBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 7, 19, 41))
    $gfx.FillRectangle($bgBrush, 0, 0, $Width, $Height)

    if ($Maskable) {
        # Safe-zone for maskable icons is 80% (10% padding on each side)
        $padX = [int]($Width * 0.10)
        $padY = [int]($Height * 0.10)
        $drawW = $Width - ($padX * 2)
        $drawH = $Height - ($padY * 2)
        $gfx.DrawImage($Image, $padX, $padY, $drawW, $drawH)
    } else {
        $gfx.DrawImage($Image, 0, 0, $Width, $Height)
    }

    $outDir = [System.IO.Path]::GetDirectoryName($OutPath)
    if (-not (Test-Path $outDir)) {
        New-Item -ItemType Directory -Path $outDir -Force | Out-Null
    }

    $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $gfx.Dispose()
    $bmp.Dispose()
    Write-Output "Generated: $OutPath ($Width x $Height)"
}

function Save-IcoFromPng {
    param(
        [string]$PngPath,
        [string]$IcoPath
    )

    $pngBytes = [System.IO.File]::ReadAllBytes($PngPath)
    $pngLen = $pngBytes.Length

    # Build standard ICO with embedded PNG
    $ms = New-Object System.IO.MemoryStream
    $bw = New-Object System.IO.BinaryWriter $ms

    # ICONDIR header (6 bytes)
    $bw.Write([uint16]0) # Reserved
    $bw.Write([uint16]1) # Type (1 = icon)
    $bw.Write([uint16]1) # Image count

    # ICONDIRENTRY (16 bytes)
    $bw.Write([byte]32)  # Width
    $bw.Write([byte]32)  # Height
    $bw.Write([byte]0)   # Colors
    $bw.Write([byte]0)   # Reserved
    $bw.Write([uint16]1) # Planes
    $bw.Write([uint16]32)# BitCount
    $bw.Write([uint32]$pngLen) # Size in bytes
    $bw.Write([uint32]22)     # Offset (6 + 16 = 22)

    # Image data
    $bw.Write($pngBytes)
    $bw.Flush()

    [System.IO.File]::WriteAllBytes($IcoPath, $ms.ToArray())
    $bw.Dispose()
    $ms.Dispose()
    Write-Output "Generated ICO: $IcoPath (from $PngPath)"
}

$webPublic = "D:\Bolita Online\apps\web\public"

# Generate Web and PWA icons
Resize-Image -Image $srcImg -Width 512 -Height 512 -OutPath "$webPublic\brand\logo-official.png"
Resize-Image -Image $srcImg -Width 512 -Height 512 -OutPath "$webPublic\brand\logo-full.png"
Resize-Image -Image $srcImg -Width 512 -Height 512 -OutPath "$webPublic\icons\icon-512.png"
Resize-Image -Image $srcImg -Width 512 -Height 512 -OutPath "$webPublic\icons\icon-maskable-512.png" -Maskable $true
Resize-Image -Image $srcImg -Width 192 -Height 192 -OutPath "$webPublic\icons\icon-192.png"
Resize-Image -Image $srcImg -Width 180 -Height 180 -OutPath "$webPublic\apple-touch-icon.png"
Resize-Image -Image $srcImg -Width 48  -Height 48  -OutPath "$webPublic\favicon.png"
Resize-Image -Image $srcImg -Width 32  -Height 32  -OutPath "$webPublic\favicon-32x32.png"
Resize-Image -Image $srcImg -Width 16  -Height 16  -OutPath "$webPublic\favicon-16x16.png"

# Save favicon.ico from 32x32
Save-IcoFromPng -PngPath "$webPublic\favicon-32x32.png" -IcoPath "$webPublic\favicon.ico"

$srcImg.Dispose()
Write-Output "All icons and favicons generated successfully!"
