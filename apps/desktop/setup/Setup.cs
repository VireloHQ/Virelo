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
    private enum Page { Welcome, Location, Installing, Finished }
    private static readonly string[] Languages = { "en", "ja", "zh-CN", "ko", "ru" };
    private readonly Window window;
    private readonly Dictionary<string, Dictionary<string, string>> translations;
    private readonly TextBox destination;
    private readonly Button languageToggle, primary, secondary, close, browse;
    private readonly Border languagePanel;
    private Page page;
    private string locale, installedApp;

    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Length != 0)
        {
            if ((args.Length != 1 && args.Length != 3) || args[0] != "--silent" ||
                (args.Length == 3 && args[1] != "--install-dir")) return 2;
            try
            {
                WindowsInstaller.Install(args.Length == 3 ? args[2] : WindowsInstaller.DefaultDirectory());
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
        var culture = CultureInfo.CurrentUICulture;
        locale = culture.TwoLetterISOLanguageName == "zh" ? "zh-CN" : culture.TwoLetterISOLanguageName;
        if (!translations.ContainsKey(locale)) locale = "en";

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
        destination = Get<TextBox>("Destination");
        string currentDirectory = WindowsInstaller.CurrentDirectory();
        destination.Text = currentDirectory ?? WindowsInstaller.DefaultDirectory();
        destination.IsReadOnly = currentDirectory != null;
        languageToggle = Get<Button>("LanguageToggle");
        languagePanel = Get<Border>("LanguagePanel");
        primary = Get<Button>("Primary");
        secondary = Get<Button>("Secondary");
        close = Get<Button>("Close");
        browse = Get<Button>("Browse");
        browse.Visibility = destination.IsReadOnly ? Visibility.Collapsed : Visibility.Visible;
        browse.Click += ChooseDirectory;
        languageToggle.Click += delegate { SetLanguageMenu(!languagePanel.IsVisible); };
        foreach (string id in Languages)
        {
            string choice = id;
            var option = new Button
            {
                Content = translations[id]["languageName"],
                Background = Brushes.Transparent,
                HorizontalContentAlignment = HorizontalAlignment.Left
            };
            option.Click += delegate
            {
                locale = choice;
                SetLanguageMenu(false);
                Get<TextBlock>("Error").Text = "";
                Update();
                languageToggle.Focus();
            };
            Get<StackPanel>("LanguageChoices").Children.Add(option);
        }
        window.PreviewMouseDown += delegate
        {
            if (languagePanel.IsVisible && !languagePanel.IsMouseOver && !languageToggle.IsMouseOver)
                SetLanguageMenu(false);
        };
        Get<Grid>("Header").MouseLeftButtonDown += delegate { window.DragMove(); };
        close.Click += delegate { window.Close(); };
        window.Closing += (sender, args) => { args.Cancel = page == Page.Installing; };
        window.PreviewKeyDown += (sender, args) =>
        {
            if (args.Key != Key.Escape) return;
            if (languagePanel.IsVisible)
            {
                SetLanguageMenu(false);
                languageToggle.Focus();
            }
            else
            {
                GoBack();
            }
            args.Handled = true;
        };
        primary.Click += async delegate
        {
            if (page == Page.Welcome) Show(Page.Location);
            else if (page == Page.Location) await Install();
            else if (page == Page.Finished) OpenVirelo();
        };
        secondary.Click += delegate { GoBack(); };
        window.Loaded += delegate { primary.Focus(); };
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
        bool canChangeLanguage = page == Page.Welcome || page == Page.Location;
        window.Title = Text("window");
        window.Language = XmlLanguage.GetLanguage(locale);
        SetText("LanguageName", "languageName");
        AutomationProperties.SetName(languageToggle, Text("language"));
        AutomationProperties.SetName(close, Text("close"));
        AutomationProperties.SetName(destination, Text("location"));
        languageToggle.Visibility = canChangeLanguage ? Visibility.Visible : Visibility.Collapsed;
        close.IsEnabled = page != Page.Installing;
        SetText("WelcomeStep", "welcomeStep");
        SetText("LocationStep", "location");
        SetText("FinishStep", "finishStep");
        Get<TextBlock>("WelcomeStep").Foreground = (Brush)window.FindResource(page == Page.Welcome ? "Accent" : "Muted");
        Get<TextBlock>("LocationStep").Foreground = (Brush)window.FindResource(page == Page.Location || page == Page.Installing ? "Accent" : "Muted");
        Get<TextBlock>("FinishStep").Foreground = (Brush)window.FindResource(page == Page.Finished ? "Accent" : "Muted");
        SetText("Heading", page == Page.Welcome ? "welcome" : page == Page.Location ? "options" :
            page == Page.Installing ? "installing" : "ready");
        SetText("Description", page == Page.Welcome ? "intro" : page == Page.Location ? "optionsIntro" :
            page == Page.Installing ? "installingDetails" : "readyDetails");
        Get<StackPanel>("PageBody").VerticalAlignment = page == Page.Location
            ? VerticalAlignment.Top : VerticalAlignment.Center;
        SetText("LocationLabel", "location");
        SetText("LocationHint", destination.IsReadOnly ? "existing" : "folderHint");
        browse.Content = Text("browse");
        Get<StackPanel>("Location").Visibility = page == Page.Location ? Visibility.Visible : Visibility.Collapsed;
        var progress = Get<Grid>("Progress");
        progress.Visibility = page == Page.Installing ? Visibility.Visible : Visibility.Collapsed;
        var slide = (TranslateTransform)window.FindName("ProgressSlide");
        slide.BeginAnimation(TranslateTransform.XProperty, null);
        if (page == Page.Installing && SystemParameters.ClientAreaAnimation)
        {
            slide.BeginAnimation(TranslateTransform.XProperty,
                new DoubleAnimation(-96, 454, TimeSpan.FromSeconds(1.4)) { RepeatBehavior = RepeatBehavior.Forever });
        }
        primary.Visibility = secondary.Visibility = page == Page.Installing ? Visibility.Collapsed : Visibility.Visible;
        primary.Content = Text(page == Page.Welcome ? "start" : page == Page.Location ? "install" : "open");
        secondary.Content = Text(page == Page.Location ? "back" : page == Page.Finished ? "finish" : "cancel");
    }

    private void Show(Page next)
    {
        page = next;
        SetLanguageMenu(false);
        Get<TextBlock>("Error").Text = "";
        Update();
        if (SystemParameters.ClientAreaAnimation)
            Get<Grid>("Page").BeginAnimation(UIElement.OpacityProperty,
                new DoubleAnimation(.4, 1, TimeSpan.FromMilliseconds(150)));
        if (next == Page.Location && !destination.IsReadOnly) destination.Focus();
        else if (next != Page.Installing) primary.Focus();
    }

    private void SetLanguageMenu(bool open)
    {
        languagePanel.Visibility = open ? Visibility.Visible : Visibility.Collapsed;
        if (open) ((Button)Get<StackPanel>("LanguageChoices").Children[0]).Focus();
    }

    private void GoBack()
    {
        if (page == Page.Location) Show(Page.Welcome);
        else if (page != Page.Installing) window.Close();
    }

    private void ChooseDirectory(object sender, RoutedEventArgs args)
    {
        using (var chooser = new Forms.FolderBrowserDialog { Description = Text("folderHint"), ShowNewFolderButton = true })
        {
            if (chooser.ShowDialog() != Forms.DialogResult.OK) return;
            string parent = chooser.SelectedPath;
            destination.Text = String.Equals(Path.GetFileName(parent), "Virelo", StringComparison.OrdinalIgnoreCase)
                ? parent : Path.Combine(parent, "Virelo");
        }
    }

    private async Task Install()
    {
        string path;
        try { path = WindowsInstaller.ValidateDirectory(destination.Text); }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            SetText("Error", "badFolder");
            return;
        }
        Show(Page.Installing);
        try
        {
            installedApp = await Task.Run(() => WindowsInstaller.Install(path));
            Show(Page.Finished);
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            Show(Page.Location);
            SetText("Error", "failed");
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
            SetText("Error", "openFailed");
        }
    }
}
