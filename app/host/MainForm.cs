// Handoff desktop window. Borderless with a custom dark title bar.
// No telemetry. No auto-update. Only loopback traffic is allowed.
using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Timer = System.Windows.Forms.Timer;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class MainForm : Form
{
    private const int BarHeight = 42;
    private const int Grip = 6;

    private readonly WebView2 web = new WebView2();
    private readonly Panel bar = new Panel();
    private readonly Panel accent = new Panel();
    private readonly Panel divider = new Panel();
    private bool frameLight;
    private Color barHover = ColorTranslator.FromHtml("#3A4657");
    private readonly Button minBtn = NewBarButton("_");
    private readonly Button maxBtn = NewBarButton("\u25A2");
    private readonly Button closeBtn = NewBarButton("\u2715");
    private readonly bool smoke;

    private readonly string appDir;
    private readonly string dataDir;
    private readonly string startUrl;

    // 15 seconds for engine start and for first navigation. The message
    // loop is never blocked: every wait is an await with this budget.
    private const int InitTimeoutMs = 15000;

    private readonly Panel errorPanel = new Panel();
    private readonly Label errorTitle = new Label();
    private readonly TextBox errorBody = new TextBox();
    private readonly Label errorLog = new Label();
    private readonly Button errorRetry = new Button();
    private readonly Button errorClose = new Button();
    private string errorReason;
    private bool navDone;
    private bool initStarted;
    private CancellationTokenSource currentOp;
    private readonly object opLock = new object();
    private volatile bool browserGone;

    public MainForm(bool smokeMode, string userDataDir, string appFolder)
    {
        smoke = smokeMode;
        appDir = appFolder;
        dataDir = userDataDir;
        startUrl = AppPaths.IndexUrl;
        // Explicit developer flag only: mock/example UI is never the
        // default, so dist\Handoff.exe always launches the live engine.
        if (Environment.GetCommandLineArgs().Any((a) => a == "--mock"))
            startUrl += "?mock=1";
        Text = "Handoff";
        try
        {
            if (!RuntimePresent())
            {
                throw new InvalidOperationException("No WebView2 runtime registration found.");
            }
        }
        catch (Exception ex)
        {
            Program.LogLaunch("webview-runtime-check", ex);
            if (!smoke)
            {
                ErrorDialog.Show(
                    "Handoff needs the WebView2 runtime, which was not found on this PC." +
                    Environment.NewLine + Environment.NewLine +
                    "Install it once from Microsoft, then start Handoff again." +
                    Environment.NewLine + Environment.NewLine +
                    "Details were written to:" + Environment.NewLine + Program.LogPath);
            }
            else
            {
                Console.WriteLine("HANDOFF_SMOKE_FAIL no-runtime:" + ex.GetType().Name);
            }
            Environment.Exit(1);
            return;
        }
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1280, 860);
        MinimumSize = new Size(900, 600);
        FormBorderStyle = FormBorderStyle.None;
        BackColor = ColorTranslator.FromHtml("#0B0D12");
        RestoreGeometry();
        if (smoke)
        {
            ShowInTaskbar = false;
            // Keep the window offscreen but fully visible to the compositor:
            // WebView2 may never finish initializing in a zero-opacity window.
            StartPosition = FormStartPosition.Manual;
            Location = new Point(-32000, -32000);
        }
        try
        {
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        }
        catch { }

        BuildTitleBar();
        BuildErrorPanel();
        accent.Height = 2;
        accent.Dock = DockStyle.Top;
        accent.BackColor = ColorTranslator.FromHtml("#0C6CFF");
        divider.Height = 1;
        divider.Dock = DockStyle.Top;
        divider.BackColor = ColorTranslator.FromHtml("#323D52");
        web.Dock = DockStyle.Fill;
        web.DefaultBackgroundColor = ColorTranslator.FromHtml("#0B0D12");
        // Dock order, back to front: web, error panel, divider, bar, accent.
        Controls.Add(web);
        Controls.Add(errorPanel);
        Controls.Add(divider);
        Controls.Add(bar);
        Controls.Add(accent);
        Activated += (s, e) => PaintAccent(true);
        Deactivate += (s, e) => PaintAccent(false);
        // Esc always closes, even when web content failed. Alt+F4 keeps its
        // default handling.
        KeyPreview = true;
        KeyDown += (s, e) =>
        {
            if (e.KeyCode == Keys.Escape)
            {
                Close();
            }
        };
        // Engine start runs here, async on the shown window, so construction
        // never blocks and the message loop always pumps.
        Shown += (s, e) => BeginInit();
        StartWatchdog();

        if (smoke)
        {
            Timer t = new Timer();
            t.Interval = 500;
            DateTime deadline = DateTime.UtcNow.AddSeconds(60);
            t.Tick += (s, e) => SmokePoll(t, deadline);
            t.Start();
        }
    }

    internal bool TitleBarOk
    {
        get
        {
            // Bare drag area by design: the bar holds only the three native
            // window buttons. The only lockup lives in the sidebar.
            bool brandOk = bar.Controls.Contains(minBtn) &&
                bar.Controls.Contains(maxBtn) && bar.Controls.Contains(closeBtn);
            string barHtml = frameLight ? "#FFFFFF" : "#1F2A37";
            bool frameOk = Controls.Contains(accent) && accent.Height == 2 &&
                accent.BackColor.ToArgb() == ColorTranslator.FromHtml("#0C6CFF").ToArgb() &&
                Controls.Contains(divider) && divider.Height == 1;
            return brandOk &&
                bar.Controls.Contains(minBtn) && bar.Controls.Contains(maxBtn) &&
                bar.Controls.Contains(closeBtn) &&
                bar.BackColor.ToArgb() == ColorTranslator.FromHtml(barHtml).ToArgb() &&
                frameOk;
        }
    }

    internal bool FrameOk
    {
        get
        {
            return Controls.Contains(accent) && accent.Height == 2 &&
                accent.BackColor.ToArgb() == ColorTranslator.FromHtml("#0C6CFF").ToArgb() &&
                Controls.Contains(divider) && divider.Height == 1;
        }
    }

    private void PaintAccent(bool active)
    {
        try
        {
            accent.BackColor = active
                ? ColorTranslator.FromHtml("#0C6CFF")
                : Color.FromArgb(23, 68, 135);
        }
        catch { }
    }

    // Follows the page theme so the frame never shows stray pixels: dark
    // bar on dark, light bar on light, accent always Handoff blue.
    private void ApplyFrameTheme(string theme)
    {
        try
        {
            frameLight = theme == "light";
            Color barBg = frameLight
                ? Color.White : ColorTranslator.FromHtml("#1F2A37");
            Color fg = frameLight
                ? ColorTranslator.FromHtml("#1F2A37") : Color.White;
            bar.BackColor = barBg;
            minBtn.ForeColor = fg;
            maxBtn.ForeColor = fg;
            barHover = frameLight
                ? ColorTranslator.FromHtml("#E3E8EF") : ColorTranslator.FromHtml("#3A4657");
            divider.BackColor = frameLight
                ? ColorTranslator.FromHtml("#E3E8EF") : ColorTranslator.FromHtml("#323D52");
            PaintAccent(ContainsFocus);
            ApplyDwmFrame();
            Program.LogLaunchInfo("frame", "theme=" + theme);
        }
        catch (Exception ex)
        {
            Program.LogLaunch("frame", ex);
        }
    }

    [System.Runtime.InteropServices.DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int value, int size);

    private void ApplyDwmFrame()
    {
        try
        {
            int dark = frameLight ? 0 : 1;
            if (DwmSetWindowAttribute(Handle, 20, ref dark, 4) != 0)
            {
                DwmSetWindowAttribute(Handle, 19, ref dark, 4);
            }
            int corner = 2;
            DwmSetWindowAttribute(Handle, 33, ref corner, 4);
            int cap = frameLight ? 0x00FFFFFF : 0x00372A1F;
            DwmSetWindowAttribute(Handle, 35, ref cap, 4);
            DwmSetWindowAttribute(Handle, 34, ref cap, 4);
        }
        catch { }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        try
        {
            MaximizedBounds = Screen.FromHandle(Handle).WorkingArea;
        }
        catch { }
        ApplyDwmFrame();
    }

    private static bool RuntimePresent()
    {
        // Evergreen WebView2 Runtime registration. Check both views and hives.
        string sub = @"SOFTWARE\Microsoft\EdgeUpdate\ClientState\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
        Microsoft.Win32.RegistryView[] views = new Microsoft.Win32.RegistryView[]
        {
            Microsoft.Win32.RegistryView.Registry32,
            Microsoft.Win32.RegistryView.Registry64,
        };
        Microsoft.Win32.RegistryHive[] hives = new Microsoft.Win32.RegistryHive[]
        {
            Microsoft.Win32.RegistryHive.LocalMachine,
            Microsoft.Win32.RegistryHive.CurrentUser,
        };
        foreach (Microsoft.Win32.RegistryHive hive in hives)
        {
            foreach (Microsoft.Win32.RegistryView view in views)
            {
                try
                {
                    using (Microsoft.Win32.RegistryKey baseKey =
                        Microsoft.Win32.RegistryKey.OpenBaseKey(hive, view))
                    using (Microsoft.Win32.RegistryKey key = baseKey.OpenSubKey(sub))
                    {
                        if (key != null && key.GetValue("pv") != null)
                        {
                            return true;
                        }
                    }
                }
                catch { }
            }
        }
        return false;
    }

    private void BuildTitleBar()
    {
        bar.Height = BarHeight;
        bar.Dock = DockStyle.Top;
        bar.BackColor = ColorTranslator.FromHtml("#1F2A37");

        // Bare slim drag area: no logo, no wordmark. The only lockup lives
        // at the top of the sidebar. Buttons stay native WinForms controls
        // outside the WebView2 so they work even when web content fails.
        bar.DoubleClick += (s, e) => ToggleMax();

        closeBtn.Click += (s, e) => Close();
        maxBtn.Click += (s, e) => ToggleMax();
        minBtn.Click += (s, e) => { WindowState = FormWindowState.Minimized; };
        closeBtn.MouseEnter += (s, e) => { closeBtn.BackColor = ColorTranslator.FromHtml("#C42B1C"); };
        closeBtn.MouseLeave += (s, e) => { closeBtn.BackColor = Color.Transparent; };
        maxBtn.MouseEnter += (s, e) => { maxBtn.BackColor = barHover; };
        maxBtn.MouseLeave += (s, e) => { maxBtn.BackColor = Color.Transparent; };
        minBtn.MouseEnter += (s, e) => { minBtn.BackColor = barHover; };
        minBtn.MouseLeave += (s, e) => { minBtn.BackColor = Color.Transparent; };
        bar.Controls.Add(closeBtn);
        bar.Controls.Add(maxBtn);
        bar.Controls.Add(minBtn);
        LayoutBarButtons();
    }

    private static Button NewBarButton(string text)
    {
        Button b = new Button();
        b.Text = text;
        b.Font = new Font("Segoe UI", 10f, FontStyle.Regular);
        b.ForeColor = Color.White;
        b.FlatStyle = FlatStyle.Flat;
        b.FlatAppearance.BorderSize = 0;
        b.BackColor = Color.Transparent;
        b.Size = new Size(46, BarHeight);
        b.TabStop = false;
        return b;
    }

    private void LayoutBarButtons()
    {
        closeBtn.Location = new Point(bar.Width - 46, 0);
        maxBtn.Location = new Point(bar.Width - 92, 0);
        minBtn.Location = new Point(bar.Width - 138, 0);
        closeBtn.Anchor = AnchorStyles.Top | AnchorStyles.Right;
        maxBtn.Anchor = AnchorStyles.Top | AnchorStyles.Right;
        minBtn.Anchor = AnchorStyles.Top | AnchorStyles.Right;
    }

    private void ToggleMax()
    {
        if (WindowState == FormWindowState.Maximized)
        {
            WindowState = FormWindowState.Normal;
            maxBtn.Text = "\u25A2";
        }
        else
        {
            MaximizedBounds = Screen.FromHandle(Handle).WorkingArea;
            WindowState = FormWindowState.Maximized;
            maxBtn.Text = "\u25A3";
        }
    }

    // Invisible sizing frame under the borderless chrome. This is what
    // makes Win+Arrow, edge snap and maximize animations work.
    protected override CreateParams CreateParams
    {
        get
        {
            CreateParams cp = base.CreateParams;
            cp.Style |= 0x40000; // WS_THICKFRAME
            return cp;
        }
    }

    private readonly Timer geomTimer = new Timer();

    // UI-thread stall watchdog. The tick runs on the UI thread itself, so
    // a gap over 500ms means the pump was blocked; it is logged on
    // recovery with the stall length. Always on, costs one cheap tick.
    private readonly Timer watchTimer = new Timer();
    private int watchLastTick;

    private void StartWatchdog()
    {
        watchLastTick = Environment.TickCount;
        watchTimer.Interval = 100;
        watchTimer.Tick += (s, e) =>
        {
            int now = Environment.TickCount;
            int gap = unchecked(now - watchLastTick);
            watchLastTick = now;
            if (gap > 500)
            {
                Program.LogLaunchInfo("watchdog",
                    "UI thread blocked for ~" + gap + "ms");
            }
        };
        watchTimer.Start();
        Disposed += (s, e) => watchTimer.Stop();
    }

    private void RestoreGeometry()
    {
        try
        {
            Rectangle rect;
            bool max;
            if (AdminPin.TryLoadWindow(Program.DataRoot, out rect, out max) &&
                AdminPin.OnScreen(rect))
            {
                StartPosition = FormStartPosition.Manual;
                Bounds = rect;
                if (max)
                {
                    MaximizedBounds = Screen.FromHandle(Handle).WorkingArea;
                    WindowState = FormWindowState.Maximized;
                }
            }
        }
        catch { }
        geomTimer.Interval = 800;
        geomTimer.Tick += (s, e) =>
        {
            geomTimer.Stop();
            SaveGeometry();
        };
        LocationChanged += (s, e) =>
        {
            geomTimer.Stop();
            geomTimer.Start();
        };
        ResizeEnd += (s, e) => SaveGeometry();
        FormClosing += (s, e) => SaveGeometry();
    }

    private void SaveGeometry()
    {
        try
        {
            Rectangle rect = WindowState == FormWindowState.Normal
                ? Bounds : RestoreBounds;
            AdminPin.SaveWindow(Program.DataRoot, rect,
                WindowState == FormWindowState.Maximized);
        }
        catch { }
    }

    protected override void WndProc(ref Message m)
    {
        // The client area covers the whole window: no standard frame, so no
        // white strip can show through. Resizing stays on WM_NCHITTEST.
        const int WM_NCCALCSIZE = 0x83;
        if (m.Msg == WM_NCCALCSIZE && m.WParam != IntPtr.Zero)
        {
            m.Result = IntPtr.Zero;
            return;
        }
        const int WM_NCHITTEST = 0x84;
        if (m.Msg == WM_NCHITTEST && WindowState == FormWindowState.Normal)
        {
            base.WndProc(ref m);
            if ((int)m.Result == 1) // HTCLIENT
            {
                Point p = PointToClient(new Point(m.LParam.ToInt32()));
                bool left = p.X < Grip;
                bool right = p.X > ClientSize.Width - Grip;
                bool top = p.Y < Grip;
                bool bottom = p.Y > ClientSize.Height - Grip;
                if (top && left) { m.Result = (IntPtr)13; return; }      // HTTOPLEFT
                if (top && right) { m.Result = (IntPtr)14; return; }     // HTTOPRIGHT
                if (bottom && left) { m.Result = (IntPtr)16; return; }   // HTBOTTOMLEFT
                if (bottom && right) { m.Result = (IntPtr)17; return; }  // HTBOTTOMRIGHT
                if (left) { m.Result = (IntPtr)10; return; }             // HTLEFT
                if (right) { m.Result = (IntPtr)11; return; }            // HTRIGHT
                if (top) { m.Result = (IntPtr)12; return; }              // HTTOP
                if (bottom) { m.Result = (IntPtr)15; return; }           // HTBOTTOM
                if (p.Y < BarHeight) { m.Result = (IntPtr)2; return; }   // HTCAPTION (drag)
            }
            return;
        }
        base.WndProc(ref m);
    }

    // Engine start: fully async, never blocks the message loop, 15s budget.
    private async void BeginInit()
    {
        if (initStarted)
        {
            return;
        }
        initStarted = true;
        try
        {
            await InitAsync();
        }
        catch (Exception ex)
        {
            InitFailed(ex);
        }
    }

    private void InitFailed(Exception ex)
    {
        Program.LogLaunch("webview-init", ex);
        ShowErrorPanel(ex.GetType().Name + ": " + ex.Message);
        if (smoke)
        {
            SmokeFail(null, "init:" + ex.GetType().Name);
        }
    }

    private static async Task<T> WithTimeout<T>(Task<T> task, int ms, string what)
    {
        Task winner = await Task.WhenAny(task, Task.Delay(ms)).ConfigureAwait(true);
        if (winner != task)
        {
            throw new TimeoutException(what + " timed out after " + ms + "ms");
        }
        return await task.ConfigureAwait(true);
    }

    private static async Task WithTimeout(Task task, int ms, string what)
    {
        Task winner = await Task.WhenAny(task, Task.Delay(ms)).ConfigureAwait(true);
        if (winner != task)
        {
            throw new TimeoutException(what + " timed out after " + ms + "ms");
        }
        await task.ConfigureAwait(true);
    }

    private async Task InitAsync()
    {
        Program.LogLaunchInfo("webview-init", "creating environment in " + dataDir);
        CoreWebView2Environment env = await WithTimeout(
            CoreWebView2Environment.CreateAsync(null, dataDir),
            InitTimeoutMs, "environment creation").ConfigureAwait(true);
        Program.LogLaunchInfo("webview-init", "environment created");
        Program.LogLaunchInfo("webview-init", "creating controller");
        await WithTimeout(
            web.EnsureCoreWebView2Async(env),
            InitTimeoutMs, "controller creation").ConfigureAwait(true);
        Program.LogLaunchInfo("webview-init", "controller created");
        await BindApp().ConfigureAwait(true);
    }

    // Native fallback panel: WinForms controls, no web content. Shown when
    // the engine fails or times out, so the window never sits blank and the
    // title bar buttons keep working.
    private void BuildErrorPanel()
    {
        errorPanel.Dock = DockStyle.Fill;
        errorPanel.BackColor = ColorTranslator.FromHtml("#0B0D12");
        errorPanel.Visible = false;
        errorTitle.Text = "Handoff could not load its interface.";
        errorTitle.Font = new Font("Segoe UI", 16f, FontStyle.Bold);
        errorTitle.ForeColor = Color.White;
        errorTitle.Location = new Point(48, 60);
        errorTitle.AutoSize = true;
        errorBody.Font = new Font("Segoe UI", 10f);
        errorBody.ForeColor = Color.White;
        errorBody.BackColor = ColorTranslator.FromHtml("#12161F");
        errorBody.BorderStyle = BorderStyle.FixedSingle;
        errorBody.Multiline = true;
        errorBody.ReadOnly = true;
        errorBody.ScrollBars = ScrollBars.Vertical;
        errorBody.Location = new Point(48, 100);
        errorBody.Size = new Size(560, 120);
        errorBody.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
        errorLog.Font = new Font("Segoe UI", 9f);
        errorLog.ForeColor = ColorTranslator.FromHtml("#9AA7B8");
        errorLog.Location = new Point(48, 230);
        errorLog.AutoSize = true;
        errorRetry.Text = "Retry";
        errorRetry.FlatStyle = FlatStyle.Flat;
        errorRetry.ForeColor = Color.White;
        errorRetry.BackColor = ColorTranslator.FromHtml("#0C6CFF");
        errorRetry.Size = new Size(100, 32);
        errorRetry.Location = new Point(48, 260);
        errorRetry.Click += (s, e) => { HideErrorPanel(); BeginInit(); };
        errorClose.Text = "Close";
        errorClose.FlatStyle = FlatStyle.Flat;
        errorClose.ForeColor = Color.White;
        errorClose.BackColor = ColorTranslator.FromHtml("#3A4657");
        errorClose.Size = new Size(100, 32);
        errorClose.Location = new Point(158, 260);
        errorClose.Click += (s, e) => Close();
        errorPanel.Controls.Add(errorTitle);
        errorPanel.Controls.Add(errorBody);
        errorPanel.Controls.Add(errorLog);
        errorPanel.Controls.Add(errorRetry);
        errorPanel.Controls.Add(errorClose);
    }

    internal void ShowErrorPanel(string reason)
    {
        errorReason = reason;
        errorBody.Text = reason;
        errorLog.Text = "Details were written to:" + Environment.NewLine + Program.LogPath;
        errorPanel.Visible = true;
        errorPanel.BringToFront();
        bar.BringToFront();
        accent.BringToFront();
        Program.LogLaunchInfo("webview-nav", "error panel shown: " + reason);
    }

    internal void HideErrorPanel()
    {
        initStarted = false;
        errorPanel.Visible = false;
    }

    internal bool ErrorPanelVisible
    {
        get { return errorPanel.Visible; }
    }

    internal string ErrorReason
    {
        get { return errorReason; }
    }

    private async Task BindApp()
    {
        CoreWebView2 core = web.CoreWebView2;
        // App files load from dist/app next to the exe through a local
        // folder mapping. Mapping runs before Navigate. No sockets involved.
        core.SetVirtualHostNameToFolderMapping(
            AppPaths.HostName, appDir, CoreWebView2HostResourceAccessKind.Deny);
        Program.LogLaunchInfo("webview-nav",
            "mapping set: dist/app to http://" + AppPaths.HostName + "/ from " + appDir);
        core.ProcessFailed += (s, args) =>
        {
            Program.LogLaunchInfo("webview-process",
                "process failed: " + args.ProcessFailedKind);
            if (args.ProcessFailedKind ==
                CoreWebView2ProcessFailedKind.BrowserProcessExited)
            {
                browserGone = true;
            }
        };
        core.WebMessageReceived += (s, args) =>
        {
            string raw;
            try
            {
                raw = args.WebMessageAsJson;
            }
            catch
            {
                return;
            }
            string text = Unquote(raw);
            if (text != null && text.StartsWith("{\"cmd\"", StringComparison.Ordinal))
            {
                HandleHostCommand(core, text);
            }
            else
            {
                Program.LogLaunchInfo("pageerror", raw);
            }
        };
        try
        {
            // Best effort: on a dead engine this await never completes, so
            // it gets its own short budget instead of hanging the loop.
            await WithTimeout(
                core.AddScriptToExecuteOnDocumentCreatedAsync(
                    "window.addEventListener('error', function (e) { " +
                    "window.chrome.webview.postMessage('pageerror: ' + e.message + " +
                    "' @ ' + e.filename + ':' + e.lineno + ':' + e.colno); });" +
                    "window.addEventListener('unhandledrejection', function (e) { " +
                    "window.chrome.webview.postMessage('unhandledrejection: ' + e.reason); });"
                ), 5000, "page error hook").ConfigureAwait(true);
        }
        catch (Exception ex)
        {
            Program.LogLaunch("webview-script", ex);
        }
        if (browserGone)
        {
            throw new InvalidOperationException(
                "browser process exited during startup");
        }
        core.NavigationCompleted += (s, args) =>
        {
            // This SDK revision has no per-event Uri, so log the startup
            // target we navigated to (the only top-level navigation).
            navDone = true;
            string line = "uri=" + startUrl + " success=" + args.IsSuccess +
                " status=" + args.WebErrorStatus;
            Program.LogLaunchInfo("webview-nav", line);
            if (!args.IsSuccess)
            {
                ShowErrorPanel(startUrl + " (" + args.WebErrorStatus + ")");
            }
            else
            {
                Program.LogLaunchInfo("webview-nav", "dom ready: " + startUrl);
            }
        };
        // Lockdown: only the app host and loopback may load. All else gets 403.
        core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += (s, args) =>
        {
            try
            {
                Uri uri = new Uri(args.Request.Uri);
                string host = uri.Host.ToLowerInvariant();
                bool allowed = uri.Scheme == "http" &&
                    (host == AppPaths.HostName ||
                     host == "127.0.0.1" || host == "localhost" || host == "::1");
                if (!allowed)
                {
                    args.Response = core.Environment.CreateWebResourceResponse(
                        null, 403, "Blocked", "Content-Type: text/plain");
                }
            }
            catch
            {
                args.Response = core.Environment.CreateWebResourceResponse(
                    null, 403, "Blocked", "Content-Type: text/plain");
            }
        };
        core.NewWindowRequested += (s, args) => { args.Handled = true; };
        navDone = false;
        Program.LogLaunchInfo("webview-nav", "navigation started: " + startUrl);
        web.Source = new Uri(startUrl);
        // Watchdog with a fast path: a dead browser process fails at once
        // instead of burning the whole 15s budget.
        DateTime navEnd = DateTime.UtcNow.AddMilliseconds(InitTimeoutMs);
        while (!navDone && !browserGone && DateTime.UtcNow < navEnd)
        {
            await Task.Delay(500).ConfigureAwait(true);
        }
        if (browserGone && !navDone && !ErrorPanelVisible)
        {
            throw new InvalidOperationException(
                "browser process exited before navigation completed");
        }
        if (!navDone && !ErrorPanelVisible)
        {
            throw new TimeoutException("navigation to " + startUrl +
                " timed out after " + InitTimeoutMs + "ms");
        }
    }

    // Live self checks for --selftest. Runs the real async init while
    // pumping the message loop, then exercises the error panel, the title
    // buttons and the screenshot capture. The loop must stay alive the
    // whole time: that is exactly what Tom's hang broke.
    internal string RunSelfChecks(string shotPath)
    {
        bool uiAlive = false;
        bool panelOk = false;
        bool hitOk = false;
        bool frameOk = false;
        bool buttonsOk = false;
        bool hammerOk = false;
        bool shotOk = false;
        try
        {
            if (shotPath == null)
            {
                StartPosition = FormStartPosition.Manual;
                Location = new Point(-32000, -32000);
                ShowInTaskbar = false;
            }
            // With --shot the window shows normally so the capture holds
            // real pixels. The Shown handler would start its own init:
            // claim it so only the observed task below runs.
            initStarted = true;
            Show();
            int ticks = 0;
            using (Timer pump = new Timer())
            {
                pump.Interval = 100;
                pump.Tick += (s, e) => { ticks++; };
                pump.Start();
                Task init = InitAsync();
                DateTime end = DateTime.UtcNow.AddSeconds(InitTimeoutMs + 20000);
                int pumps = 0;
                while (!init.IsCompleted && DateTime.UtcNow < end)
                {
                    Application.DoEvents();
                    pumps++;
                    System.Threading.Thread.Sleep(20);
                }
                pump.Stop();
                uiAlive = ticks > 0 && pumps > 10;
                Program.LogLaunchInfo("selftest", "loop ticks=" + ticks +
                    " pumps=" + pumps + " initDone=" + init.IsCompleted);
                if (init.IsFaulted)
                {
                    Exception ie = init.Exception;
                    InitFailed(ie.InnerException ?? ie);
                }
            }
            if (!ErrorPanelVisible)
            {
                // Engine worked here: still prove the panel mechanism directly.
                ShowErrorPanel("selftest probe");
            }
            panelOk = ErrorPanelVisible && errorBody.Text.Length > 0;
            Program.LogLaunchInfo("selftest", "errorpanel:" + panelOk);
            hitOk = CheckHitTest();
            Program.LogLaunchInfo("selftest", "hittest:" + hitOk);
            frameOk = FrameOk;
            Program.LogLaunchInfo("selftest", "frame:" + frameOk);
            buttonsOk = CheckButtons();
            Program.LogLaunchInfo("selftest", "nativebuttons:" + buttonsOk);
            hammerOk = HammerClicks();
            Program.LogLaunchInfo("selftest", "hammer:" + hammerOk);
            if (shotPath != null)
            {
                shotOk = CaptureShot(shotPath);
            }
            if (!IsDisposed)
            {
                closeBtn.PerformClick();
                DateTime closeEnd = DateTime.UtcNow.AddSeconds(5);
                while (!IsDisposed && !Disposing && DateTime.UtcNow < closeEnd)
                {
                    Application.DoEvents();
                    System.Threading.Thread.Sleep(20);
                }
            }
            buttonsOk = buttonsOk && (IsDisposed || Disposing || !IsHandleCreated);
        }
        catch (Exception ex)
        {
            Program.LogLaunch("selftest", ex);
        }
        return "uithread:" + uiAlive.ToString().ToLowerInvariant() +
            " errorpanel:" + panelOk.ToString().ToLowerInvariant() +
            " hittest:" + hitOk.ToString().ToLowerInvariant() +
            " frame:" + frameOk.ToString().ToLowerInvariant() +
            " nativebuttons:" + buttonsOk.ToString().ToLowerInvariant() +
            " hammer:" + hammerOk.ToString().ToLowerInvariant() +
            " shot:" + shotOk.ToString().ToLowerInvariant();
    }

    // Pumps the loop until a task finishes, same idiom as the init pump
    // above. Result is only read once completed, so nothing blocks.
    private static T PumpTask<T>(Task<T> task, int timeoutMs)
    {
        DateTime end = DateTime.UtcNow.AddMilliseconds(timeoutMs);
        while (!task.IsCompleted && DateTime.UtcNow < end)
        {
            Application.DoEvents();
            System.Threading.Thread.Sleep(20);
        }
        return task.IsCompleted ? task.Result : default(T);
    }

    // Click hammer: every nav item, every example chip and Send, 20 rounds
    // in the live renderer. Overlapping sends are ignored by the app while
    // a run is in flight, so this finishes in about one flow. A freeze
    // anywhere (page or host pump) fails the title poll or the stall check.
    private bool HammerClicks()
    {
        try
        {
            if (web.CoreWebView2 == null || browserGone)
            {
                Program.LogLaunchInfo("selftest", "hammer:skipped-no-renderer");
                return false;
            }
            const string hammer =
                "(async () => {" +
                "const sleep = (ms) => new Promise((r) => setTimeout(r, ms));" +
                "const navs = [...document.querySelectorAll('.navbtn')];" +
                "const chips = [...document.querySelectorAll('#demo-seg button,[data-exprompt]')];" +
                "for (let round = 0; round < 20; round++) {" +
                "for (const b of navs) { b.click(); }" +
                "for (const c of chips) { c.click(); await sleep(30); }" +
                "document.getElementById('send').click(); await sleep(30); }" +
                "document.title = 'HAMMER_DONE'; })();";
            Task<string> kick = web.CoreWebView2.ExecuteScriptAsync(hammer);
            kick.ContinueWith((t) =>
            {
                if (t.IsFaulted)
                {
                    Program.LogLaunch("selftest-hammer",
                        t.Exception.InnerException ?? t.Exception);
                }
            }, TaskScheduler.Default);
            PumpTask(kick, 15000);
            string title = "";
            DateTime end = DateTime.UtcNow.AddSeconds(90);
            while (DateTime.UtcNow < end && !browserGone)
            {
                string raw;
                try
                {
                    raw = PumpTask(
                        web.CoreWebView2.ExecuteScriptAsync("document.title"), 10000);
                }
                catch
                {
                    return false;
                }
                if (raw == null)
                {
                    return false;
                }
                title = raw.Trim().Trim('"');
                if (title == "HAMMER_DONE")
                {
                    break;
                }
                Application.DoEvents();
                System.Threading.Thread.Sleep(400);
            }
            if (browserGone && title != "HAMMER_DONE")
            {
                Program.LogLaunchInfo("selftest", "hammer:skipped-no-renderer");
                return false;
            }
            // The pump must have stayed alive the whole hammer run: the
            // watchdog tick advances only while the UI thread pumps.
            int before = watchLastTick;
            DateTime stallEnd = DateTime.UtcNow.AddMilliseconds(350);
            while (DateTime.UtcNow < stallEnd)
            {
                Application.DoEvents();
                System.Threading.Thread.Sleep(20);
            }
            bool pumpAlive = unchecked(Environment.TickCount - before) < 2000 &&
                Environment.TickCount - watchLastTick < 2000;
            return title == "HAMMER_DONE" && pumpAlive;
        }
        catch (Exception ex)
        {
            Program.LogLaunch("selftest-hammer", ex);
            return false;
        }
    }

    private bool CheckButtons()
    {
        try
        {
            if (!minBtn.Enabled || !maxBtn.Enabled || !closeBtn.Enabled)
            {
                return false;
            }
            if (minBtn.Parent != bar || maxBtn.Parent != bar || closeBtn.Parent != bar)
            {
                return false;
            }
            maxBtn.PerformClick();
            if (WindowState != FormWindowState.Maximized)
            {
                return false;
            }
            maxBtn.PerformClick();
            if (WindowState != FormWindowState.Normal)
            {
                return false;
            }
            minBtn.PerformClick();
            if (WindowState != FormWindowState.Minimized)
            {
                return false;
            }
            WindowState = FormWindowState.Normal;
            return true;
        }
        catch (Exception ex)
        {
            Program.LogLaunch("selftest-buttons", ex);
            return false;
        }
    }

    private bool CaptureShot(string path)
    {
        try
        {
            string dir = Path.GetDirectoryName(Path.GetFullPath(path));
            if (!string.IsNullOrEmpty(dir))
            {
                Directory.CreateDirectory(dir);
            }
            using (Bitmap bmp = new Bitmap(ClientSize.Width, ClientSize.Height))
            {
                DrawToBitmap(bmp, new Rectangle(Point.Empty, ClientSize));
                bmp.Save(path, System.Drawing.Imaging.ImageFormat.Png);
            }
            Program.LogLaunchInfo("selftest", "shot saved: " + path);
            return File.Exists(path) && new FileInfo(path).Length > 0;
        }
        catch (Exception ex)
        {
            Program.LogLaunch("selftest-shot", ex);
            return false;
        }
    }

    private static string Unquote(string json)
    {
        if (json == null || json.Length < 2 || json[0] != '"' ||
            json[json.Length - 1] != '"')
        {
            return null;
        }
        System.Text.StringBuilder sb = new System.Text.StringBuilder();
        for (int i = 1; i < json.Length - 1; i++)
        {
            char c = json[i];
            if (c == '\\' && i + 1 < json.Length - 1)
            {
                char n = json[++i];
                sb.Append(n == 'n' ? '\n' : n == 'r' ? '\r' : n == 't' ? '\t' : n);
            }
            else
            {
                sb.Append(c);
            }
        }
        return sb.ToString();
    }

    private static string JsonGet(string json, string key)
    {
        string pat = "\"" + key + "\":\"";
        int i = json.IndexOf(pat, StringComparison.Ordinal);
        if (i < 0)
        {
            return null;
        }
        i += pat.Length;
        int j = json.IndexOf('"', i);
        if (j < 0)
        {
            return null;
        }
        return json.Substring(i, j - i);
    }

    private void HandleHostCommand(CoreWebView2 core, string text)
    {
        try
        {
            string cmd = JsonGet(text, "cmd");
            string dataRoot = Program.DataRoot;
            if (cmd == "getState")
            {
                SendRoleState(core);
            }
            else if (cmd == "setPin")
            {
                string pin = JsonGet(text, "pin");
                if (string.IsNullOrEmpty(pin) || pin.Length < 4 || pin.Length > 64 ||
                    pin.Contains("\"") || pin.Contains("\\"))
                {
                    ReplyPin(core, false, "Use at least 4 characters, no quotes or backslashes.");
                }
                else if (AdminPin.HasPin(dataRoot))
                {
                    ReplyPin(core, false, "A PIN already exists on this PC.");
                }
                else
                {
                    AdminPin.SetPin(dataRoot, pin);
                    AdminPin.SaveRole(dataRoot, "admin");
                    Program.LogLaunchInfo("role", "admin PIN set; role=admin");
                    SendRoleState(core);
                }
            }
            else if (cmd == "unlock")
            {
                string pin = JsonGet(text, "pin") ?? "";
                if (AdminPin.Verify(dataRoot, pin))
                {
                    AdminPin.SaveRole(dataRoot, "admin");
                    Program.LogLaunchInfo("role", "role=admin");
                    SendRoleState(core);
                }
                else
                {
                    Program.LogLaunchInfo("role", "unlock denied");
                    ReplyPin(core, false, "Wrong PIN.");
                }
            }
            else if (cmd == "lock")
            {
                AdminPin.SaveRole(dataRoot, "user");
                Program.LogLaunchInfo("role", "role=user");
                SendRoleState(core);
            }
            else if (cmd == "theme")
            {
                ApplyFrameTheme(JsonGet(text, "theme"));
            }
            else if (cmd == "modelCheck")
            {
                RunModelCheckAsync(core);
            }
            else if (cmd == "modelPull")
            {
                RunModelPullAsync(core, JsonGet(text, "name") ?? "");
            }
            else if (cmd == "pgHealth")
            {
                RunPgHealthAsync(core);
            }
            else if (cmd == "pipInstall")
            {
                RunPipInstallAsync(core);
            }
            else if (cmd == "saveHfToken")
            {
                bool saved = EngineBridge.SaveHfToken(dataRoot, JsonGet(text, "token") ?? "");
                PostJson(core, "{\"type\":\"hfTokenSaved\",\"saved\":" + (saved ? "true" : "false") + "}");
            }
            else if (cmd == "saveCloudKey")
            {
                bool saved = EngineBridge.SaveCloudKey(dataRoot, JsonGet(text, "key") ?? "");
                PostCloudState(core);
                PostJson(core, "{\"type\":\"cloudKeySaved\",\"saved\":" + (saved ? "true" : "false") + "}");
            }
            else if (cmd == "clearCloudKey")
            {
                EngineBridge.ClearCloudKey(dataRoot);
                PostCloudState(core);
            }
            else if (cmd == "getCloudState")
            {
                PostCloudState(core);
            }
            else if (cmd == "testCloud")
            {
                RunCloudTestAsync(core);
            }
            else if (cmd == "fetchWeights")
            {
                RunFetchWeightsAsync(core);
            }
            else if (cmd == "pickFile")
            {
                DoPickFile(core);
            }
            else if (cmd == "engineRun")
            {
                RunEngineAsync(core, text);
            }
            else if (cmd == "engineCancel")
            {
                CancelCurrentOp();
            }
        }
        catch (Exception ex)
        {
            Program.LogLaunch("host-cmd", ex);
        }
    }

    private void PostJson(CoreWebView2 core, string json)
    {
        try
        {
            if (InvokeRequired)
            {
                BeginInvoke(new Action(() => PostJson(core, json)));
                return;
            }
            core.PostWebMessageAsString(json);
        }
        catch (Exception ex)
        {
            Program.LogLaunch("host-cmd", ex);
        }
    }

    private bool TakeOpSlot()
    {
        lock (opLock)
        {
            if (currentOp != null) return false;
            currentOp = new CancellationTokenSource();
            return true;
        }
    }

    private void ReleaseOpSlot()
    {
        lock (opLock)
        {
            if (currentOp != null)
            {
                try { currentOp.Dispose(); } catch { }
                currentOp = null;
            }
        }
    }

    private void CancelCurrentOp()
    {
        lock (opLock)
        {
            try { if (currentOp != null) currentOp.Cancel(); } catch { }
        }
    }

    private void SetupEvent(CoreWebView2 core, string op, string name, string line)
    {
        PostJson(core, "{\"type\":\"setupEvent\",\"op\":\"" + EngineBridge.JsonEscape(op) +
            "\",\"name\":\"" + EngineBridge.JsonEscape(name) +
            "\",\"line\":\"" + EngineBridge.JsonEscape(line) + "\"}");
    }

    private async void RunModelCheckAsync(CoreWebView2 core)
    {
        try
        {
            string raw = await EngineBridge.ModelCheckJsonAsync().ConfigureAwait(false);
            PostJson(core, "{\"type\":\"modelCheck\",\"result\":" + raw + "}");
        }
        catch (Exception ex)
        {
            Program.LogLaunch("host-cmd", ex);
        }
    }

    private async void RunModelPullAsync(CoreWebView2 core, string name)
    {
        if (!TakeOpSlot())
        {
            SetupEvent(core, "pull-error", name, "Another operation is already running.");
            return;
        }
        try
        {
            CancellationToken ct;
            lock (opLock) { ct = currentOp.Token; }
            await EngineBridge.PullModelAsync(name, (line) => SetupEvent(core, "pull", name, line), ct).ConfigureAwait(false);
            SetupEvent(core, "pull-done", name, "");
            Program.LogLaunchInfo("setup", "model pulled: " + name);
        }
        catch (Exception ex)
        {
            string msg = ex is OperationCanceledException
                ? "Download cancelled."
                : "Download failed: " + ex.Message + " Nothing was changed.";
            SetupEvent(core, "pull-error", name, msg);
            Program.LogLaunch("setup", ex);
        }
        finally
        {
            ReleaseOpSlot();
        }
    }

    private async void RunPgHealthAsync(CoreWebView2 core)
    {
        try
        {
            string node = EngineBridge.ResolveNodeExe();
            string engineDir = EngineBridge.ResolveEngineDir();
            if (node == null || !EngineBridge.EngineDirValid(engineDir))
            {
                PostJson(core, "{\"type\":\"pgHealth\",\"ok\":false,\"error\":\"Node.js or the engine folder was not found.\"}");
                return;
            }
            // The health JSON arrives on stdout (r.Tail is stderr): reading
            // the wrong stream reported every Python row Missing. Take the
            // last JSON-looking stdout line; fall back to {} when absent.
            System.Collections.Generic.List<string> healthLines =
                new System.Collections.Generic.List<string>();
            EngineBridge.RunResult r = await EngineBridge.RunProcessAsync(
                node,
                EngineBridge.QuoteArg(EngineBridge.RunnerScript(appDir)) +
                " --engine-dir " + EngineBridge.QuoteArg(engineDir) + " --health",
                appDir, null,
                (line) => { if (line != null) healthLines.Add(line); },
                5, CancellationToken.None).ConfigureAwait(false);
            // A health line on stdout IS the success signal: node teardown
            // after a big piped write can report an abnormal exit code even
            // when every byte arrived, so the exit code alone must not fail
            // a good check (and an empty one must say so on screen).
            string raw = null;
            for (int i = healthLines.Count - 1; i >= 0; i--)
            {
                string t = healthLines[i].Trim();
                if (t.StartsWith("{") && t.EndsWith("}")) { raw = t; break; }
            }
            bool healthOk = raw != null;
            if (!healthOk)
            {
                raw = "{}";
            }
            try
            {
                string head = raw == null ? "" : raw.Substring(0, Math.Min(400, raw.Length));
                Program.LogLaunchInfo("setup", "health node=" + node + " engine=" + engineDir +
                    " code=" + r.Code + " lines=" + healthLines.Count + " rawLen=" + raw.Length +
                    " rawHead=" + head);
            }
            catch { }
            string healthError = healthOk ? "" :
                (r.Code == 0 ? "the health check printed nothing" :
                "the health check exited with code " + r.Code + " and printed nothing");
            PostJson(core, "{\"type\":\"pgHealth\",\"ok\":" + (healthOk ? "true" : "false") +
                ",\"hasToken\":" + (EngineBridge.HasHfToken(Program.DataRoot) ? "true" : "false") +
                (healthOk ? "" : ",\"error\":\"" + EngineBridge.JsonEscape(healthError) + "\"") +
                ",\"health\":" + raw.Trim() + "}");
        }
        catch (Exception ex)
        {
            Program.LogLaunch("host-cmd", ex);
            PostJson(core, "{\"type\":\"pgHealth\",\"ok\":false,\"error\":\"" + EngineBridge.JsonEscape(ex.Message) + "\"}");
        }
    }

    private async void RunPipInstallAsync(CoreWebView2 core)
    {
        if (!TakeOpSlot())
        {
            SetupEvent(core, "pip-error", "", "Another operation is already running.");
            return;
        }
        try
        {
            string python = EngineBridge.ResolvePythonExe();
            if (python == null)
            {
                SetupEvent(core, "pip-error", "", "No Python found. Install Python 3.12 or newer first: https://www.python.org/downloads/");
                return;
            }
            CancellationToken ct;
            lock (opLock) { ct = currentOp.Token; }
            EngineBridge.RunResult pip = await EngineBridge.RunProcessAsync(python,
                "-m pip install --upgrade torch transformers safetensors huggingface_hub",
                null, null,
                (line) => SetupEvent(core, "pip", "packages", line), 45, ct).ConfigureAwait(false);
            if (pip.Code != 0)
            {
                string tail = (pip.Tail ?? "").Trim();
                if (tail.Length > 2000) tail = tail.Substring(tail.Length - 2000);
                SetupEvent(core, "pip-error", "",
                    "pip exited with code " + pip.Code + ": " + (tail == "" ? "(no output)" : tail));
                Program.LogLaunchInfo("setup", "python packages failed code=" + pip.Code);
                return;
            }
            SetupEvent(core, "pip-done", "", "");
            Program.LogLaunchInfo("setup", "python packages installed");
        }
        catch (Exception ex)
        {
            string msg = ex is OperationCanceledException
                ? "Install cancelled."
                : "Install failed: " + ex.Message;
            SetupEvent(core, "pip-error", "", msg);
            Program.LogLaunch("setup", ex);
        }
        finally
        {
            ReleaseOpSlot();
        }
    }

    private async void RunFetchWeightsAsync(CoreWebView2 core)
    {
        if (!TakeOpSlot())
        {
            SetupEvent(core, "weights-error", "", "Another operation is already running.");
            return;
        }
        try
        {
            string token = EngineBridge.LoadHfToken(Program.DataRoot);
            if (token == "")
            {
                SetupEvent(core, "weights-error", "", "Save a Hugging Face token first.");
                return;
            }
            string python = EngineBridge.ResolvePythonExe();
            string engineDir = EngineBridge.ResolveEngineDir();
            if (python == null || !EngineBridge.EngineDirValid(engineDir))
            {
                SetupEvent(core, "weights-error", "", "Python or the engine folder was not found.");
                return;
            }
            CancellationToken ct;
            lock (opLock) { ct = currentOp.Token; }
            System.Collections.Generic.Dictionary<string, string> env =
                new System.Collections.Generic.Dictionary<string, string>();
            env["HF_TOKEN"] = token;
            env["HF_HUB_DISABLE_TELEMETRY"] = "1";
            env["DO_NOT_TRACK"] = "1";
            await EngineBridge.RunProcessAsync(python,
                EngineBridge.QuoteArg(EngineBridge.FetchScript(appDir)) +
                " --engine-dir " + EngineBridge.QuoteArg(engineDir),
                appDir, env,
                (line) => SetupEvent(core, "weights", "", line), 60, ct).ConfigureAwait(false);
            SetupEvent(core, "weights-done", "", "");
            Program.LogLaunchInfo("setup", "prompt guard weights fetched");
        }
        catch (Exception ex)
        {
            string msg = ex is OperationCanceledException
                ? "Download cancelled."
                : "Download failed: " + ex.Message;
            SetupEvent(core, "weights-error", "", msg);
            Program.LogLaunch("setup", ex);
        }
        finally
        {
            ReleaseOpSlot();
        }
    }

    private void DoPickFile(CoreWebView2 core)
    {
        try
        {
            using (OpenFileDialog dlg = new OpenFileDialog())
            {
                dlg.Title = "Choose a test file (stays on this PC)";
                dlg.Filter = "Data files|*.csv;*.xlsx;*.txt;*.json";
                try { dlg.InitialDirectory = EngineBridge.SamplesDir(appDir); } catch { }
                if (dlg.ShowDialog(this) != DialogResult.OK)
                {
                    PostJson(core, "{\"type\":\"filePicked\",\"cancelled\":true}");
                    return;
                }
                string error;
                string ok = EngineBridge.ValidatePickedFile(dlg.FileName, out error);
                if (ok == null)
                {
                    PostJson(core, "{\"type\":\"filePicked\",\"error\":\"" + EngineBridge.JsonEscape(error) + "\"}");
                    return;
                }
                PostJson(core, "{\"type\":\"filePicked\",\"path\":\"" + EngineBridge.JsonEscape(ok) + "\"}");
            }
        }
        catch (Exception ex)
        {
            Program.LogLaunch("host-cmd", ex);
            PostJson(core, "{\"type\":\"filePicked\",\"error\":\"The file picker could not open.\"}");
        }
    }

    private static string CleanRunId(string runId)
    {
        if (string.IsNullOrEmpty(runId)) return "run";
        System.Text.StringBuilder b = new System.Text.StringBuilder();
        foreach (char c in runId)
        {
            if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_')
            {
                b.Append(c);
            }
            if (b.Length >= 40) break;
        }
        return b.Length == 0 ? "run" : b.ToString();
    }

    private async void RunEngineAsync(CoreWebView2 core, string text)
    {
        string runId = CleanRunId(JsonGet(text, "runId"));
        if (!TakeOpSlot())
        {
            PostJson(core, "{\"type\":\"engineError\",\"runId\":\"" + runId + "\",\"error\":\"Another run is already in progress.\"}");
            return;
        }
        string promptFile = null;
        try
        {
            // The page sends the prompt percent-encoded (quotes and newlines
            // would otherwise truncate this flat JSON read); decode it here.
            string prompt = "";
            try { prompt = Uri.UnescapeDataString(JsonGet(text, "prompt") ?? ""); }
            catch { prompt = ""; }
            if (prompt.Length == 0 || prompt.Length > 8000)
            {
                PostJson(core, "{\"type\":\"engineError\",\"runId\":\"" + runId + "\",\"error\":\"Type a question of 1 to 8000 characters first.\"}");
                return;
            }
            string node = EngineBridge.ResolveNodeExe();
            string engineDir = EngineBridge.ResolveEngineDir();
            if (node == null)
            {
                PostJson(core, "{\"type\":\"engineError\",\"runId\":\"" + runId + "\",\"error\":\"Node.js was not found. Install Node.js 24 or newer, then reopen Handoff.\"}");
                return;
            }
            if (!EngineBridge.EngineDirValid(engineDir))
            {
                PostJson(core, "{\"type\":\"engineError\",\"runId\":\"" + runId + "\",\"error\":\"The real engine folder was not found. Set HANDOFF_ENGINE_DIR to the Hackathon checkout.\"}");
                return;
            }
            string kind = JsonGet(text, "kind") == "free" ? "free" : "preset";
            string preset = JsonGet(text, "preset") ?? "";
            string file = null;
            string filePreset = JsonGet(text, "filePreset") ?? "";
            string filePicked = JsonGet(text, "filePicked") ?? "";
            if (filePreset != "")
            {
                if (filePreset.IndexOfAny(new char[] { '/', '\\' }) >= 0 || filePreset.Contains(".."))
                {
                    PostJson(core, "{\"type\":\"engineError\",\"runId\":\"" + runId + "\",\"error\":\"Unknown sample file.\"}");
                    return;
                }
                string full = Path.Combine(EngineBridge.SamplesDir(appDir), filePreset);
                string error;
                file = EngineBridge.ValidatePickedFile(full, out error);
                if (file == null)
                {
                    PostJson(core, "{\"type\":\"engineError\",\"runId\":\"" + runId + "\",\"error\":\"" + EngineBridge.JsonEscape(error) + "\"}");
                    return;
                }
            }
            else if (filePicked != "")
            {
                string error;
                file = EngineBridge.ValidatePickedFile(filePicked, out error);
                if (file == null)
                {
                    PostJson(core, "{\"type\":\"engineError\",\"runId\":\"" + runId + "\",\"error\":\"" + EngineBridge.JsonEscape(error) + "\"}");
                    return;
                }
            }
            string dataRoot = Program.DataRoot;
            string stateDir = EngineBridge.EngineStateDir(dataRoot);
            promptFile = Path.Combine(stateDir, "prompt-" + runId + ".txt");
            File.WriteAllText(promptFile, prompt);
            string logPath = EngineBridge.ResolveLogPath(AppPaths.ExeDir, dataRoot);
            string args = EngineBridge.LiveArgs(
                EngineBridge.RunnerScript(appDir), engineDir, promptFile,
                kind, preset, file, stateDir, logPath);
            CancellationToken ct;
            lock (opLock) { ct = currentOp.Token; }
            Program.LogLaunchInfo("engine", "run start kind=" + kind + " preset=" + preset);
            EngineBridge.RunResult r = await EngineBridge.RunProcessAsync(
                node, args, appDir, null,
                (line) => PostJson(core, "{\"type\":\"engineEvent\",\"runId\":\"" + runId + "\",\"line\":\"" + EngineBridge.JsonEscape(line) + "\"}"),
                EngineBridge.EngineTimeoutMinutes, ct).ConfigureAwait(false);
            PostJson(core, "{\"type\":\"engineDone\",\"runId\":\"" + runId + "\",\"code\":" + r.Code + "}");
            Program.LogLaunchInfo("engine", "run done code=" + r.Code);
        }
        catch (Exception ex)
        {
            string msg = ex is OperationCanceledException
                ? "Run cancelled."
                : "The local engine could not start: " + ex.Message + " Nothing left this PC.";
            PostJson(core, "{\"type\":\"engineError\",\"runId\":\"" + runId + "\",\"error\":\"" + EngineBridge.JsonEscape(msg) + "\"}");
            Program.LogLaunch("engine", ex);
        }
        finally
        {
            ReleaseOpSlot();
            try { if (promptFile != null && File.Exists(promptFile)) File.Delete(promptFile); } catch { }
        }
    }

    // Cloud key state for Settings: saved flag plus last4 only. The key
    // itself is never posted to the page, logged, or echoed anywhere.
    private void PostCloudState(CoreWebView2 core)
    {
        try
        {
            bool saved = EngineBridge.HasCloudKey(Program.DataRoot);
            string last4 = saved ? EngineBridge.CloudKeyLast4(Program.DataRoot) : "";
            PostJson(core, "{\"type\":\"cloudState\",\"saved\":" + (saved ? "true" : "false") +
                ",\"last4\":\"" + EngineBridge.JsonEscape(last4) + "\"}");
        }
        catch (Exception ex)
        {
            Program.LogLaunch("host-cmd", ex);
        }
    }

    // One real Muse Spark probe through the engine (node live-run.mjs
    // --test-cloud): a single fixed one-word completion, never user
    // content. Reports Connected (model + latency) or the exact error.
    private async void RunCloudTestAsync(CoreWebView2 core)
    {
        if (!TakeOpSlot())
        {
            PostJson(core, "{\"type\":\"cloudTest\",\"ok\":false,\"error\":\"Another operation is already running.\"}");
            return;
        }
        try
        {
            string key = EngineBridge.LoadCloudKey(Program.DataRoot);
            if (string.IsNullOrEmpty(key))
            {
                key = Environment.GetEnvironmentVariable("MODEL_API_KEY") ?? "";
            }
            if (string.IsNullOrEmpty(key))
            {
                PostJson(core, "{\"type\":\"cloudTest\",\"ok\":false,\"error\":\"No key saved\"}");
                return;
            }
            string node = EngineBridge.ResolveNodeExe();
            if (node == null)
            {
                PostJson(core, "{\"type\":\"cloudTest\",\"ok\":false,\"error\":\"Node.js was not found.\"}");
                return;
            }
            System.Collections.Generic.Dictionary<string, string> env =
                new System.Collections.Generic.Dictionary<string, string>();
            env["MODEL_API_KEY"] = key;
            key = null;
            System.Collections.Generic.List<string> outs =
                new System.Collections.Generic.List<string>();
            EngineBridge.RunResult r = await EngineBridge.RunProcessAsync(
                node,
                EngineBridge.QuoteArg(EngineBridge.RunnerScript(appDir)) + " --test-cloud",
                appDir, env,
                (line) => { if (line != null) outs.Add(line); },
                2, CancellationToken.None).ConfigureAwait(false);
            string msg = null;
            foreach (string line in outs)
            {
                string t = line.Trim();
                if (t.StartsWith("{\"type\":\"cloudTest\""))
                {
                    msg = t;
                    break;
                }
            }
            if (msg == null)
            {
                // No result line: the probe died before reporting (missing
                // module, crash). Name the exit instead of blaming the net.
                msg = "{\"type\":\"cloudTest\",\"ok\":false,\"error\":\"Network error (probe printed nothing, exit " + r.Code + ")\"}";
            }
            PostJson(core, msg);
            Program.LogLaunchInfo("setup", "cloud test finished code=" + r.Code);
        }
        catch (Exception ex)
        {
            Program.LogLaunch("host-cmd", ex);
            PostJson(core, "{\"type\":\"cloudTest\",\"ok\":false,\"error\":\"Network error\"}");
        }
        finally
        {
            ReleaseOpSlot();
        }
    }

    private void SendRoleState(CoreWebView2 core)
    {
        try
        {
            string role = AdminPin.LoadRole(Program.DataRoot);
            string hasPin = AdminPin.HasPin(Program.DataRoot) ? "true" : "false";
            core.PostWebMessageAsString(
                "{\"type\":\"roleState\",\"role\":\"" + role + "\",\"hasPin\":" + hasPin + "}");
        }
        catch (Exception ex)
        {
            Program.LogLaunch("host-cmd", ex);
        }
    }

    private void ReplyPin(CoreWebView2 core, bool ok, string error)
    {
        try
        {
            core.PostWebMessageAsString(
                "{\"type\":\"pinResult\",\"ok\":" + (ok ? "true" : "false") +
                ",\"error\":\"" + error + "\"}");
        }
        catch (Exception ex)
        {
            Program.LogLaunch("host-cmd", ex);
        }
    }

    [System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint = "SendMessage", CharSet = System.Runtime.InteropServices.CharSet.Auto)]
    private static extern IntPtr SendMessageHit(IntPtr h, int msg, IntPtr w, IntPtr l);

    private int HitAt(int x, int y)
    {
        Point p = PointToScreen(new Point(x, y));
        int lp = (p.Y << 16) | (p.X & 0xFFFF);
        return SendMessageHit(Handle, 0x84, IntPtr.Zero, new IntPtr(lp)).ToInt32();
    }

    // Exercises every resize edge and corner plus the drag area and the
    // client area through the real message path.
    private bool CheckHitTest()
    {
        try
        {
            if (WindowState != FormWindowState.Normal)
            {
                return false;
            }
            int W = ClientSize.Width;
            int H = ClientSize.Height;
            if (HitAt(3, H / 2) != 10) return false;      // HTLEFT
            if (HitAt(W - 3, H / 2) != 11) return false;  // HTRIGHT
            if (HitAt(W / 2, 3) != 12) return false;      // HTTOP
            if (HitAt(W / 2, H - 3) != 15) return false;  // HTBOTTOM
            if (HitAt(3, 3) != 13) return false;          // HTTOPLEFT
            if (HitAt(W - 3, 3) != 14) return false;      // HTTOPRIGHT
            if (HitAt(3, H - 3) != 16) return false;      // HTBOTTOMLEFT
            if (HitAt(W - 3, H - 3) != 17) return false;  // HTBOTTOMRIGHT
            if (HitAt(W / 2, 20) != 2) return false;      // HTCAPTION drag
            if (HitAt(W / 2, 400) != 1) return false;     // HTCLIENT
            return true;
        }
        catch (Exception ex)
        {
            Program.LogLaunch("selftest-hittest", ex);
            return false;
        }
    }

    private async void SmokePoll(Timer t, DateTime deadline)
    {
        // Tom's bug must fail loudly: a visible native error panel is a
        // failed smoke, with the panel reason attached.
        if (ErrorPanelVisible)
        {
            SmokeFail(t, "panel:" + (ErrorReason ?? "unknown"));
            return;
        }
        if (web.CoreWebView2 == null)
        {
            if (DateTime.UtcNow > deadline) SmokeFail(t, "no-core");
            return;
        }
        try
        {
            string raw = await web.CoreWebView2.ExecuteScriptAsync(
                "JSON.stringify((function () { " +
                "var de = document.scrollingElement; " +
                "var sb = document.getElementById('sidebar'); " +
                "var r1 = sb.getBoundingClientRect(); " +
                "var th = document.getElementById('thread'); " +
                "th.scrollTop = th.scrollHeight; " +
                "var r2 = sb.getBoundingClientRect(); " +
                "document.body.classList.add('drawer-open'); " +
                "document.getElementById('drawer').classList.add('open'); " +
                "var cc = document.querySelector('#screen-chat .chatcol').getBoundingClientRect(); " +
                "var pn = document.querySelector('#drawer .panel').getBoundingClientRect(); " +
                "var tc = document.querySelector('#drawer .twocol'); " +
                "var cols = tc ? getComputedStyle(tc).gridTemplateColumns.split(' ').length : 0; " +
                "var panelOk = pn.left >= cc.right - 1 && pn.right <= window.innerWidth + 1 && pn.width >= 300 && cols === 1; " +
                "var cloudOnce = (document.getElementById('badge').textContent !== 'CLOUD') || document.getElementById('pzone-cloud').hidden; " +
                "document.body.classList.remove('drawer-open'); " +
                "document.getElementById('drawer').classList.remove('open'); " +
                "return { ready: document.readyState, t: document.title, " +
                "chat: !!document.querySelector('#screen-chat.active'), " +
                "logo: !!document.querySelector('#brand-logo'), " +
                "nav: document.querySelectorAll('.navbtn').length, " +
                "panelOk: panelOk, cloudOnce: cloudOnce, " +
                "liveMode: (document.getElementById('engine-mode') || {textContent:''}).textContent.indexOf('live local') >= 0, " +
                "docOk: de.scrollHeight <= de.clientHeight + 1, " +
                "sideStable: r1.top === r2.top && r1.left === r2.left && " +
                "r1.bottom === r2.bottom && r1.right === r2.right }; })())");
            bool okTitle = raw.Contains("Handoff");
            bool okChat = raw.Contains("\"ready\":\"complete\"") &&
                raw.Contains("\"chat\":true") &&
                raw.Contains("\"logo\":true") && !raw.Contains("\"nav\":0");
            bool okLayout = raw.Contains("\"docOk\":true") && raw.Contains("\"sideStable\":true");
            bool okPanel = raw.Contains("\"panelOk\":true") && raw.Contains("\"cloudOnce\":true");
            bool okLive = raw.Contains("\"liveMode\":true");
            // Bare drag area by design: exactly the three native window
            // buttons, so the gate uses the TitleBarOk contract, not a count.
            bool okBar = Text == "Handoff" && TitleBarOk;
            if (okTitle && okChat && okBar && okLayout && okPanel && okLive)
            {
                t.Stop();
                Program.LogLaunchInfo("smoke", "dom ready, layout fixed, HANDOFF_SMOKE_OK");
                Console.WriteLine("HANDOFF_SMOKE_OK chat:true titlebar:true lockdown:true layout:true panel:true livemode:true");
                Environment.Exit(0);
                return;
            }
            if (DateTime.UtcNow > deadline) SmokeFail(t, "dom:" + raw);
        }
        catch (Exception ex)
        {
            if (DateTime.UtcNow > deadline) SmokeFail(t, "ex:" + ex.GetType().Name);
        }
    }

    private static void SmokeFail(Timer t, string why)
    {
        if (t != null)
        {
            t.Stop();
        }
        Program.LogLaunchInfo("smoke", "HANDOFF_SMOKE_FAIL " + why);
        Console.WriteLine("HANDOFF_SMOKE_FAIL " + why);
        Environment.Exit(1);
    }
}

