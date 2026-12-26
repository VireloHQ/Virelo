[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Installer,
  [string]$PreviewDirectory,
  [switch]$InstallTest
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework,PresentationCore,WindowsBase
$app = [System.Windows.Application]::new()
$app.ShutdownMode = [System.Windows.ShutdownMode]::OnExplicitShutdown
$assembly = [Reflection.Assembly]::LoadFile((Resolve-Path -LiteralPath $Installer).Path)
$type = $assembly.GetType('SetupWizard', $true)
$wizard = [Activator]::CreateInstance($type, $true)
$private = [Reflection.BindingFlags]'Instance, NonPublic'
$window = $type.GetField('window', $private).GetValue($wizard)
$pageType = $type.GetNestedType('Page', 'NonPublic')
$show = $type.GetMethod('Show', $private)
$locale = $type.GetField('locale', $private)
$languageMenu = $window.FindName('LanguageChoices')
if ($languageMenu.Items.Count -ne 5 -or !$window.FindName('Brand').Source) {
  throw 'The setup window lost its language selector or Virelo logo'
}
$menuPanel = $window.FindName('LanguagePanel')
$menuToggle = $window.FindName('LanguageToggle')
$click = [System.Windows.Controls.Primitives.ButtonBase]::ClickEvent
$menuToggle.RaiseEvent([System.Windows.RoutedEventArgs]::new($click))
if ($menuPanel.Visibility -ne 'Visible' -or $languageMenu.SelectedItem.Tag -ne $locale.GetValue($wizard)) {
  throw 'The language menu did not open on the selected language'
}
$chooseLanguage = $type.GetMethod('ChooseLanguage', $private)
$null = $chooseLanguage.Invoke($wizard, @($languageMenu.Items[1]))
if ($window.Language.IetfLanguageTag -ne 'ja' -or $menuPanel.IsHitTestVisible) {
  throw 'Selecting Japanese did not update the screen and dismiss the menu'
}
if ($InstallTest) {
  if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Only the disposable hosted runner may install the test package'
  }
  if ($window.FindName('StartWithWindows').IsChecked) { throw 'Startup requires the user to opt in' }
  $window.FindName('DesktopShortcut').IsChecked = $false
  $window.FindName('StartMenuShortcut').IsChecked = $true
  $window.FindName('StartWithWindows').IsChecked = $true
  $window.ShowInTaskbar = $false
  $window.ShowActivated = $false
  $window.Opacity = 0
  $window.Show()
  [Threading.SynchronizationContext]::SetSynchronizationContext(
    [System.Windows.Threading.DispatcherSynchronizationContext]::new($window.Dispatcher))
  $task = $type.GetMethod('Install', $private).Invoke($wizard, $null)
  $deadline = [DateTime]::UtcNow.AddMinutes(4)
  while (!$task.IsCompleted -and [DateTime]::UtcNow -lt $deadline) {
    $window.Dispatcher.Invoke([Action]{}, [System.Windows.Threading.DispatcherPriority]::Background)
    Start-Sleep -Milliseconds 50
  }
  if (!$task.IsCompleted -or $task.IsFaulted -or !$window.FindName('CompleteMark').IsVisible) {
    throw "Installation failed: $($window.FindName('Error').Text)"
  }
  $window.Close()
  $nextWizard = [Activator]::CreateInstance($type, $true)
  $nextWindow = $type.GetField('window', $private).GetValue($nextWizard)
  if ($nextWindow.Language.IetfLanguageTag -ne 'ja' -or !$nextWindow.FindName('StartWithWindows').IsChecked -or
      $nextWindow.FindName('DesktopShortcut').IsChecked -or !$nextWindow.FindName('StartMenuShortcut').IsChecked) {
    throw 'Setup did not restore the selected Windows preferences'
  }
  Write-Output 'PASS the setup wizard completed with explicit shortcut, startup and language options'
  return
}

function Save-SetupPreview($Name) {
  $window.FindName('Page').BeginAnimation([System.Windows.UIElement]::OpacityProperty, $null)
  foreach ($transform in @('PageSlide', 'LanguageSlide', 'LogoPosition')) {
    $slide = $window.FindName($transform)
    $slide.BeginAnimation([System.Windows.Media.TranslateTransform]::XProperty, $null)
    $slide.BeginAnimation([System.Windows.Media.TranslateTransform]::YProperty, $null)
  }
  $mark = $window.FindName('MarkScale')
  $mark.BeginAnimation([System.Windows.Media.ScaleTransform]::ScaleXProperty, $null)
  $mark.BeginAnimation([System.Windows.Media.ScaleTransform]::ScaleYProperty, $null)
  $window.FindName('LanguageArrow').BeginAnimation([System.Windows.Media.RotateTransform]::AngleProperty, $null)
  $menuPanel.BeginAnimation([System.Windows.UIElement]::OpacityProperty, $null)
  $content = $window.Content
  $size = [System.Windows.Size]::new($window.Width, $window.Height)
  $content.Measure($size)
  $content.Arrange([System.Windows.Rect]::new([System.Windows.Point]::new(0, 0), $size))
  $content.UpdateLayout()
  $image = [System.Windows.Media.Imaging.RenderTargetBitmap]::new($window.Width, $window.Height, 96, 96, [System.Windows.Media.PixelFormats]::Pbgra32)
  $image.Render($content)
  $png = [System.Windows.Media.Imaging.PngBitmapEncoder]::new()
  $png.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($image))
  $file = [System.IO.File]::Create((Join-Path $PreviewDirectory "$Name.png"))
  try { $png.Save($file) } finally { $file.Dispose() }
}

if ($PreviewDirectory) {
  New-Item -ItemType Directory -Path $PreviewDirectory -Force | Out-Null
  $window.FindName('Destination').IsReadOnly = $false
  $window.FindName('Browse').Visibility = 'Visible'
  $window.FindName('Destination').Text = 'C:\Users\User\AppData\Local\Programs\Virelo'
}

foreach ($language in @('en', 'ja', 'zh-CN', 'ko', 'ru')) {
  $locale.SetValue($wizard, $language)
  foreach ($page in @('Location', 'Installing', 'Finished')) {
    $null = $show.Invoke($wizard, @([Enum]::Parse($pageType, $page)))
    if (!$window.FindName('Heading').Text -or !$window.FindName('Description').Text) {
      throw "$language setup is missing text on $page"
    }
    if ($page -eq 'Location' -and ($window.FindName('Location').Visibility -ne 'Visible' -or
        !$window.FindName('Destination').Text -or !$window.FindName('Size').Text -or
        $window.FindName('Primary').Visibility -ne 'Visible' -or !$window.FindName('ActionName').Text)) {
      throw "$language setup must offer a destination and installation on the opening screen"
    }
    if ($page -eq 'Installing' -and ($window.FindName('Primary').Visibility -ne 'Collapsed' -or
        $window.FindName('Progress').Visibility -ne 'Visible')) { throw 'Missing progress state' }
    if ($page -eq 'Finished' -and ($window.FindName('CompleteMark').Visibility -ne 'Visible' -or
        $window.FindName('Secondary').Visibility -ne 'Visible')) { throw 'Missing completion controls' }
    if ($PreviewDirectory) {
      Save-SetupPreview "$language-$page"
      if ($page -eq 'Location') {
        $menuToggle.RaiseEvent([System.Windows.RoutedEventArgs]::new($click))
        Save-SetupPreview "$language-Language"
        $menuToggle.RaiseEvent([System.Windows.RoutedEventArgs]::new($click))
      }
    }
  }
}
$app.Shutdown()
Write-Output 'PASS Virelo setup screens in five languages and language menu selection'
