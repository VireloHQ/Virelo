# PrintWindow captures this test process only. A WebView screenshot omits
# the native surface, so it cannot prove that the video is actually visible.
param(
  [Parameter(Mandatory=$true)][int]$PlayerId,
  [Parameter(Mandatory=$true)][string]$OutputPath,
  [switch]$Pip,
  [int]$OccludedX = -1,
  [int]$OccludedY = -1,
  [string]$QueueBounds
)
$ErrorActionPreference = 'Stop'
$player = Get-Process -Id $PlayerId
if ($player.ProcessName -ne 'virelo-desktop' -or !$player.MainWindowHandle) {
  throw 'No desktop player window'
}
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class PlayerShot {
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, IntPtr cls, string title);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr dc, uint flags);
    [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr window, out Rect area);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect area);
    [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr window, ref Point origin);
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] public static extern int GetWindowRgn(IntPtr window, IntPtr region);
    [DllImport("gdi32.dll")] public static extern IntPtr CreateRectRgn(int left, int top, int right, int bottom);
    [DllImport("gdi32.dll")] public static extern bool PtInRegion(IntPtr region, int x, int y);
    [DllImport("gdi32.dll")] public static extern bool DeleteObject(IntPtr objectHandle);
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int x,y,w,h; }
    [StructLayout(LayoutKind.Sequential)] public struct Point { public int x,y; }
}
'@
$window = $player.MainWindowHandle
[void][PlayerShot]::SetThreadDpiAwarenessContext([IntPtr](-4))
if ($Pip) {
  $window = [IntPtr]::Zero
  do {
    $window = [PlayerShot]::FindWindowEx([IntPtr]::Zero, $window, [IntPtr]::Zero, 'Virelo · PiP')
    if ($window -eq [IntPtr]::Zero) { throw 'No separate PiP window for the test process' }
    [uint32]$owner = 0
    [void][PlayerShot]::GetWindowThreadProcessId($window, [ref]$owner)
  } while ($owner -ne $PlayerId)
}
$rect = [PlayerShot+Rect]::new()
if (![PlayerShot]::GetClientRect($window, [ref]$rect)) { throw 'No client area' }
$headerTop = 0
$headerLeft = 0
$headerRight = $rect.w
if ($QueueBounds) {
  $native = [PlayerShot]::FindWindowEx($window, [IntPtr]::Zero, 'Static', $null)
  $video = [PlayerShot+Rect]::new()
  $origin = [PlayerShot+Point]::new()
  if (![PlayerShot]::IsWindowVisible($native) -or
      ![PlayerShot]::GetWindowRect($native, [ref]$video) -or
      ![PlayerShot]::ClientToScreen($window, [ref]$origin)) { throw 'No visible native video' }
  $left, $top, $right, $bottom = $QueueBounds.Split(',') | ForEach-Object { [int]$_ }
  $headerTop = $top
  $headerLeft = $left
  $headerRight = $right
  if ($video.x -lt ($origin.x + $right) -and $video.w -gt ($origin.x + $left) -and
      $video.y -lt ($origin.y + $bottom) -and $video.h -gt ($origin.y + $top)) {
    throw 'The native video overlaps the queue'
  }
}
if (!$Pip -and $OccludedX -ge 0 -and $OccludedY -ge 0) {
  $native = [PlayerShot]::FindWindowEx($window, [IntPtr]::Zero, 'Static', $null)
  if ($native -eq [IntPtr]::Zero -or ![PlayerShot]::IsWindowVisible($native)) {
    throw 'The native video was hidden to display the popover'
  }
  $region = [PlayerShot]::CreateRectRgn(0, 0, 0, 0)
  try {
    if ([PlayerShot]::GetWindowRgn($native, $region) -lt 2 -or [PlayerShot]::PtInRegion($region, $OccludedX, $OccludedY)) {
      throw 'The native player covers the popover'
    }
    if (![PlayerShot]::PtInRegion($region, 30, 30)) { throw 'The popover masked the surrounding video' }
  } finally {
    [void][PlayerShot]::DeleteObject($region)
  }
}
function Measure-Frame([System.Drawing.Bitmap]$image) {
  $bright = 0
  if (!$Pip) {
    # Compact title-bar lettering can fall between points on a four-pixel grid.
    for ($y = $headerTop; $y -lt [Math]::Min($rect.h, $headerTop + 80) -and $bright -lt 5; $y += 2) {
      for ($x = $headerLeft; $x -lt [Math]::Min($rect.w, $headerRight) -and $bright -lt 5; $x += 2) {
        $pixel = $image.GetPixel($x, $y)
        if ($pixel.R -gt 170 -and $pixel.G -gt 170 -and $pixel.B -gt 170) { $bright++ }
      }
    }
  }
  $saturated = 0
  $pipTop = 0
  $pipBottom = 0
  for ($y = 0; $y -lt $rect.h; $y+=4) {
    for ($x = 0; $x -lt $rect.w; $x+=4) {
      $pixel = $image.GetPixel($x, $y)
      if ([Math]::Abs(([int]$pixel.R) - ([int]$pixel.B)) -gt 135) {
        $saturated++
        if ($Pip -and $y -lt 8) { $pipTop++ }
        if ($Pip -and $y -ge ($rect.h - 8)) { $pipBottom++ }
      }
    }
  }
  [pscustomobject]@{
    Bright = $bright
    Saturated = $saturated
    PipTop = $pipTop
    PipBottom = $pipBottom
    Passed = ($saturated -ge 500 -and $(if ($Pip) { $pipTop -ge 8 -and $pipBottom -ge 8 } else { $bright -ge 5 }))
  }
}

$image = [System.Drawing.Bitmap]::new($rect.w, $rect.h)
try {
  $graphics = [System.Drawing.Graphics]::FromImage($image)
  $dc = $graphics.GetHdc()
  try {
    $printed = [PlayerShot]::PrintWindow($window, $dc, 3)
  } finally {
    $graphics.ReleaseHdc($dc)
    $graphics.Dispose()
  }
  $image.Save($OutputPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $sample = Measure-Frame $image
  if (!$printed -or !$sample.Passed) {
    throw "Native video or controls missing from capture (bright=$($sample.Bright), video=$($sample.Saturated), PiP top=$($sample.PipTop), PiP bottom=$($sample.PipBottom))"
  }
  Write-Output 'PASS native picture and header controls'
} finally {
  $image.Dispose()
}