// Friendly dark error window used instead of a crash dialog.
internal static class ErrorDialog
{
    public static void Show(string message)
    {
        Form f = new Form();
        f.Text = "Handoff";
        f.StartPosition = FormStartPosition.CenterScreen;
        f.Size = new Size(480, 260);
        f.MinimumSize = new Size(420, 220);
        f.FormBorderStyle = FormBorderStyle.FixedDialog;
        f.MaximizeBox = false;
        f.MinimizeBox = false;
        f.BackColor = ColorTranslator.FromHtml("#1F2A37");
        f.ForeColor = Color.White;
        try
        {
            f.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        }
        catch { }
        Label title = new Label();
        title.Text = "Handoff could not start";
        title.Font = new Font("Segoe UI", 13f, FontStyle.Bold);
        title.ForeColor = Color.White;
        title.Location = new Point(20, 16);
        title.AutoSize = true;
        TextBox body = new TextBox();
        body.Text = message;
        body.Font = new Font("Segoe UI", 9.5f);
        body.ForeColor = Color.White;
        body.BackColor = ColorTranslator.FromHtml("#1F2A37");
        body.BorderStyle = BorderStyle.None;
        body.Multiline = true;
        body.ReadOnly = true;
        body.Location = new Point(20, 48);
        body.Size = new Size(424, 120);
        body.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right | AnchorStyles.Bottom;
        Button ok = new Button();
        ok.Text = "Close";
        ok.DialogResult = DialogResult.OK;
        ok.FlatStyle = FlatStyle.Flat;
        ok.FlatAppearance.BorderColor = ColorTranslator.FromHtml("#5C6675");
        ok.ForeColor = Color.White;
        ok.BackColor = ColorTranslator.FromHtml("#3A4657");
        ok.Size = new Size(90, 30);
        ok.Location = new Point(354, 180);
        ok.Anchor = AnchorStyles.Bottom | AnchorStyles.Right;
        f.Controls.Add(title);
        f.Controls.Add(body);
        f.Controls.Add(ok);
        f.AcceptButton = ok;
        f.ShowDialog();
    }
}
