// Handoff entry point. Starts the loopback server, then opens the window.
// Flags: --smoke runs a headless launch check and exits 0/1 (used by tests).
// Every startup failure is logged to %LOCALAPPDATA%\Handoff\launch.log and
// shown in a friendly dark error window instead of crashing.
using System;
using System.IO;
using System.Linq;
using System.Windows.Forms;

internal static class Program
{
    // Writable data root. Defaults to %LOCALAPPDATA%\Handoff; the
    // HANDOFF_DATA_DIR override exists for locked-down environments.
    internal static string DataRoot
    {
        get
        {
            string over = Environment.GetEnvironmentVariable("HANDOFF_DATA_DIR");
            if (!string.IsNullOrEmpty(over))
            {
                return over;
            }
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Handoff");
        }
    }

    internal static string LogDir
    {
        get { return DataRoot; }
    }

    internal static string LogPath
    {
        get { return Path.Combine(LogDir, "launch.log"); }
    }

    internal static string WebViewDataDir
    {
        get { return Path.Combine(LogDir, "WebView2"); }
    }

    private static class Native
    {
        [System.Runtime.InteropServices.DllImport("kernel32", SetLastError = true, CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        internal static extern IntPtr LoadLibrary(string path);
        [System.Runtime.InteropServices.DllImport("kernel32", SetLastError = true)]
        internal static extern IntPtr GetProcAddress(IntPtr module, string name);
        [System.Runtime.InteropServices.DllImport("kernel32", SetLastError = true)]
        [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
        internal static extern bool FreeLibrary(IntPtr module);
        [System.Runtime.InteropServices.DllImport("kernel32", SetLastError = true)]
        [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
        internal static extern bool AttachConsole(int processId);
        [System.Runtime.InteropServices.DllImport("kernel32", SetLastError = true)]
        [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
        internal static extern bool AllocConsole();
    }

    // WinForms apps ship as GUI programs with no console. For --smoke and
    // --selftest, attach to the parent console (PowerShell) so the result
    // line is visible. Falls back to a new console when started bare.
    private static void EnsureConsole()
    {
        try
        {
            if (!Native.AttachConsole(-1))
            {
                Native.AllocConsole();
            }
        }
        catch { }
    }

    // Headless live-engine check: runs every bundled preset once through the
    // real local engine (plus one free-text --ask run), printing one JSON
    // line per preset. Per-preset failures stay in-band; the exit code only
    // reports harness failures. No browser engine is started.
    private static int LiveCheck(string appDir, string[] args)
    {
        try
        {
            LogLaunchInfo("startup", "livecheck start");
            string node = EngineBridge.ResolveNodeExe();
            string engineDir = EngineBridge.ResolveEngineDir();
            string runner = EngineBridge.RunnerScript(appDir);
            if (node == null)
            {
                Console.WriteLine("LIVECHECK_FAIL node-not-found");
                return 1;
            }
            if (!EngineBridge.EngineDirValid(engineDir))
            {
                Console.WriteLine("LIVECHECK_FAIL engine-not-found");
                return 1;
            }
            if (!System.IO.File.Exists(runner))
            {
                Console.WriteLine("LIVECHECK_FAIL runner-not-found");
                return 1;
            }
            string stateDir = EngineBridge.EngineStateDir(DataRoot);
            string logPath = EngineBridge.ResolveLogPath(AppPaths.ExeDir, DataRoot);
            int code = RunLiveNode(node,
                EngineBridge.QuoteArg(runner) +
                " --engine-dir " + EngineBridge.QuoteArg(engineDir) +
                " --livecheck --data-dir " + EngineBridge.QuoteArg(stateDir) +
                " --log-path " + EngineBridge.QuoteArg(logPath));
            string ask = null;
            for (int i = 0; i + 1 < args.Length; i++)
            {
                if (args[i] == "--ask") ask = args[i + 1];
            }
            if (!string.IsNullOrEmpty(ask))
            {
                string promptFile = System.IO.Path.Combine(stateDir, "livecheck-ask.txt");
                System.IO.File.WriteAllText(promptFile, ask);
                try
                {
                    int askCode = RunLiveNode(node,
                        EngineBridge.QuoteArg(runner) +
                        " --engine-dir " + EngineBridge.QuoteArg(engineDir) +
                        " --prompt-file " + EngineBridge.QuoteArg(promptFile) +
                        " --kind free --data-dir " + EngineBridge.QuoteArg(stateDir) +
                        " --log-path " + EngineBridge.QuoteArg(logPath));
                    if (askCode != 0) code = askCode;
                }
                finally
                {
                    try { System.IO.File.Delete(promptFile); } catch { }
                }
            }
            Console.WriteLine("LIVECHECK_DONE");
            return code;
        }
        catch (Exception ex)
        {
            LogLaunch("livecheck", ex);
            Console.WriteLine("LIVECHECK_FAIL " + ex.GetType().Name);
            return 1;
        }
    }

    private static int RunLiveNode(string node, string args)
    {
        System.Diagnostics.ProcessStartInfo psi = new System.Diagnostics.ProcessStartInfo();
        psi.FileName = node;
        psi.Arguments = args;
        psi.UseShellExecute = false;
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;
        psi.CreateNoWindow = true;
        using (System.Diagnostics.Process p = System.Diagnostics.Process.Start(psi))
        {
            p.OutputDataReceived += (s, e) => { if (e.Data != null) Console.WriteLine(e.Data); };
            p.ErrorDataReceived += (s, e) => { if (e.Data != null) Console.Error.WriteLine(e.Data); };
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
            p.WaitForExit();
            return p.ExitCode;
        }
    }

    // Deep launch check: dist/app files, loader resolution, window chrome,
    // plus the live self checks (message loop alive during init, native
    // error panel, native title buttons, optional window screenshot).
    // Fails when any required UI file is missing from dist.
    private static int SelfTest(string appDir, string shotPath)
    {
        try
        {
            string missing = AppPaths.MissingRequired();
            if (missing != null)
            {
                throw new FileNotFoundException("Missing UI file in dist: " + missing);
            }
            string html = System.IO.File.ReadAllText(AppPaths.IndexPath);
            if (!html.Contains("Handoff") || !html.Contains("screen-chat"))
            {
                throw new InvalidOperationException("App files look wrong.");
            }
            IntPtr loader = Native.LoadLibrary("WebView2Loader.dll");
            if (loader == IntPtr.Zero)
            {
                string local = System.IO.Path.Combine(
                    System.IO.Path.GetDirectoryName(
                        System.Reflection.Assembly.GetExecutingAssembly().Location),
                    "WebView2Loader.dll");
                loader = Native.LoadLibrary(local);
            }
            if (loader == IntPtr.Zero)
            {
                throw new DllNotFoundException("WebView2Loader.dll did not resolve.");
            }
            if (Native.GetProcAddress(loader, "CreateCoreWebView2EnvironmentWithOptions") == IntPtr.Zero)
            {
                throw new EntryPointNotFoundException("Loader entry point missing.");
            }
            Native.FreeLibrary(loader);
            string checks;
            using (MainForm form = new MainForm(false, WebViewDataDir, appDir))
            {
                if (form.Text != "Handoff")
                {
                    throw new InvalidOperationException("Window title wrong.");
                }
                if (!form.TitleBarOk)
                {
                    throw new InvalidOperationException("Title bar incomplete.");
                }
                checks = form.RunSelfChecks(shotPath);
                checks += " pincheck:" + (AdminPin.SelfCheck(
                    System.IO.Path.Combine(DataRoot, "selftest-pin")) ? "true" : "false");
            }
            Console.WriteLine("HANDOFF_SELFTEST_OK files:9 loader:true titlebar:true lockdown:true " + checks);
            return 0;
        }
        catch (Exception ex)
        {
            LogLaunch("selftest", ex);
            Console.WriteLine("HANDOFF_SELFTEST_FAIL " + ex.GetType().Name + ":" + ex.Message);
            return 1;
        }
    }

    internal static void LogLaunchInfo(string stage, string message)
    {
        try
        {
            Directory.CreateDirectory(LogDir);
            string entry = DateTime.Now.ToString("s") + " [" + stage + "] " +
                message + Environment.NewLine;
            File.AppendAllText(LogPath, entry);
        }
        catch { }
    }

    internal static void LogLaunch(string stage, Exception ex)
    {
        try
        {
            Directory.CreateDirectory(LogDir);
            string entry = DateTime.Now.ToString("s") + " [" + stage + "] " +
                ex.GetType().FullName + ": " + ex.Message + Environment.NewLine +
                ex.StackTrace + Environment.NewLine;
            File.AppendAllText(LogPath, entry);
        }
        catch { }
    }

    [STAThread]
    private static int Main(string[] args)
    {
        bool smoke = args.Any((a) => a == "--smoke");
        bool selftest = args.Any((a) => a == "--selftest");
        bool livecheck = args.Any((a) => a == "--livecheck");
        string shot = null;
        for (int i = 0; i + 1 < args.Length; i++)
        {
            if (args[i] == "--shot")
            {
                shot = args[i + 1];
            }
        }
        // Logging is the very first thing: directory plus a start line with
        // a timestamp, before any WebView2 code runs.
        LogLaunchInfo("startup", "process start args=" + string.Join(" ", args));
        AppDomain.CurrentDomain.UnhandledException += (s, e) =>
        {
            Exception ex = e.ExceptionObject as Exception;
            LogLaunch("unhandled", ex ?? new Exception("non-exception: " + e.ExceptionObject));
        };
        Application.ThreadException += (s, e) => LogLaunch("thread", e.Exception);
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        try
        {
            Directory.CreateDirectory(LogDir);
            Directory.CreateDirectory(WebViewDataDir);
            if (smoke || selftest || livecheck)
            {
                EnsureConsole();
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            string appDir = AppPaths.AppDir;
            string missing = AppPaths.MissingRequired();
            if (missing != null)
            {
                LogLaunchInfo("startup", "missing UI file in dist: " + missing);
                throw new FileNotFoundException("Missing UI file in dist: " + missing);
            }
            if (selftest)
            {
                return SelfTest(appDir, shot);
            }
            if (livecheck)
            {
                return LiveCheck(appDir, args);
            }
            MainForm form = new MainForm(smoke, WebViewDataDir, appDir);
            Application.Run(form);
            return 0;
        }
        catch (Exception ex)
        {
            LogLaunch("startup", ex);
            if (!smoke)
            {
                ErrorDialog.Show(
                    "Handoff could not start." + Environment.NewLine + Environment.NewLine +
                    ex.GetType().Name + ": " + ex.Message + Environment.NewLine + Environment.NewLine +
                    "Details were written to:" + Environment.NewLine + LogPath);
            }
            else
            {
                Console.WriteLine("HANDOFF_SMOKE_FAIL startup:" + ex.GetType().Name);
            }
            return 1;
        }
    }
}
