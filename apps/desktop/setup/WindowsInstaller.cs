using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.RegularExpressions;
using Microsoft.Win32;

internal static class WindowsInstaller
{
    internal const string AppName = "virelo-desktop.exe";
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

    private const string DesktopKey = @"Software\Virelo\Desktop";

    internal static string SavedLanguage()
    {
        using (var key = Registry.CurrentUser.OpenSubKey(DesktopKey))
            return key == null ? null : key.GetValue("Language") as string;
    }

    internal sealed class Preferences
    {
        internal bool Desktop, StartMenu, Startup;
        internal string Language;

        internal Preferences(string current)
        {
            Desktop = current == null || File.Exists(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Virelo.lnk"));
            StartMenu = current == null || File.Exists(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Virelo.lnk"));
            if (current != null)
            {
                using (var key = Registry.CurrentUser.OpenSubKey(RunKey))
                    Startup = key != null && String.Equals(key.GetValue("Virelo") as string,
                        "\"" + Path.Combine(current, AppName) + "\"", StringComparison.OrdinalIgnoreCase);
            }
        }

        internal void Apply(string app)
        {
            string command = "\"" + app + "\"";
            using (var key = Registry.CurrentUser.CreateSubKey(RunKey))
            {
                if (Startup) key.SetValue("Virelo", command);
                else if (String.Equals(key.GetValue("Virelo") as string, command, StringComparison.OrdinalIgnoreCase))
                    key.DeleteValue("Virelo", false);
            }
            if (Language != null)
            {
                using (var key = Registry.CurrentUser.CreateSubKey(DesktopKey))
                    key.SetValue("Language", Language);
            }
        }
    }

    internal static string CurrentDirectory()
    {
        // This is the per-user Open With registration written by our NSIS hook.
        using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Classes\Applications\virelo-desktop.exe\shell\open\command"))
        {
            var command = key == null ? null : key.GetValue("") as string;
            if (String.IsNullOrEmpty(command) || command[0] != '"') return null;
            int end = command.IndexOf('"', 1);
            if (end < 2) return null;
            string app = command.Substring(1, end - 1);
            return String.Equals(Path.GetFileName(app), AppName, StringComparison.OrdinalIgnoreCase) && File.Exists(app)
                ? Path.GetDirectoryName(app) : null;
        }
    }

    internal static string DefaultDirectory()
    {
        return CurrentDirectory() ?? NewInstallDirectory(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData));
    }

    internal static string NewInstallDirectory(string localAppData)
    {
        return AvailableDirectory(Path.Combine(localAppData, "Programs", "Virelo"));
    }

    internal static string AvailableDirectory(string preferred)
    {
        string candidate = preferred;
        for (int number = 2; PathExistsAndIsUnavailable(candidate); number++)
            candidate = preferred + " (" + number + ")";
        return candidate;
    }

    private static bool PathExistsAndIsUnavailable(string path)
    {
        var directory = new DirectoryInfo(path);
        return File.Exists(path) || (directory.Exists &&
            ((directory.Attributes & FileAttributes.ReparsePoint) != 0 || directory.EnumerateFileSystemInfos().Any()));
    }

    internal static string ValidateDirectory(string path)
    {
        if (String.IsNullOrWhiteSpace(path) || !Regex.IsMatch(path.Trim(), @"^[a-zA-Z]:[\\/]"))
            throw new ArgumentException("Choose an absolute local folder.");
        path = Path.GetFullPath(path.Trim()).TrimEnd(Path.DirectorySeparatorChar);
        string root = Path.GetPathRoot(path);
        if (String.Equals(path, root.TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase) ||
            new DriveInfo(root).DriveType != DriveType.Fixed || File.Exists(path))
            throw new ArgumentException("Choose a folder on a local drive.");

        for (var folder = new DirectoryInfo(path); folder != null; folder = folder.Parent)
            if (folder.Exists && (folder.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new ArgumentException("Choose a folder outside redirected locations.");

        string current = CurrentDirectory();
        if (current != null)
        {
            if (!String.Equals(current, path, StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("Use the current Virelo installation folder.");
        }
        else if (Directory.Exists(path) && Directory.EnumerateFileSystemEntries(path).Any())
        {
            throw new InstallFolderOccupiedException();
        }
        return path;
    }

    internal enum Stage { Installing, Verifying }

    internal static string Install(string path, Preferences preferences, IProgress<Stage> progress = null)
    {
        path = ValidateDirectory(path);
        string payload = Path.Combine(Path.GetTempPath(), "virelo-setup-" + Guid.NewGuid().ToString("N") + ".exe");
        try
        {
            using (var input = Assembly.GetExecutingAssembly().GetManifestResourceStream("Virelo.Setup.Payload"))
            using (var output = new FileStream(payload, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                input.CopyTo(output);
            if (progress != null) progress.Report(Stage.Installing);
            // NSIS reads all characters after /D= as the directory, without surrounding quotes.
            string arguments = "/S /NS /VIRELOWIZARD" + (preferences.Desktop ? " /VIRELODESKTOP" : "")
                + (preferences.StartMenu ? " /VIRELOMENU" : "") + " /D=" + path;
            using (var process = Process.Start(new ProcessStartInfo(payload, arguments)
            {
                UseShellExecute = false,
                CreateNoWindow = true
            }))
            {
                process.WaitForExit();
                if (process.ExitCode != 0)
                    throw new InvalidOperationException("Setup exited with status " + process.ExitCode + ".");
            }
            if (progress != null) progress.Report(Stage.Verifying);
            string app = Path.Combine(path, AppName);
            if (!File.Exists(app) || !File.Exists(Path.Combine(path, "uninstall.exe")) ||
                !String.Equals(CurrentDirectory(), path, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("Setup did not register the Virelo installation.");
            preferences.Apply(app);
            return app;
        }
        finally
        {
            File.Delete(payload);
        }
    }
}

internal sealed class InstallFolderOccupiedException : ArgumentException
{
    internal InstallFolderOccupiedException() : base("This folder already contains files. Choose an empty folder.") { }
}
