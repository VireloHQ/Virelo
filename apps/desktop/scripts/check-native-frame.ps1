# PrintWindow captures this test process only. A WebView screenshot omits
# the native surface, so it cannot prove that the video is actually visible.
param(
  [Parameter(Mandatory=$true)][int]$PlayerId,
  [Parameter(Mandatory=$true)][string]$OutputPath,
  [switch]$Pip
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
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int x,y,w,h; }
}
'@
$window = $player.MainWindowHandle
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
$image = [System.Drawing.Bitmap]::new($rect.w, $rect.h)
try {
  $graphics = [System.Drawing.Graphics]::FromImage($image)
  $dc = $graphics.GetHdc()
  try {
    if (![PlayerShot]::PrintWindow($window, $dc, 3)) { throw 'Capture failed' }
  } finally {
    $graphics.ReleaseHdc($dc)
    $graphics.Dispose()
  }
  $image.Save($OutputPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $bright = 0
  $saturated = 0
  for ($y = 0; $y -lt $rect.h; $y+=4) {
    for ($x = 0; $x -lt $rect.w; $x+=4) {
      $pixel = $image.GetPixel($x, $y)
      if ($y -lt 80 -and $pixel.R -gt 170 -and $pixel.G -gt 170 -and $pixel.B -gt 170) { $bright++ }
      if ([Math]::Abs(([int]$pixel.R) - ([int]$pixel.B)) -gt 135) { $saturated++ }
    }
  }
  if ((!$Pip -and $bright -lt 5) -or $saturated -lt 500) { throw 'The video or player controls are missing' }
  Write-Output 'PASS native picture and header controls'
} finally {
  $image.Dispose()
}
