using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using Forms = System.Windows.Forms;

internal sealed class SetupWizard
{
    private enum Page { Location, Installing, Finished }
    private static readonly string[] Languages = { "en", "ja", "zh-CN", "ko", "ru" };
    private readonly Window window;
    private readonly Dictionary<string, Dictionary<string, string>> translations;
    private readonly TextBox destination;
    private readonly Button languageToggle, primary, secondary, close, browse;
    private readonly Border languagePanel;
    private readonly ListBox languageChoices;
    private readonly string packageVersion;
    private readonly int installedSize;
    private bool languageMenuOpen;
    private Page page;
    private string locale, installedApp, errorKey;

    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length == 2 && args[0] == "--update")
        {
            int parentId;
            string current = WindowsInstaller.CurrentDirectory();
            if (current == null || !Int32.TryParse(args[1], out parentId) || parentId <= 0) return 2;
            try
            {
                Process parent = null;
                try { parent = Process.GetProcessById(parentId); }
                catch (ArgumentException) { /* The player has already exited. */ }
                if (parent != null)
                {
                    using (parent)
                    {
                        try
                        {
                            if (!parent.HasExited && !String.Equals(parent.ProcessName, "virelo-desktop",
                                StringComparison.OrdinalIgnoreCase)) return 2;
                        }
                        catch (InvalidOperationException) { /* Exited while checking. */ }
                        if (!parent.WaitForExit(60000)) return 1;
                    }
                }
                var installed = WindowsInstaller.Install(current, new WindowsInstaller.Preferences(current));
                Process.Start(new ProcessStartInfo(installed) { UseShellExecute = true });
                return 0;
            }
            catch (Exception error)
            {
                Console.Error.WriteLine(error.Message);
                var recovery = new Application();
                var wizard = new SetupWizard();
                wizard.SetError("failed");
                return recovery.Run(wizard.window);
            }
        }
        if (args.Length != 0)
        {
            if ((args.Length != 1 && args.Length != 3) || args[0] != "--silent" ||
                (args.Length == 3 && args[1] != "--install-dir")) return 2;
            try
            {
                WindowsInstaller.Install(args.Length == 3 ? args[2] : WindowsInstaller.DefaultDirectory(),
                    new WindowsInstaller.Preferences(WindowsInstaller.CurrentDirectory()));
                return 0;
            }
            catch (Exception error)
            {
                Console.Error.WriteLine(error.Message);
                return 1;
            }
        }
        var application = new Application();
        return application.Run(new SetupWizard().window);
    }

    private SetupWizard()
    {
        using (var stream = Resource("View")) window = (Window)XamlReader.Load(stream);
        using (var reader = new StreamReader(Resource("Strings")))
            translations = new JavaScriptSerializer().Deserialize<Dictionary<string, Dictionary<string, string>>>(reader.ReadToEnd());
        using (var reader = new StreamReader(Resource("Package")))
        {
            var package = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(reader.ReadToEnd());
            packageVersion = (string)package["version"];
            installedSize = Convert.ToInt32(package["size"]);
        }
        var culture = CultureInfo.CurrentUICulture;
        locale = culture.TwoLetterISOLanguageName == "zh" ? "zh-CN" : culture.TwoLetterISOLanguageName;
        if (!translations.ContainsKey(locale)) locale = "en";
        string savedLanguage = WindowsInstaller.SavedLanguage();
        if (savedLanguage != null && translations.ContainsKey(savedLanguage)) locale = savedLanguage;

        using (var image = Resource("Logo"))
        {
            var logo = new BitmapImage();
            logo.BeginInit();
            logo.CacheOption = BitmapCacheOption.OnLoad;
            logo.StreamSource = image;
            logo.EndInit();
            Get<Image>("Brand").Source = logo;
            window.Icon = logo;
        }
        var area = SystemParameters.WorkArea;
        if (area.Height < window.Height || area.Width < window.Width)
        {
            double scale = Math.Min(area.Height / window.Height, area.Width / window.Width);
            window.Width *= scale;
            window.Height *= scale;
            Get<Border>("Frame").LayoutTransform = new ScaleTransform(scale, scale);
        }
        destination = Get<TextBox>("Destination");
        string currentDirectory = WindowsInstaller.CurrentDirectory();
        var preferences = new WindowsInstaller.Preferences(currentDirectory);
        Get<CheckBox>("DesktopShortcut").IsChecked = preferences.Desktop;
        Get<CheckBox>("StartMenuShortcut").IsChecked = preferences.StartMenu;
        Get<CheckBox>("StartWithWindows").IsChecked = preferences.Startup;
        destination.Text = currentDirectory ?? WindowsInstaller.DefaultDirectory();
        destination.IsReadOnly = currentDirectory != null;
        destination.TextChanged += delegate { SetError(null); };
        languageToggle = Get<Button>("LanguageToggle");
        languagePanel = Get<Border>("LanguagePanel");
        languageChoices = Get<ListBox>("LanguageChoices");
        primary = Get<Button>("Primary");
        secondary = Get<Button>("Secondary");
        close = Get<Button>("Close");
        browse = Get<Button>("Browse");
        browse.Visibility = destination.IsReadOnly ? Visibility.Collapsed : Visibility.Visible;
        browse.Click += ChooseDirectory;
        languageToggle.Click += delegate { SetLanguageMenu(!languageMenuOpen); };
        foreach (string id in Languages)
        {
            languageChoices.Items.Add(new ListBoxItem { Content = translations[id]["languageName"], Tag = id });
        }
        languageChoices.PreviewMouseLeftButtonUp += (sender, args) =>
        {
            var source = args.OriginalSource as DependencyObject;
            var option = source == null ? null : ItemsControl.ContainerFromElement(languageChoices, source) as ListBoxItem;
            if (option == null) return;
            ChooseLanguage(option);
            args.Handled = true;
        };
        languageChoices.PreviewKeyDown += (sender, args) =>
        {
            var option = languageChoices.SelectedItem as ListBoxItem;
            if ((args.Key != Key.Enter && args.Key != Key.Space) || option == null) return;
            ChooseLanguage(option);
            args.Handled = true;
        };
        window.PreviewMouseDown += (sender, args) =>
        {
            if (languageMenuOpen && !languagePanel.IsMouseOver && !languageToggle.IsMouseOver)
            {
                SetLanguageMenu(false);
                // Dismissing the language menu must not also trigger Install.
                args.Handled = true;
            }
        };
        Get<Grid>("Header").MouseLeftButtonDown += delegate { window.DragMove(); };
        close.Click += delegate { window.Close(); };
        window.Closing += (sender, args) => { args.Cancel = page == Page.Installing; };
        window.PreviewKeyDown += (sender, args) =>
        {
            if (args.Key != Key.Escape) return;
            if (languageMenuOpen)
            {
                SetLanguageMenu(false);
                languageToggle.Focus();
            }
            else
            {
                window.Close();
            }
            args.Handled = true;
        };
        primary.Click += async delegate
        {
            if (page == Page.Location) await Install();
            else if (page == Page.Finished) OpenVirelo();
        };
        secondary.Click += delegate { window.Close(); };
        window.Loaded += delegate
        {
            if (SystemParameters.ClientAreaAnimation)
            {
                var scale = (ScaleTransform)window.FindName("LogoScale");
                scale.BeginAnimation(ScaleTransform.ScaleXProperty, Ease(.86, 1, 420));
                scale.BeginAnimation(ScaleTransform.ScaleYProperty, Ease(.86, 1, 420));
                Get<Grid>("Emblem").BeginAnimation(UIElement.OpacityProperty, Ease(.15, 1, 340));
            }
        };
        Update();
    }

    private static Stream Resource(string name)
    {
        return Assembly.GetExecutingAssembly().GetManifestResourceStream("Virelo.Setup." + name);
    }

    private T Get<T>(string name) where T : FrameworkElement { return (T)window.FindName(name); }
    private string Text(string key) { return translations[locale][key]; }
    private void SetText(string name, string key) { Get<TextBlock>(name).Text = Text(key); }

    private void Update()
    {
        bool configure = page == Page.Location;
        bool installing = page == Page.Installing;
        bool finished = page == Page.Finished;
        window.Title = Text("window");
        window.Language = XmlLanguage.GetLanguage(locale);
        SetText("LanguageName", "languageName");
        AutomationProperties.SetName(languageToggle, Text("language") + " " + Text("languageName"));
        AutomationProperties.SetName(languageChoices, Text("language"));
        AutomationProperties.SetName(close, Text("close"));
        AutomationProperties.SetName(destination, Text("location"));
        languageToggle.Visibility = configure ? Visibility.Visible : Visibility.Collapsed;
        close.Visibility = installing ? Visibility.Collapsed : Visibility.Visible;
        Get<Grid>("Page").Margin = new Thickness(52, configure ? 147 : 208, 52, 0);
        Get<Border>("CompleteMark").Visibility = finished ? Visibility.Visible : Visibility.Collapsed;
        var heading = Get<TextBlock>("Heading");
        heading.Text = configure ? "Virelo" : Text(installing ? "installing" : "ready");
        heading.FontSize = configure ? 34 : 27;
        Get<TextBlock>("Description").Text = configure ? "Windows x64   ·   v" + packageVersion
            : Text(installing ? "preparing" : "readyDetails");
        Get<TextBlock>("Size").Text = String.Format(Text("size"), installedSize);
        SetText("LocationLabel", "location");
        SetText("LocationHint", destination.IsReadOnly ? "existing" : "scope");
        Get<CheckBox>("DesktopShortcut").Content = Text("desktop");
        Get<CheckBox>("StartMenuShortcut").Content = Text("startMenu");
        Get<CheckBox>("StartWithWindows").Content = Text("startup");
        browse.Content = Text("browse");
        Get<StackPanel>("Location").Visibility = configure ? Visibility.Visible : Visibility.Collapsed;
        var progress = Get<Grid>("Progress");
        progress.Visibility = installing ? Visibility.Visible : Visibility.Collapsed;
        Get<TextBlock>("InstallingPath").Visibility = progress.Visibility;
        var slide = (TranslateTransform)window.FindName("ProgressSlide");
        slide.BeginAnimation(TranslateTransform.XProperty, null);
        if (installing && SystemParameters.ClientAreaAnimation)
        {
            slide.BeginAnimation(TranslateTransform.XProperty,
                new DoubleAnimation(-138, 454, TimeSpan.FromSeconds(1.45)) { RepeatBehavior = RepeatBehavior.Forever });
        }
        primary.Visibility = installing ? Visibility.Collapsed : Visibility.Visible;
        Get<FrameworkElement>("InstallIcon").Visibility = configure ? Visibility.Visible : Visibility.Collapsed;
        Get<FrameworkElement>("PlayIcon").Visibility = finished ? Visibility.Visible : Visibility.Collapsed;
        string action = Text(finished ? "open" : destination.IsReadOnly ? "reinstall" : "install");
        Get<TextBlock>("ActionName").Text = action;
        AutomationProperties.SetName(primary, action);
        secondary.Content = Text("finish");
        SetError(errorKey);
    }

    private void SetError(string key)
    {
        errorKey = key;
        Get<TextBlock>("Error").Text = key == null ? "" : Text(key);
        Get<TextBlock>("LocationHint").Visibility = page == Page.Location && key == null
            ? Visibility.Visible : Visibility.Collapsed;
        secondary.Visibility = page == Page.Finished && key == null ? Visibility.Visible : Visibility.Collapsed;
    }

    private void Show(Page next)
    {
        var logo = (TranslateTransform)window.FindName("LogoPosition");
        double previousPosition = logo.Y;
        double position = next == Page.Location ? 0 : 53;
        logo.Y = position;
        page = next;
        SetLanguageMenu(false);
        errorKey = null;
        Update();
        if (SystemParameters.ClientAreaAnimation)
        {
            logo.BeginAnimation(TranslateTransform.YProperty, Ease(previousPosition, position, 320));
            Get<Grid>("Page").BeginAnimation(UIElement.OpacityProperty,
                Ease(.25, 1, 235));
            ((TranslateTransform)window.FindName("PageSlide")).BeginAnimation(
                TranslateTransform.YProperty, Ease(12, 0, 260));
            if (next == Page.Finished)
            {
                var mark = (ScaleTransform)window.FindName("MarkScale");
                mark.BeginAnimation(ScaleTransform.ScaleXProperty, Ease(.55, 1, 270));
                mark.BeginAnimation(ScaleTransform.ScaleYProperty, Ease(.55, 1, 270));
            }
        }
        if (next == Page.Location && !destination.IsReadOnly) destination.Focus();
        else if (next == Page.Finished) primary.Focus();
    }

    private void SetLanguageMenu(bool open)
    {
        if (open == languageMenuOpen) return;
        languageMenuOpen = open;
        primary.IsDefault = !open;
        var arrow = (RotateTransform)window.FindName("LanguageArrow");
        double angle = arrow.Angle;
        arrow.Angle = open ? 180 : 0;
        if (SystemParameters.ClientAreaAnimation)
            arrow.BeginAnimation(RotateTransform.AngleProperty, Ease(angle, open ? 180 : 0, 170));
        var slide = (TranslateTransform)window.FindName("LanguageSlide");
        bool visible = languagePanel.Visibility == Visibility.Visible;
        double opacity = visible ? languagePanel.Opacity : 0;
        double offset = visible ? slide.Y : -8;
        languagePanel.IsHitTestVisible = open;
        languagePanel.Opacity = open ? 1 : 0;
        slide.Y = open ? 0 : -6;
        if (open)
        {
            languagePanel.Visibility = Visibility.Visible;
            languageChoices.SelectedIndex = Array.IndexOf(Languages, locale);
            ((ListBoxItem)languageChoices.SelectedItem).Focus();
        }

        if (!SystemParameters.ClientAreaAnimation)
        {
            languagePanel.Visibility = open ? Visibility.Visible : Visibility.Collapsed;
            return;
        }
        int duration = open ? 180 : 125;
        var fade = Ease(opacity, open ? 1 : 0, duration);
        if (!open)
        {
            fade.Completed += delegate
            {
                if (!languageMenuOpen && languagePanel.Opacity < .01)
                    languagePanel.Visibility = Visibility.Collapsed;
            };
        }
        languagePanel.BeginAnimation(UIElement.OpacityProperty, fade);
        slide.BeginAnimation(TranslateTransform.YProperty, Ease(offset, open ? 0 : -6, duration));
    }

    private static DoubleAnimation Ease(double from, double to, int duration)
    {
        return new DoubleAnimation(from, to, TimeSpan.FromMilliseconds(duration))
        {
            EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
            FillBehavior = FillBehavior.Stop
        };
    }

    private void ChooseLanguage(ListBoxItem option)
    {
        locale = (string)option.Tag;
        SetLanguageMenu(false);
        Update();
        languageToggle.Focus();
    }

    private void ChooseDirectory(object sender, RoutedEventArgs args)
    {
        using (var chooser = new Forms.FolderBrowserDialog { Description = Text("folderHint"), ShowNewFolderButton = true })
        {
            if (chooser.ShowDialog() != Forms.DialogResult.OK) return;
            string parent = chooser.SelectedPath;
            try
            {
                string preferred = String.Equals(Path.GetFileName(parent), "Virelo", StringComparison.OrdinalIgnoreCase)
                    ? parent : Path.Combine(parent, "Virelo");
                destination.Text = WindowsInstaller.AvailableDirectory(preferred);
            }
            catch (Exception error)
            {
                Console.Error.WriteLine(error.Message);
                SetError("badFolder");
            }
        }
    }

    private async Task Install()
    {
        string path;
        try { path = WindowsInstaller.ValidateDirectory(destination.Text); }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            SetError(error is InstallFolderOccupiedException ? "occupiedFolder" : "badFolder");
            return;
        }
        var preferences = new WindowsInstaller.Preferences(null)
        {
            Language = locale,
            Desktop = Get<CheckBox>("DesktopShortcut").IsChecked == true,
            StartMenu = Get<CheckBox>("StartMenuShortcut").IsChecked == true,
            Startup = Get<CheckBox>("StartWithWindows").IsChecked == true
        };
        Show(Page.Installing);
        try
        {
            var progress = new Progress<WindowsInstaller.Stage>(stage =>
            {
                if (page == Page.Installing)
                    SetText("Description", stage == WindowsInstaller.Stage.Installing ? "installingDetails" : "verifying");
            });
            installedApp = await Task.Run(() => WindowsInstaller.Install(path, preferences, progress));
            Show(Page.Finished);
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            Show(Page.Location);
            SetError(error is InstallFolderOccupiedException ? "occupiedFolder" : "failed");
        }
    }

    private void OpenVirelo()
    {
        try
        {
            Process.Start(new ProcessStartInfo(installedApp) { UseShellExecute = true });
            window.Close();
        }
        catch (System.ComponentModel.Win32Exception)
        {
            SetError("openFailed");
        }
    }
}
