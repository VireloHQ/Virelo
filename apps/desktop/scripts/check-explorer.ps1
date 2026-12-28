# Read-only association checks. Run once before and once after selecting Virelo
# in Windows Settings on a disposable Windows test machine.
[CmdletBinding()]
param([switch]$ExpectVirelo)
$ErrorActionPreference = 'Stop'
$folder = Join-Path $PSScriptRoot ("../.audit/explorer-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $folder -Force | Out-Null
if (-not ('VireloShellTest' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class VireloShellTest {
    [StructLayout(LayoutKind.Sequential)]
    public struct Size { public int width, height; }
    [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ImageFactory {
        [PreserveSig] int GetImage(Size bounds, uint flags, out IntPtr bitmap);
    }
    [DllImport("shell32.dll", CharSet=CharSet.Unicode, ExactSpelling=true)]
    static extern int SHCreateItemFromParsingName(string path, IntPtr context, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out ImageFactory factory);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);
    public static int Thumbnail(string path){
        var iid=typeof(ImageFactory).GUID;
        ImageFactory factory;
        int hr=SHCreateItemFromParsingName(path,IntPtr.Zero,ref iid,out factory);
        if (hr<0) return hr;
        IntPtr bitmap=IntPtr.Zero;
        try{
            // SIIGBF_THUMBNAILONLY forbids an application icon as fallback.
            hr=factory.GetImage(new Size{width=256,height=256},8,out bitmap);
            return hr<0 ? hr : (bitmap==IntPtr.Zero ? -1 : 0);
        } finally {
            if(bitmap!=IntPtr.Zero) DeleteObject(bitmap);
            Marshal.ReleaseComObject(factory);
        }
    }
}
'@
}
foreach ($ext in @('mp4','mkv')) {
  $file = Join-Path $folder "thumbnail.$ext"
  ffmpeg -v error -nostdin -f lavfi -i 'testsrc2=s=640x360:r=24' -t 4 -an -c:v libx264 -preset veryfast -pix_fmt yuv420p $file
  if ($LASTEXITCODE -ne 0) { throw "Could not create $ext fixture" }
  $key = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.$ext\UserChoice"
  $choice = if (Test-Path -LiteralPath $key) { (Get-Item -LiteralPath $key).GetValue('ProgId') }
  if ($ExpectVirelo -and $choice -ne "Virelo.Video.$ext") { throw "Select Virelo for .$ext in the test profile first" }
  if ($choice -eq "Virelo.Video.$ext" -or $choice -eq 'Applications\virelo-desktop.exe') {
    $program = Get-Item -LiteralPath "HKCU:\Software\Classes\$choice"
    if ($program.GetValue('TypeOverlay') -cne '' -or $program.GetValueKind('TypeOverlay') -ne 'String') {
      throw "Virelo should suppress the .$ext thumbnail badge"
    }
  }
  $hr=[VireloShellTest]::Thumbnail((Resolve-Path -LiteralPath $file).Path)
  if ($hr -ne 0) { throw "Explorer thumbnail failed for .$ext (HRESULT $hr)" }
  Write-Output "PASS .$ext returns an Explorer thumbnail without an icon fallback"
}
