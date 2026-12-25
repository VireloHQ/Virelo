[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Installer,
  [string]$PreviewDirectory
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework,PresentationCore,WindowsBase
$app = [System.Windows.Application]::new()
$assembly = [Reflection.Assembly]::LoadFile((Resolve-Path -LiteralPath $Installer).Path)
$type = $assembly.GetType('SetupWizard', $true)
$wizard = [Activator]::CreateInstance($type, $true)
$private = [Reflection.BindingFlags]'Instance, NonPublic'
$window = $type.GetField('window', $private).GetValue($wizard)
$pageType = $type.GetNestedType('Page', 'NonPublic')
$show = $type.GetMethod('Show', $private)
$locale = $type.GetField('locale', $private)
$initialLocale = $locale.GetValue($wizard)
$languageMenu = $window.FindName('LanguageChoices')
if ($languageMenu.Children.Count -ne 5 -or !$window.FindName('Brand').Source) {
  throw 'The setup window lost its language selector or Virelo logo'
}

foreach ($language in @('en', 'ja', 'zh-CN', 'ko', 'ru')) {
  $locale.SetValue($wizard, $language)
  foreach ($page in @('Welcome', 'Location', 'Installing', 'Finished')) {
    $null = $show.Invoke($wizard, @([Enum]::Parse($pageType, $page)))
    if (!$window.FindName('Heading').Text -or !$window.FindName('Description').Text) {
      throw "$language setup is missing text on $page"
    }
    if ($PreviewDirectory -and ($language -eq $initialLocale -or $language -eq 'en')) {
      New-Item -ItemType Directory -Path $PreviewDirectory -Force | Out-Null
      $content = $window.Content
      $size = [System.Windows.Size]::new($window.Width, $window.Height)
      $content.Measure($size)
      $content.Arrange([System.Windows.Rect]::new([System.Windows.Point]::new(0, 0), $size))
      $content.UpdateLayout()
      $image = [System.Windows.Media.Imaging.RenderTargetBitmap]::new($window.Width, $window.Height, 96, 96, [System.Windows.Media.PixelFormats]::Pbgra32)
      $image.Render($content)
      $png = [System.Windows.Media.Imaging.PngBitmapEncoder]::new()
      $png.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($image))
      $file = [System.IO.File]::Create((Join-Path $PreviewDirectory "$language-$page.png"))
      try { $png.Save($file) } finally { $file.Dispose() }
    }
  }
}
$app.Shutdown()
Write-Output 'PASS Virelo setup resources, logo and all four screens in five languages'
