// Handoff Setup wizard and install engine. Per-user install into
// %LOCALAPPDATA%\Programs\Handoff: no admin rights, clean uninstall.
// App data already lives in %LOCALAPPDATA%\Handoff at runtime, so the
// install folder holds only versioned files. No network calls: missing
// prerequisites are reported with their official download pages.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using Microsoft.Win32;

namespace HandoffSetup
{
    internal sealed class Prereq
    {
        public string Name;
        public string Detail;
        public bool Ok;
        public string Url;
    }

    internal static class InstallEngine
    {
        public const string AppVersion = "1.0.0";
        public const string AppName = "Handoff";
        // About 11.5 GB of local models on first run; 15 GB keeps margin.
        public const long RequiredFreeBytes = 15L * 1024 * 1024 * 1024;
        public const string UninstallKey =
            @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Handoff";

        public static readonly string[] ModelNames = new string[]
        {
            "llama3.1:8b", "llama-guard3:8b", "nomic-embed-text:v1.5",
        };

        public static string DefaultDir()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Programs", "Handoff");
        }

        public static string StartMenuDir()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.StartMenu),
                "Programs", "Handoff");
        }

        public static string DesktopLink()
        {
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                "Handoff.lnk");
        }

        public static string InstalledExe(string dir)
        {
            return Path.Combine(dir, "Handoff.exe");
        }

        // ---- prerequisite checks (read-only, loopback at most) ----

        public static List<Prereq> CheckPrereqs()
        {
            List<Prereq> list = new List<Prereq>();
            list.Add(new Prereq
            {
                Name = "WebView2 runtime",
                Detail = WebView2Version() ?? "not found",
                Ok = WebView2Version() != null,
                Url = "https://developer.microsoft.com/microsoft-edge/webview2/",
            });
            list.Add(new Prereq
            {
                Name = "Node.js 24+",
                Detail = NodeVersion() ?? "not found",
                Ok = NodeVersion() != null,
                Url = "https://nodejs.org/en/download",
            });
            list.Add(new Prereq
            {
                Name = "Python 3.12+",
                Detail = PythonVersion() ?? "not found",
                Ok = PythonVersion() != null,
                Url = "https://www.python.org/downloads/",
            });
            list.Add(new Prereq
            {
                Name = "Ollama",
                Detail = OllamaPresent() ? "found" : "not found",
                Ok = OllamaPresent(),
                Url = "https://ollama.com/download",
            });
            return list;
        }

        internal static string DetectLive(PrereqId id)
        {
            switch (id)
            {
                case PrereqId.WebView2: return WebView2Version();
                case PrereqId.Node: return NodeVersion();
                case PrereqId.Python: return PythonVersion();
                case PrereqId.Ollama: return OllamaPresent() ? "found" : null;
                default: return null;
            }
        }

        internal static string WebView2Version()
        {
            const string sub =
                @"SOFTWARE\Microsoft\EdgeUpdate\ClientState\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
            foreach (RegistryKey hive in new RegistryKey[] { Registry.LocalMachine, Registry.CurrentUser })
            {
                try
                {
                    using (RegistryKey k = hive.OpenSubKey(sub, false))
                    {
                        if (k == null) continue;
                        string pv = k.GetValue("pv") as string;
                        if (!string.IsNullOrEmpty(pv)) return pv;
                    }
                }
                catch { }
            }
            return null;
        }

        private static string RunOut(string exe, string argv, int timeoutMs)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo(exe, argv);
                psi.UseShellExecute = false;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                psi.CreateNoWindow = true;
                psi.WindowStyle = ProcessWindowStyle.Hidden;
                using (Process p = Process.Start(psi))
                {
                    if (p == null) return null;
                    if (!p.WaitForExit(timeoutMs)) { try { p.Kill(); } catch { } return null; }
                    if (p.ExitCode != 0) return null;
                    return (p.StandardOutput.ReadToEnd() + p.StandardError.ReadToEnd()).Trim();
                }
            }
            catch { return null; }
        }

        internal static string NodeVersion()
        {
            string v = RunOut("node", "--version", 8000);
            if (v == null) return null;
            Match m = Regex.Match(v, @"v(\d+)\.");
            if (!m.Success) return null;
            int major;
            if (!int.TryParse(m.Groups[1].Value, out major) || major < 24) return null;
            return v.Split('\n')[0].Trim();
        }

        internal static string PythonVersion()
        {
            foreach (string exe in new string[] { "py", "python", "python3" })
            {
                string v = RunOut(exe, "--version", 8000);
                if (v == null) continue;
                Match m = Regex.Match(v, @"Python (\d+)\.(\d+)");
                if (!m.Success) continue;
                int major, minor;
                if (int.TryParse(m.Groups[1].Value, out major) &&
                    int.TryParse(m.Groups[2].Value, out minor) &&
                    (major > 3 || (major == 3 && minor >= 12)))
                    return exe + " " + m.Value;
            }
            return null;
        }

        internal static bool OllamaPresent()
        {
            if (RunOut("ollama", "--version", 8000) != null) return true;
            try
            {
                using (System.Net.WebClient wc = new System.Net.WebClient())
                {
                    wc.Headers.Add("Accept", "application/json");
                    string body = wc.DownloadString("http://127.0.0.1:11434/api/version");
                    return body.Contains("version");
                }
            }
            catch { return false; }
        }

        public static long FreeBytesFor(string dir)
        {
            try
            {
                string root = Path.GetPathRoot(Path.GetFullPath(dir));
                foreach (DriveInfo d in DriveInfo.GetDrives())
                {
                    if (string.Equals(d.Name, root, StringComparison.OrdinalIgnoreCase))
                        return d.AvailableFreeSpace;
                }
            }
            catch { }
            return -1;
        }

        // ---- install ----

        public static void ExtractPayload(string target, Action<int, int> progress)
        {
            Assembly asm = Assembly.GetExecutingAssembly();
            using (Stream s = asm.GetManifestResourceStream("HandoffSetup.payload.zip"))
            {
                if (s == null) throw new InvalidOperationException("installer payload is missing.");
                using (ZipArchive zip = new ZipArchive(s, ZipArchiveMode.Read))
                {
                    int i = 0;
                    int n = zip.Entries.Count;
                    foreach (ZipArchiveEntry e in zip.Entries)
                    {
                        i++;
                        if (progress != null && i % 8 == 0) progress(i, n);
                        if (string.IsNullOrEmpty(e.Name)) continue;
                        string dst = Path.Combine(target, e.FullName.Replace('/', Path.DirectorySeparatorChar));
                        Directory.CreateDirectory(Path.GetDirectoryName(dst));
                        using (Stream src = e.Open())
                        using (FileStream out_ = new FileStream(dst, FileMode.Create, FileAccess.Write))
                        {
                            src.CopyTo(out_);
                        }
                    }
                    if (progress != null) progress(n, n);
                }
                using (StreamWriter log = new StreamWriter(Path.Combine(target, "install.log"), false))
                {
                    foreach (string f in Directory.GetFiles(target, "*", SearchOption.AllDirectories))
                    {
                        string rel = f.Substring(target.Length).TrimStart(Path.DirectorySeparatorChar);
                        if (string.Equals(rel, "install.log", StringComparison.OrdinalIgnoreCase)) continue;
                        log.WriteLine(rel);
                    }
                }
            }
        }

        public static void WriteShortcut(string linkPath, string exe)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(linkPath));
            Type shellType = Type.GetTypeFromProgID("WScript.Shell");
            object shell = Activator.CreateInstance(shellType);
            object link = shellType.InvokeMember("CreateShortcut",
                System.Reflection.BindingFlags.InvokeMethod, null, shell,
                new object[] { linkPath });
            try
            {
                link.GetType().InvokeMember("TargetPath",
                    System.Reflection.BindingFlags.SetProperty, null, link,
                    new object[] { exe });
                link.GetType().InvokeMember("WorkingDirectory",
                    System.Reflection.BindingFlags.SetProperty, null, link,
                    new object[] { Path.GetDirectoryName(exe) });
                link.GetType().InvokeMember("IconLocation",
                    System.Reflection.BindingFlags.SetProperty, null, link,
                    new object[] { exe + ",0" });
                link.GetType().InvokeMember("Save",
                    System.Reflection.BindingFlags.InvokeMethod, null, link, null);
            }
            finally { System.Runtime.InteropServices.Marshal.ReleaseComObject(link); }
        }

        public static void RegisterUninstall(string dir, long sizeKb)
        {
            string uninstallExe = Path.Combine(dir, "Uninstall.exe");
            File.Copy(Assembly.GetExecutingAssembly().Location, uninstallExe, true);
            using (RegistryKey k = Registry.CurrentUser.CreateSubKey(UninstallKey))
            {
                k.SetValue("DisplayName", AppName);
                k.SetValue("DisplayVersion", AppVersion);
                k.SetValue("Publisher", AppName);
                k.SetValue("InstallLocation", dir);
                k.SetValue("DisplayIcon", InstalledExe(dir) + ",0");
                k.SetValue("UninstallString", "\"" + uninstallExe + "\"");
                k.SetValue("QuietUninstallString", "\"" + uninstallExe + "\" /uninstall /SILENT");
                k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                k.SetValue("EstimatedSize", (int)Math.Min(sizeKb, int.MaxValue), RegistryValueKind.DWord);
            }
        }

        public static string InstalledDirFromRegistry()
        {
            try
            {
                using (RegistryKey k = Registry.CurrentUser.OpenSubKey(UninstallKey, false))
                {
                    if (k == null) return null;
                    string dir = k.GetValue("InstallLocation") as string;
                    return string.IsNullOrEmpty(dir) ? null : dir;
                }
            }
            catch { return null; }
        }

        public static long DirSizeKb(string dir)
        {
            long total = 0;
            try
            {
                foreach (string f in Directory.GetFiles(dir, "*", SearchOption.AllDirectories))
                {
                    try { total += new FileInfo(f).Length; } catch { }
                }
            }
            catch { }
            return total / 1024;
        }

        public static int RunSilent(string dir, bool desktop, Action<string> log)
        {
            Action<string> say = log ?? ((s) => { });
            try
            {
                long free = FreeBytesFor(dir);
                say("disk: " + (free < 0 ? "unknown" : (free / (1024 * 1024 * 1024)) + " GB free"));
                if (free >= 0 && free < RequiredFreeBytes) { say("blocked: need about 15 GB free"); return 2; }
                Directory.CreateDirectory(dir);
                say("extract: " + dir);
                ExtractPayload(dir, null);
                say("shortcut: start menu");
                WriteShortcut(Path.Combine(StartMenuDir(), "Handoff.lnk"), InstalledExe(dir));
                if (desktop) { say("shortcut: desktop"); WriteShortcut(DesktopLink(), InstalledExe(dir)); }
                say("register: apps and features");
                RegisterUninstall(dir, DirSizeKb(dir));
                say("done");
                return 0;
            }
            catch (Exception ex) { say("error: " + ex.GetType().Name + " at " + ex.StackTrace); return 1; }
        }
    }

    internal static class UninstallEngine
    {
        public static int RunSilent(bool removeData, Action<string> log)
        {
            Action<string> say = log ?? ((s) => { });
            try
            {
                string dir = InstallEngine.InstalledDirFromRegistry();
                if (string.IsNullOrEmpty(dir)) { say("error: install location not registered"); return 1; }
                say("remove: " + dir);
                RemoveInstall(dir);
                if (removeData) { say("remove: app data and models"); RemoveAppData(); }
                say("done");
                return 0;
            }
            catch (Exception ex) { say("error: " + ex.GetType().Name); return 1; }
        }

        public static void RemoveInstall(string dir)
        {
            try { File.Delete(Path.Combine(InstallEngine.StartMenuDir(), "Handoff.lnk")); } catch { }
            try { Directory.Delete(InstallEngine.StartMenuDir(), false); } catch { }
            try { File.Delete(InstallEngine.DesktopLink()); } catch { }
            try { Registry.CurrentUser.DeleteSubKey(InstallEngine.UninstallKey, false); } catch { }
            // Delete payload files first (the running Uninstall.exe is locked),
            // then the directory itself once this process has exited.
            try
            {
                string log = Path.Combine(dir, "install.log");
                if (File.Exists(log))
                {
                    foreach (string rel in File.ReadAllLines(log))
                    {
                        try { File.Delete(Path.Combine(dir, rel)); } catch { }
                    }
                    try { File.Delete(log); } catch { }
                }
            }
            catch { }
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo("cmd.exe",
                    "/c timeout /t 2 /nobreak >nul & rd /s /q \"" + dir + "\"");
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.WindowStyle = ProcessWindowStyle.Hidden;
                Process.Start(psi);
            }
            catch { }
        }

        public static void RemoveAppData()
        {
            try
            {
                string data = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "Handoff");
                if (Directory.Exists(data)) Directory.Delete(data, true);
            }
            catch { }
            foreach (string model in InstallEngine.ModelNames)
            {
                try
                {
                    ProcessStartInfo psi = new ProcessStartInfo("ollama", "rm " + model);
                    psi.UseShellExecute = false;
                    psi.CreateNoWindow = true;
                    psi.WindowStyle = ProcessWindowStyle.Hidden;
                    using (Process p = Process.Start(psi)) { if (p != null) p.WaitForExit(60000); }
                }
                catch { }
            }
        }
    }


    internal sealed class UninstallForm : Form
    {
        public UninstallForm()
        {
            AutoScaleMode = AutoScaleMode.Dpi;
            try
            {
                Icon appIcon = Palette.AppIcon();
                if (appIcon != null) Icon = appIcon;
            }
            catch { }
            TableLayoutPanel root = new TableLayoutPanel();
            root.Dock = DockStyle.Fill;
            root.BackColor = Palette.Bg;
            root.Margin = new Padding(0);
            root.Padding = new Padding(24);
            root.ColumnCount = 1;
            root.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            root.GrowStyle = TableLayoutPanelGrowStyle.AddRows;
            Controls.Add(root);
            Text = "Uninstall Handoff";
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(480, 220);
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            BackColor = Palette.Bg;
            ForeColor = Color.White;
            Label q = Palette.MakeLabel("Remove Handoff from this PC?", 12, Color.White, true);
            // Default to keep: models and app data stay unless asked for.
            q.Text = "Remove Handoff from this PC?";
            q.AutoSize = false;
            q.AutoSize = true;
            q.MaximumSize = new Size(432, 0);
            q.Margin = new Padding(0, 0, 0, 0);
            q.Font = Palette.Ui(12, FontStyle.Bold); // same as MakeLabel
            q.ForeColor = Color.White; // same as MakeLabel
            root.Controls.Add(q);
            CheckBox data = new CheckBox();
            data.Text = "Also remove downloaded models and app data (about 12 GB)";
            data.Checked = false;
            data.AutoSize = false;
            data.AutoSize = true;
            data.MaximumSize = new Size(432, 0);
            data.Margin = new Padding(0, 12, 0, 0);
            data.Font = Palette.Ui(9, FontStyle.Regular);
            data.ForeColor = Palette.Ink;
            root.Controls.Add(data);
            Label note = Palette.MakeLabel("Kept by default: models, settings and run history stay on this PC.", 9, Palette.Mut);
            note.AccessibleName = "uninstall keep note";
            note.AutoSize = false;
            note.AutoSize = true;
            note.MaximumSize = new Size(432, 0);
            note.Margin = new Padding(0, 8, 0, 0);
            note.ForeColor = Palette.Mut; // same as MakeLabel
            root.Controls.Add(note);
            FlowLayoutPanel row = new FlowLayoutPanel();
            row.FlowDirection = FlowDirection.RightToLeft;
            row.WrapContents = false;
            row.BackColor = Color.Transparent;
            row.Dock = DockStyle.Top;
            row.AutoSize = true;
            row.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            row.Margin = new Padding(0, 16, 0, 0);
            Button remove = new Button();
            remove.Text = "Remove";
            remove.AutoSize = true;
            remove.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            remove.MinimumSize = new Size(SetupLayout.BtnMinW, SetupLayout.BtnH);
            remove.Padding = new Padding(16, 6, 16, 6);
            remove.Margin = new Padding(6, 0, 0, 0);
            remove.FlatStyle = FlatStyle.Flat;
            remove.Font = Palette.Ui(9.5, FontStyle.Bold);
            remove.BackColor = ColorTranslator.FromHtml("#B42323");
            remove.ForeColor = Color.White;
            remove.Click += (s, e) =>
            {
                string dir = InstallEngine.InstalledDirFromRegistry();
                if (!string.IsNullOrEmpty(dir)) UninstallEngine.RemoveInstall(dir);
                if (data.Checked) UninstallEngine.RemoveAppData();
                MessageBox.Show(this, "Handoff was removed" +
                    (data.Checked ? ", including models and app data." : ". Models and app data were kept."),
                    "Handoff", MessageBoxButtons.OK, MessageBoxIcon.Information);
                DialogResult = DialogResult.OK;
                Close();
            };
            row.Controls.Add(remove);
            Button cancel = new Button();
            cancel.Text = "Cancel";
            cancel.AutoSize = true;
            cancel.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            cancel.MinimumSize = new Size(96, SetupLayout.BtnH);
            cancel.Padding = new Padding(16, 6, 16, 6);
            cancel.Margin = new Padding(6, 0, 0, 0);
            cancel.FlatStyle = FlatStyle.Flat;
            cancel.Font = Palette.Ui(9.5, FontStyle.Bold);
            cancel.BackColor = Palette.Card2;
            cancel.FlatAppearance.BorderColor = Palette.Line;
            cancel.ForeColor = Color.White;
            cancel.Click += (s, e) => Close();
            row.Controls.Add(cancel);
            root.Controls.Add(row);
            int h = 220;
            try { h = root.GetPreferredSize(new Size(432, 0)).Height + 48; }
            catch { }
            ClientSize = new Size(480, Math.Max(200, h));
        }
    }
}
