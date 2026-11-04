// Handoff installer entry point. Per-user install, no admin rights needed.
// Interactive wizard by default; silent flags exist for scripted installs:
//   HandoffSetup.exe /SILENT [/DIR="path"] [/NODESKTOP]
//   HandoffSetup.exe /uninstall [/SILENT] [/REMOVEDATA]
// Exit codes: 0 ok, 1 error, 2 blocked (disk space or missing target).
using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace HandoffSetup
{
    internal static class Program
    {
        [DllImport("kernel32.dll")]
        private static extern bool AttachConsole(int pid);

        [STAThread]
        private static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            bool silent = Has(args, "/silent");
            if (silent)
            {
                try { AttachConsole(-1); } catch { }
            }
            if (Has(args, "/shot"))
            {
                try { AttachConsole(-1); } catch { }
                string shotDir = Value(args, "/shot");
                if (string.IsNullOrEmpty(shotDir)) shotDir = ".logs/installer-ui";
                if (!Path.IsPathRooted(shotDir)) shotDir = Path.Combine(AppDir(), shotDir);
                return ShotRunner.Run(shotDir);
            }
            if (Has(args, "/uninstall"))
            {
                bool removeData = Has(args, "/removedata");
                if (silent) return UninstallEngine.RunSilent(removeData, Console.WriteLine);
                using (UninstallForm f = new UninstallForm())
                {
                    return f.ShowDialog() == DialogResult.OK ? 0 : 1;
                }
            }
            string dir = Value(args, "/dir") ?? InstallEngine.DefaultDir();
            bool desktop = !Has(args, "/nodesktop");
            if (silent)
            {
                if (Has(args, "/installprereqs"))
                {
                    List<PrereqTarget> targets;
                    try
                    {
                        targets = PrereqUi.BuildTargets(new DefaultPrereqIo(), InstallEngine.DetectLive);
                    }
                    catch (Exception ex)
                    {
                        Console.WriteLine("prereqs: could not reach the download index: " + ex.Message);
                        return 1;
                    }
                    List<PrereqInstaller.ItemResult> rs = PrereqInstaller.InstallMissing(
                        new DefaultPrereqIo(), InstallEngine.DetectLive, targets,
                        (t) => true, Console.WriteLine,
                        Path.Combine(Path.GetTempPath(), "HandoffSetup-prereqs"));
                    foreach (PrereqInstaller.ItemResult r in rs)
                    {
                        if (r.Outcome != "skipped" && r.Outcome != "installed") return 1;
                    }
                }
                return InstallEngine.RunSilent(dir, desktop, Console.WriteLine);
            }
            Application.Run(new SetupForm(dir, desktop));
            return 0;
        }

        private static bool Has(string[] args, string flag)
        {
            foreach (string a in args)
            {
                if (string.Equals(a, flag, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        private static string AppDir()
        {
            try
            {
                string p = Assembly.GetExecutingAssembly().Location;
                return Path.GetDirectoryName(p) ?? Directory.GetCurrentDirectory();
            }
            catch { return Directory.GetCurrentDirectory(); }
        }

        private static string Value(string[] args, string flag)
        {
            foreach (string a in args)
            {
                if (a.StartsWith(flag + "=", StringComparison.OrdinalIgnoreCase))
                    return a.Substring(flag.Length + 1).Trim().Trim('"');
            }
            return null;
        }
    }
}
