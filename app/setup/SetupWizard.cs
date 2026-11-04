// Handoff Setup wizard, redrawn in the app design system (see
// SetupControls.cs for the palette source). Five steps with a tracker
// header, component cards with status pills, and filled primary buttons.
// Install, detection, download, verification and uninstall behavior lives
// in InstallEngine / PrereqInstaller and is untouched by this file.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace HandoffSetup
{
    internal sealed class SetupForm : Form
    {
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int value, int size);
        // The exact strings the Components page renders (titles match
        // InstallEngine.CheckPrereqs; states never change them). Shared by
        // the page and the startup measurement so the two cannot drift.
        private const string ComponentsSub =
            "Handoff needs these on the PC. Found items are skipped, always.";
        private const string ComponentsFootMissing =
            "Tick what to fetch, then Install components. Or install by hand first.";

        private readonly StepHeader steps = new StepHeader();
        internal readonly PagePanel page = new PagePanel();
        private readonly TableLayoutPanel root = new TableLayoutPanel();
        internal readonly TableLayoutPanel contentCol = new TableLayoutPanel();
        private TableLayoutPanel titleBar;
        private Panel btnAlign;
        internal FlowLayoutPanel btnFlow;
        internal readonly Button backBtn;
        internal readonly Button primaryBtn;
        internal readonly Button cancelBtn;
        private bool layingChrome;
        private int step;
        private string dir;
        private bool desktop;
        private bool startChecked = true;
        private bool allowAnyway;
        private bool componentsReady;
        private bool anyMissingAtRender;
        private bool installStarted;
        // Internal (not private) so the headless geometry tests can prove
        // the measured stacking: subtitle gap, card fit, footer order.
        internal readonly List<ComponentCard> cards = new List<ComponentCard>();
        internal SlimBar overallBar;
        internal Label overallStatus;
        internal LinkLabel anywayLink;
        internal Label compHead;
        internal Label compSub;
        private readonly Timer spinTimer = new Timer();
        private int spinTick;
        private TextBox dirBox;
        private ToggleSwitch deskToggle;
        private Label spaceLabel;
        private ToggleSwitch launchToggle;

        public SetupForm(string startDir, bool desktopIcon)
        {
            dir = startDir;
            desktop = desktopIcon;
            Text = "Handoff Setup";
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.None;
            ClientSize = new Size(SetupLayout.ClientW, SetupLayout.ClientH);
            MinimumSize = new Size(SetupLayout.MinW, SetupLayout.MinH);
            Font = Palette.Ui(9.75, FontStyle.Regular);
            // 1 px frame in the app border colour; the root panel fills the
            // rest in the app background.
            Padding = new Padding(1);
            BackColor = Palette.Line;
            ForeColor = Palette.Ink;
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96f, 96f);
            DoubleBuffered = true;
            try
            {
                Icon appIcon = Palette.AppIcon();
                if (appIcon != null) Icon = appIcon;
            }
            catch { }
            BuildChrome();
            // Dock=Top, never Fill: a Fill-docked child collapses an
            // auto-sized grid row to a pixel (probed), Top keeps the row at
            // the control's own preferred height.
            titleBar.Dock = DockStyle.Top;
            steps.Dock = DockStyle.Top;
            steps.AutoSize = true;
            steps.Margin = new Padding(SetupLayout.OuterPad, SetupLayout.TitleStepsGap, SetupLayout.OuterPad, 0);
            page.BackColor = Palette.Bg;
            page.AutoScroll = true;
            page.Dock = DockStyle.Fill;
            page.Margin = new Padding(SetupLayout.OuterPad, SetupLayout.StepsContentGap, SetupLayout.OuterPad, 0);
            page.HorizontalScroll.Visible = false;
            page.Layout += (s, e) => LayoutChrome();
            contentCol.Layout += (s, e) => LayoutChrome();
            contentCol.AutoSize = false;
            contentCol.GrowStyle = TableLayoutPanelGrowStyle.AddRows;
            contentCol.BackColor = Color.Transparent;
            contentCol.ColumnCount = 1;
            contentCol.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            contentCol.Margin = new Padding(0);
            contentCol.Location = new Point(0, 0);
            page.Controls.Add(contentCol);
            cancelBtn = MakeButton("Cancel", false);
            cancelBtn.Click += (s, e) => Close();
            backBtn = MakeButton("< Back", false);
            backBtn.Click += (s, e) => { step--; componentsReady = false; ShowStep(); };
            primaryBtn = MakeButton("Next >", true);
            primaryBtn.Click += (s, e) => Next();
            btnFlow = new FlowLayoutPanel();
            btnFlow.FlowDirection = FlowDirection.RightToLeft;
            btnFlow.WrapContents = false;
            btnFlow.BackColor = Color.Transparent;
            btnFlow.Margin = new Padding(0);
            btnFlow.Padding = new Padding(0);
            btnFlow.Controls.Add(primaryBtn);
            btnFlow.Controls.Add(cancelBtn);
            btnFlow.Controls.Add(backBtn);
            btnAlign = new Panel();
            btnAlign.AutoSize = true;
            btnAlign.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            btnAlign.BackColor = Color.Transparent;
            btnAlign.Margin = new Padding(0, SetupLayout.BtnTopGap, 0, SetupLayout.BtnBottomGap);
            btnAlign.Controls.Add(btnFlow);
            // One root grid: title bar, step header, content, button bar.
            // Rows size from their content; only the content row stretches.
            root.Dock = DockStyle.Fill;
            root.BackColor = Palette.Bg;
            root.Margin = new Padding(0);
            root.Padding = new Padding(0);
            root.ColumnCount = 1;
            root.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            root.RowCount = 4;
            root.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            root.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            root.RowStyles.Add(new RowStyle(SizeType.Percent, 100f));
            root.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            root.GrowStyle = TableLayoutPanelGrowStyle.FixedSize;
            root.Controls.Add(titleBar, 0, 0);
            root.Controls.Add(steps, 0, 1);
            root.Controls.Add(page, 0, 2);
            root.Controls.Add(btnAlign, 0, 3);
            Controls.Add(root);
            // Default window size is computed from the real content plus the
            // frame: title bar, steps, the Components stack, button bar.
            try
            {
                float scale = 1f;
                try
                {
                    using (Graphics g = Graphics.FromHwnd(IntPtr.Zero))
                    {
                        if (g.DpiX > 0) scale = g.DpiX / 96f;
                    }
                }
                catch { }
                if (scale < 1f) scale = 1f;
                Rectangle wa = Screen.FromPoint(Cursor.Position).WorkingArea;
                int capW = (int)(wa.Width * 0.9 / scale);
                int capH = (int)(wa.Height * 0.9 / scale);
                int startW = Math.Max(SetupLayout.MinW, Math.Min(SetupLayout.ClientW, capW));
                int colW = Math.Min(SetupLayout.ColMaxW, startW - SetupLayout.OuterPad * 2 - 2);
                int contentH = MeasureComponentsContentH(colW);
                int chromeH = titleBar.GetPreferredSize(new Size(startW, 0)).Height;
                int stepsH = steps.GetPreferredSize(new Size(startW, 0)).Height;
                int btnH = Math.Max(backBtn.GetPreferredSize(Size.Empty).Height,
                    Math.Max(cancelBtn.GetPreferredSize(Size.Empty).Height,
                    primaryBtn.GetPreferredSize(Size.Empty).Height));
                int wantH = SetupLayout.ComponentsWindowH(contentH, chromeH, stepsH, btnH);
                ClientSize = new Size(startW, Math.Max(SetupLayout.MinH, Math.Min(wantH, capH)));
            }
            catch { }
            DpiChanged += (s, e) => { try { root.PerformLayout(); } catch { } };
            CancelButton = cancelBtn;
            spinTimer.Interval = 400;
            spinTimer.Tick += (s, e) =>
            {
                spinTick++;
                foreach (ComponentCard c in cards) c.TickSpin(spinTick);
            };
            ShowStep();
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            try
            {
                int round = 2;
                DwmSetWindowAttribute(Handle, 33, ref round, 4);
            }
            catch { }
        }

        protected override void WndProc(ref Message m)
        {
            const int WM_NCHITTEST = 0x84;
            base.WndProc(ref m);
            if (m.Msg == WM_NCHITTEST && WindowState == FormWindowState.Normal)
            {
                Point p = PointToClient(new Point(m.LParam.ToInt32() & 0xffff,
                    (m.LParam.ToInt32() >> 16) & 0xffff));
                const int g = 8;
                bool left = p.X < g;
                bool right = p.X >= ClientSize.Width - g;
                bool top = p.Y < g;
                bool bottom = p.Y >= ClientSize.Height - g;
                int hit = 0;
                if (top && left) hit = 13;
                else if (top && right) hit = 14;
                else if (bottom && left) hit = 16;
                else if (bottom && right) hit = 17;
                else if (left) hit = 10;
                else if (right) hit = 11;
                else if (top) hit = 12;
                else if (bottom) hit = 15;
                else if (titleBar != null && p.Y < titleBar.Height && p.X < ClientSize.Width - 60) hit = 2;
                if (hit != 0) m.Result = (IntPtr)hit;
            }
        }

        // Centred content column (max 760 px) plus the button bar docked to
        // that column. The column takes explicit bounds — capped width,
        // measured height — because an autosized grid will not stretch to
        // fill, and Fill-docked children collapse auto rows (both probed).
        // Runs on page and column layout; guarded against re-entrancy and
        // settled by change detection.
        private void LayoutChrome()
        {
            if (layingChrome || page == null || page.IsDisposed ||
                contentCol == null || contentCol.IsDisposed) return;
            layingChrome = true;
            try
            {
                int vw = Math.Max(200, page.ClientSize.Width);
                int colW = Math.Min(SetupLayout.ColMaxW, vw);
                int colH = contentCol.Height;
                try { colH = contentCol.GetPreferredSize(new Size(colW, 0)).Height; }
                catch { }
                if (colH < 1) colH = 1;
                int left = Math.Max(0, (vw - colW) / 2);
                Rectangle want = new Rectangle(left, 0, colW, colH);
                if (contentCol.Bounds != want) contentCol.Bounds = want;
                CapLabelWidths(colW);
                SyncButtonBar();
            }
            finally { layingChrome = false; }
        }

        // Wrapping labels size their own rows only through AutoSize, and
        // AutoSize needs a MaximumSize to wrap at all. Every autosized
        // label or checkbox on the page gets one from the column width
        // minus its own indent, so nested text (card titles, desk line)
        // wraps inside its cell instead of overflowing it. Buttons are
        // never capped: their text must stay on one line.
        private void CapLabelWidths(int colW)
        {
            try
            {
                CapLabelsRecursive(page, colW);
            }
            catch { }
        }

        private void CapLabelsRecursive(Control parent, int colW)
        {
            foreach (Control c in parent.Controls)
            {
                try
                {
                    if ((c is Label || c is CheckBox) && ((Control)c).AutoSize)
                    {
                        int indent = 0;
                        Control p = c.Parent;
                        while (p != null && p != contentCol) { indent += p.Left; p = p.Parent; }
                        int maxW = Math.Max(200, colW - indent);
                        if (c.MaximumSize.Width != maxW)
                            c.MaximumSize = new Size(maxW, 0);
                    }
                }
                catch { }
                if (c.HasChildren) CapLabelsRecursive(c, colW);
            }
        }

        // The button bar lives in the pinned root row but aligns to the
        // centred content column, so the primary button sits under the
        // content's right edge at any window width.
        private void SyncButtonBar()
        {
            if (btnAlign == null || btnAlign.IsDisposed ||
                btnFlow == null || btnFlow.IsDisposed) return;
            if (contentCol.Width < 50 || page.Left < 1) return;
            int colLeft = page.Left + contentCol.Left;
            int colW = Math.Max(200, contentCol.Width);
            int h = 40;
            try { h = btnFlow.GetPreferredSize(new Size(colW, 0)).Height; }
            catch { }
            Rectangle want = new Rectangle(colLeft, 0, colW, Math.Max(40, h));
            if (btnFlow.Bounds != want) btnFlow.Bounds = want;
        }

        private void BuildChrome()
        {
            // Title bar as a grid: logo, name, close. The row sizes from its
            // content with 16 px side breathing room; nothing is positioned
            // by hand, so nothing clips when fonts grow with DPI.
            TableLayoutPanel bar = new TableLayoutPanel();
            bar.BackColor = Palette.Card;
            bar.AutoSize = true;
            bar.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            bar.GrowStyle = TableLayoutPanelGrowStyle.FixedSize;
            bar.Dock = DockStyle.Top;
            bar.Margin = new Padding(0);
            bar.Padding = new Padding(0);
            bar.ColumnCount = 3;
            bar.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            bar.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            bar.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            bar.RowCount = 1;
            bar.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            PictureBox mark = new PictureBox();
            mark.Size = new Size(28, 28);
            mark.Margin = new Padding(16, 16, 8, 16);
            mark.SizeMode = PictureBoxSizeMode.StretchImage;
            try
            {
                Icon ico = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location);
                if (ico != null) mark.Image = new Icon(ico, new Size(28, 28)).ToBitmap();
            }
            catch { }
            bar.Controls.Add(mark, 0, 0);
            Label name = Palette.MakeLabel("Handoff Setup", 11, Palette.Ink, true);
            name.AutoSize = false;
            name.Dock = DockStyle.Fill;
            name.TextAlign = ContentAlignment.MiddleLeft;
            name.Margin = new Padding(0, 16, 0, 16);
            bar.Controls.Add(name, 1, 0);
            Button x = new Button();
            x.Text = "✕";
            x.Font = Palette.Ui(10, FontStyle.Regular);
            x.ForeColor = Palette.Mut;
            x.FlatStyle = FlatStyle.Flat;
            x.FlatAppearance.BorderSize = 0;
            x.BackColor = Color.Transparent;
            x.AutoSize = true;
            x.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            x.MinimumSize = new Size(46, 0);
            x.Dock = DockStyle.Fill;
            x.Margin = new Padding(8, 16, 16, 16);
            x.Cursor = Cursors.Hand;
            x.Click += (s, e) => Close();
            x.MouseEnter += (s, e) => { x.BackColor = ColorTranslator.FromHtml("#C42B1C"); x.ForeColor = Color.White; };
            x.MouseLeave += (s, e) => { x.BackColor = Color.Transparent; x.ForeColor = Palette.Mut; };
            bar.Controls.Add(x, 2, 0);
            titleBar = bar;
        }

        // Buttons size from their text (never cut) with a 120x40 minimum.
        // The fixed rounded Region is gone on purpose: it was painted once
        // in logical pixels and clipped every label at real DPI.
        private Button MakeButton(string text, bool primary)
        {
            Button b = new Button();
            b.Text = text;
            b.Font = Palette.Ui(9.5, FontStyle.Bold);
            b.AutoSize = true;
            b.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            b.MinimumSize = new Size(SetupLayout.BtnMinW, SetupLayout.BtnH);
            b.Padding = new Padding(16, 6, 16, 6);
            b.Margin = new Padding(SetupLayout.BtnGap / 2, 0, SetupLayout.BtnGap / 2, 0);
            b.FlatStyle = FlatStyle.Flat;
            b.Cursor = Cursors.Hand;
            if (primary)
            {
                b.BackColor = Palette.Blue;
                b.ForeColor = Color.White;
                b.FlatAppearance.BorderSize = 0;
            }
            else
            {
                b.BackColor = Palette.Card2;
                b.ForeColor = Palette.Ink;
                b.FlatAppearance.BorderColor = Palette.Line;
            }
            b.EnabledChanged += (s, e) =>
            {
                if (primary && !b.Enabled) { b.BackColor = Palette.Card2; b.ForeColor = Palette.Mut; }
                else if (primary) { b.BackColor = Palette.Blue; b.ForeColor = Color.White; }
            };
            return b;
        }

        private void Ui(Action a)
        {
            try { Invoke(a); }
            catch { }
        }

        // Timestamped setup log in %TEMP%: every status line the wizard
        // shows is appended, so a stuck or failed prereq install can be
        // diagnosed after the fact from the exact frozen phase. Logging
        // is best-effort only and never breaks the install.
        internal static class SetupLog
        {
            internal static string NewPath()
            {
                string stamp = DateTime.Now.ToString("yyyyMMdd-HHmmss");
                return Path.Combine(Path.GetTempPath(), "HandoffSetup-" + stamp + ".log");
            }
            internal static void Append(string path, string msg)
            {
                try
                {
                    File.AppendAllText(path, DateTime.Now.ToString("HH:mm:ss") + " " +
                        msg + Environment.NewLine);
                }
                catch { }
            }
        }

        // One row in the centred content column. Rows size from their
        // content; spacing comes from child margins, never coordinates.
        private void AddRow(Control c)
        {
            int r = contentCol.RowCount;
            contentCol.RowCount = r + 1;
            contentCol.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            contentCol.Controls.Add(c, 0, r);
        }

        // Worst-case Components content height in logical units: heading,
        // subtitle, four Missing-state cards (the tallest state), footer.
        // Titles are the exact InstallEngine.CheckPrereqs names, and every
        // height comes from the controls' own preferred sizes at the given
        // width, so this measures what StepComponents will really lay out.
        // Used once at startup to size the window from the content.
        internal static int MeasureComponentsContentH(int contentW)
        {
            string[] titles = new string[]
                { "WebView2 runtime", "Node.js 24+", "Python 3.12+", "Ollama" };
            // Same official manual links as InstallEngine.CheckPrereqs. These
            // cards are measured and disposed, never shown, so the links
            // never fire; they just keep the constructor honest.
            string[] manuals = new string[]
                { "https://developer.microsoft.com/microsoft-edge/webview2/",
                  "https://nodejs.org/en/download",
                  "https://www.python.org/downloads/",
                  "https://ollama.com/download" };
            int y;
            using (Font headF = Palette.Ui(15, FontStyle.Bold))
            using (Font subF = Palette.Ui(9, FontStyle.Regular))
            {
                y = Palette.MeasureLabel("Components", headF, contentW).Height +
                    SetupLayout.HeadSubGap;
                y += Palette.MeasureLabel(ComponentsSub, subF, contentW).Height +
                    SetupLayout.SubCardsGap;
            }
            for (int i = 0; i < 4; i++)
            {
                CardMeta((PrereqId)i, out string blurb, out char mono);
                using (ComponentCard card = new ComponentCard((PrereqId)i, titles[i], blurb, mono, manuals[i]))
                {
                    int h = 120;
                    try { h = card.GetPreferredSize(new Size(contentW, 0)).Height; }
                    catch { }
                    y += h + SetupLayout.CardGap;
                }
            }
            y += 8 + 8;
            using (Font footF = Palette.Ui(9, FontStyle.Regular))
            {
                y += Palette.MeasureLabel(ComponentsFootMissing, footF, contentW).Height + 4;
            }
            return y;
        }

        private Label Para(string text)
        {
            // AutoSize plus a MaximumSize (set in LayoutChrome) is the only
            // wrapping that sizes its own row: a Fill-docked label keeps the
            // 100x23 default and clips anything longer.
            Label l = Palette.MakeLabel(text, 9, Palette.Mut);
            l.AutoSize = true;
            l.Margin = new Padding(0, SetupLayout.ParaGap, 0, 0);
            AddRow(l);
            return l;
        }

        private Label Heading(string text)
        {
            // Bottom margin stays zero: neighbour margins add in a grid, so
            // the 12 px below the heading comes from the paragraph's top.
            Label l = Palette.MakeLabel(text, 15, Palette.Ink, true);
            l.AutoSize = true;
            l.Margin = new Padding(0, 0, 0, 0);
            AddRow(l);
            return l;
        }

        // Headless DPI simulation for the layout tests: scale every font in
        // the form by s (like a higher-DPI raster), grow the icon boxes the
        // way WinForms auto-scaling grows them, fix single-line edit heights,
        // and re-run the layout. Call once per form: scaling twice compounds.
        internal void RescalePage(double s)
        {
            try
            {
                ScaleFontsRecursive(this, s);
                steps.UiScale = s;
                foreach (ComponentCard c in cards)
                {
                    if (c == null || c.IsDisposed) continue;
                    try { c.ScaleIconForTest(s); }
                    catch { }
                }
                FixEditHeights(this);
                try { root.PerformLayout(); }
                catch { }
                try { page.PerformLayout(); }
                catch { }
                try { contentCol.PerformLayout(); }
                catch { }
            }
            catch { }
        }

        private static void ScaleOneFont(Control c, double s)
        {
            // Never dispose the old font: Font may return a shared ambient
            // instance. Test forms are short-lived; the handles die with them.
            try
            {
                if (c.Font != null)
                {
                    Font f = c.Font;
                    c.Font = new Font(f.FontFamily, (float)(f.Size * s), f.Style, GraphicsUnit.Point);
                }
            }
            catch { }
        }

        private static void ScaleFontsRecursive(Control parent, double s)
        {
            foreach (Control c in parent.Controls)
            {
                ScaleOneFont(c, s);
                if (c.HasChildren) ScaleFontsRecursive(c, s);
            }
            ScaleOneFont(parent, s);
        }

        private static void FixEditHeights(Control parent)
        {
            foreach (Control c in parent.Controls)
            {
                try
                {
                    TextBox tb = c as TextBox;
                    if (tb != null)
                    {
                        Size pref = tb.GetPreferredSize(new Size(tb.Width, 0));
                        if (pref.Height > tb.Height) tb.Height = pref.Height;
                    }
                }
                catch { }
                if (c.HasChildren) FixEditHeights(c);
            }
        }

        internal void ShowStepPublic(int s)
        {
            step = s;
            ShowStep();
        }

        private void ShowStep()
        {
            foreach (Control c in contentCol.Controls) c.Dispose();
            contentCol.Controls.Clear();
            contentCol.RowStyles.Clear();
            contentCol.RowCount = 0;
            cards.Clear();
            overallBar = null;
            overallStatus = null;
            anywayLink = null;
            compHead = null;
            compSub = null;
            spinTimer.Stop();
            steps.Current = step;
            backBtn.Enabled = step > 0 && step < 3;
            cancelBtn.Enabled = step != 3;
            primaryBtn.Enabled = true;
            if (step == 0) StepWelcome();
            else if (step == 1) StepLocation();
            else if (step == 2) StepComponents();
            else if (step == 3) StepInstalling();
            else StepDone();
            LayoutChrome();
        }

        private void StepWelcome()
        {
            primaryBtn.Text = "Next >";
            // Logo mark plus wordmark is the page title. No separate heading.
            FlowLayoutPanel brandRow = new FlowLayoutPanel();
            brandRow.AutoSize = true;
            brandRow.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            brandRow.WrapContents = false;
            brandRow.BackColor = Color.Transparent;
            brandRow.Margin = new Padding(0, 0, 0, 0);
            brandRow.Dock = DockStyle.Top;
            PictureBox brand = new PictureBox();
            brand.Size = new Size(40, 40);
            brand.Margin = new Padding(0, 0, 12, 0);
            brand.SizeMode = PictureBoxSizeMode.StretchImage;
            try
            {
                Icon ico = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location);
                if (ico != null) brand.Image = new Icon(ico, new Size(40, 40)).ToBitmap();
            }
            catch { }
            brandRow.Controls.Add(brand);
            Label word = Palette.MakeLabel("Handoff", 20, Palette.Ink, true);
            word.AutoSize = true;
            word.Margin = new Padding(0, 4, 0, 0);
            brandRow.Controls.Add(word);
            AddRow(brandRow);
            Para("The local-first desktop app. No admin rights needed: it installs for you only.");
            Para("The app itself is small. On first run, Setup downloads about 11.5 GB of local " +
                "models (Llama 3.1 8B, Llama Guard 3 8B, embeddings, Prompt Guard).");
            Para("Needs Windows 10/11 64-bit, about 15 GB free, WebView2 (already in Windows), " +
                "Node.js 24+, Python 3.12+ and Ollama. A GPU is optional. Missing pieces can " +
                "install themselves on the next page.");
        }

        private void StepLocation()
        {
            primaryBtn.Text = "Next >";
            Heading("Where should it live?");
            Para("Per-user install, no admin needed. App data stays in your profile either way.");
            TableLayoutPanel dirRow = new TableLayoutPanel();
            dirRow.AutoSize = true;
            dirRow.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            dirRow.GrowStyle = TableLayoutPanelGrowStyle.FixedSize;
            dirRow.BackColor = Color.Transparent;
            dirRow.Dock = DockStyle.Fill;
            dirRow.Margin = new Padding(0, SetupLayout.SubCardsGap, 0, 0);
            dirRow.ColumnCount = 2;
            dirRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            dirRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            dirRow.RowCount = 1;
            dirRow.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            dirBox = new TextBox();
            dirBox.Text = dir;
            dirBox.Font = Palette.Ui(9, FontStyle.Regular);
            dirBox.BackColor = Palette.Bg;
            dirBox.ForeColor = Palette.Ink;
            dirBox.BorderStyle = BorderStyle.FixedSingle;
            dirBox.Anchor = AnchorStyles.Left | AnchorStyles.Right;
            dirBox.Margin = new Padding(0, 8, 12, 0);
            dirBox.TextChanged += (s, e) => { dir = dirBox.Text; UpdateSpace(); };
            dirRow.Controls.Add(dirBox, 0, 0);
            Button browse = MakeButton("Browse...", false);
            browse.Anchor = AnchorStyles.Right;
            browse.Margin = new Padding(0);
            browse.Click += (s, e) =>
            {
                using (FolderBrowserDialog d = new FolderBrowserDialog())
                {
                    d.Description = "Choose the Handoff install folder";
                    d.SelectedPath = dirBox.Text;
                    if (d.ShowDialog() == DialogResult.OK) dirBox.Text = d.SelectedPath;
                }
            };
            dirRow.Controls.Add(browse, 1, 0);
            AddRow(dirRow);
            spaceLabel = Palette.MakeLabel("", 9, Palette.Green);
            spaceLabel.AutoSize = true;
            spaceLabel.Margin = new Padding(0, SetupLayout.ParaGap, 0, 0);
            AddRow(spaceLabel);
            TableLayoutPanel deskRow = new TableLayoutPanel();
            deskRow.AutoSize = true;
            deskRow.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            deskRow.GrowStyle = TableLayoutPanelGrowStyle.FixedSize;
            deskRow.BackColor = Color.Transparent;
            deskRow.Dock = DockStyle.Fill;
            deskRow.Margin = new Padding(0, SetupLayout.ParaGap, 0, 0);
            deskRow.ColumnCount = 2;
            deskRow.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            deskRow.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            deskRow.RowCount = 1;
            deskRow.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            deskToggle = new ToggleSwitch();
            deskToggle.IsOn = desktop;
            deskToggle.Margin = new Padding(0, 0, 0, 0);
            deskToggle.Toggled += (s, e) => { desktop = deskToggle.IsOn; };
            deskRow.Controls.Add(deskToggle, 0, 0);
            Label desk = Palette.MakeLabel("Desktop shortcut (Start menu shortcut is always added)", 9, Palette.Ink);
            desk.AutoSize = true;
            desk.Margin = new Padding(12, 3, 0, 0);
            deskRow.Controls.Add(desk, 1, 0);
            AddRow(deskRow);
            UpdateSpace();
        }

        private void UpdateSpace()
        {
            if (spaceLabel == null || spaceLabel.IsDisposed) return;
            long free = InstallEngine.FreeBytesFor(dir);
            if (free < 0)
            {
                spaceLabel.Text = "Free space: unknown on that drive.";
                spaceLabel.ForeColor = Palette.Mut;
            }
            else if (free < InstallEngine.RequiredFreeBytes)
            {
                spaceLabel.Text = "Free space: " + SetupLayout.FormatProgress(free, 0) + " (needs about 15 GB free).";
                spaceLabel.ForeColor = Palette.Red;
            }
            else
            {
                spaceLabel.Text = "Free space: " + SetupLayout.FormatProgress(free, 0) + ".";
                spaceLabel.ForeColor = Palette.Green;
            }
        }

        private static void CardMeta(PrereqId id, out string blurb, out char mono)
        {
            switch (id)
            {
                case PrereqId.WebView2: blurb = "Renders the app window"; mono = 'W'; break;
                case PrereqId.Node: blurb = "Runs the local engine"; mono = 'N'; break;
                case PrereqId.Python: blurb = "Runs safety screening"; mono = 'P'; break;
                default: blurb = "Runs the local AI models"; mono = 'O'; break;
            }
        }

        private static PrereqId IdFor(string name)
        {
            if (name.StartsWith("WebView2")) return PrereqId.WebView2;
            if (name.StartsWith("Node")) return PrereqId.Node;
            if (name.StartsWith("Python")) return PrereqId.Python;
            return PrereqId.Ollama;
        }

        private void StepComponents()
        {
            compHead = Heading("Components");
            // Subtitle gets its own row below the heading with room to wrap,
            // never clipped by it.
            compSub = Para(ComponentsSub);
            compSub.Margin = new Padding(0, SetupLayout.ParaGap, 0, SetupLayout.SubCardsGap);
            List<Prereq> rows = InstallEngine.CheckPrereqs();
            bool anyMissing = false;
            bool webMissing = false;
            for (int i = 0; i < rows.Count && i < 4; i++)
            {
                Prereq p = rows[i];
                PrereqId id = IdFor(p.Name);
                CardMeta(id, out string blurb, out char mono);
                ComponentCard card = new ComponentCard(id, p.Name, blurb, mono, p.Url);
                card.RetryClicked += (rid) => RetryOne(rid);
                card.Dock = DockStyle.Fill;
                cards.Add(card);
                AddRow(card);
                if (p.Ok) card.SetState(CardState.Found, p.Detail);
                else
                {
                    card.SetState(CardState.Missing, "");
                    anyMissing = true;
                    if (id == PrereqId.WebView2) webMissing = true;
                }
            }
            overallBar = new SlimBar();
            overallBar.Dock = DockStyle.Top;
            overallBar.Margin = new Padding(0, SetupLayout.ParaGap, 0, 0);
            overallBar.Fraction = 0;
            AddRow(overallBar);
            overallStatus = Palette.MakeLabel(anyMissing
                ? "Tick what to fetch, then Install components. Or install by hand first."
                : "Everything is already here. Carry on.", 9, Palette.Mut);
            overallStatus.AutoSize = true;
            overallStatus.Margin = new Padding(0, 8, 0, 0);
            AddRow(overallStatus);
            anywayLink = null;
            if (webMissing)
            {
                anywayLink = new LinkLabel();
                anywayLink.Text = "Continue without WebView2 (the app will not start)";
                anywayLink.Font = Palette.Ui(9, FontStyle.Regular);
                anywayLink.LinkColor = Palette.Mut;
                anywayLink.ActiveLinkColor = Palette.Mut;
                anywayLink.BackColor = Color.Transparent;
                anywayLink.AutoSize = true;
                anywayLink.Anchor = AnchorStyles.Right;
                anywayLink.TextAlign = ContentAlignment.TopRight;
                anywayLink.Margin = new Padding(0, 8, 0, 0);
                anywayLink.LinkClicked += (s, e) =>
                {
                    allowAnyway = true;
                    anywayLink.Enabled = false;
                    anywayLink.Text = "Continuing without WebView2";
                };
                AddRow(anywayLink);
            }
            page.Tag = webMissing;
            anyMissingAtRender = anyMissing;
            primaryBtn.Text = (anyMissing && !componentsReady) ? "Install components" : "Next >";
        }

        internal void DemoCardStates()
        {
            if (cards.Count < 4) return;
            cards[0].SetState(CardState.Found, "v24.18.0");
            cards[1].SetState(CardState.Installing, "");
            cards[1].SetProgress(0.45);
            cards[2].SetState(CardState.Failed, "");
            cards[3].SetState(CardState.Missing, "");
        }

        private ComponentCard FindCard(PrereqId id)
        {
            foreach (ComponentCard c in cards)
            {
                if (c.Id == id) return c;
            }
            return null;
        }

        private void SetPrimaryBusy(bool busy)
        {
            Ui(() =>
            {
                primaryBtn.Enabled = !busy;
                backBtn.Enabled = !busy && step > 0 && step < 3;
                cancelBtn.Enabled = !busy && step != 3;
            });
        }

        private void RunTargets(List<PrereqTarget> targets, Action onDone)
        {
            SetPrimaryBusy(true);
            spinTimer.Start();
            foreach (ComponentCard c in cards)
            {
                bool selected = false;
                foreach (PrereqTarget t in targets)
                {
                    if (t.Id == c.Id) selected = true;
                }
                if (selected) Ui(() => c.SetState(CardState.Installing, ""));
            }
            string logPath = SetupLog.NewPath();
            SetupLog.Append(logPath, "prereq install started");
            System.Threading.Tasks.Task.Run(() =>
            {
                DefaultPrereqIo io = new DefaultPrereqIo();
                List<PrereqInstaller.ItemResult> rs = PrereqInstaller.InstallMissing(
                    io, InstallEngine.DetectLive, targets,
                    (t) =>
                    {
                        ComponentCard c = FindCard(t.Id);
                        if (c == null) return true;
                        try
                        {
                            return (bool)Invoke(new Func<bool>(() => c.AutoSelected));
                        }
                        catch { return false; }
                    },
                    (msg) =>
                    {
                        SetupLog.Append(logPath, msg);
                        Ui(() => { if (overallStatus != null && !overallStatus.IsDisposed) overallStatus.Text = msg; });
                    },
                    Path.Combine(Path.GetTempPath(), "HandoffSetup-prereqs"),
                    (id, r, tot) => Ui(() =>
                    {
                        ComponentCard c = FindCard(id);
                        if (c == null || c.IsDisposed) return;
                        PrereqTarget tgt = null;
                        foreach (PrereqTarget t in targets)
                        {
                            if (t.Id == id) tgt = t;
                        }
                        if (tgt != null && overallStatus != null && !overallStatus.IsDisposed)
                        {
                            overallStatus.Text = "Downloading " + tgt.Name + "... " +
                                SetupLayout.FormatProgress(r, tot);
                        }
                        c.SetProgress(tot > 0 ? (double)r / tot : 0);
                    }));
                Ui(() =>
                {
                    spinTimer.Stop();
                    foreach (PrereqInstaller.ItemResult r in rs)
                    {
                        ComponentCard c = FindCard(r.Id);
                        if (c == null || c.IsDisposed) continue;
                        if (r.Outcome == "installed") c.SetState(CardState.Found, r.Detail);
                        else if (r.Outcome != "skipped") c.SetState(CardState.Failed, "");
                    }
                    int bad = 0;
                    foreach (PrereqInstaller.ItemResult r in rs)
                    {
                        if (r.Outcome != "skipped" && r.Outcome != "installed") bad++;
                    }
                    if (overallBar != null && !overallBar.IsDisposed) overallBar.Fraction = 1;
                    string doneMsg = bad == 0
                        ? "All selected components are ready."
                        : bad + " item(s) still need attention. Retry a card, or download it by hand." +
                          " Details in " + logPath;
                    SetupLog.Append(logPath, doneMsg);
                    if (overallStatus != null && !overallStatus.IsDisposed)
                    {
                        overallStatus.Text = doneMsg;
                    }
                    componentsReady = true;
                    primaryBtn.Text = "Next >";
                    SetPrimaryBusy(false);
                });
                if (onDone != null)
                {
                    try { onDone(); }
                    catch { }
                }
            });
        }

        private void RetryOne(PrereqId id)
        {
            List<PrereqTarget> targets;
            try
            {
                targets = PrereqUi.BuildTargets(new DefaultPrereqIo(), InstallEngine.DetectLive);
            }
            catch (Exception ex)
            {
                Ui(() => { if (overallStatus != null && !overallStatus.IsDisposed) overallStatus.Text = ex.Message; });
                return;
            }
            List<PrereqTarget> one = new List<PrereqTarget>();
            foreach (PrereqTarget t in targets)
            {
                if (t.Id == id) one.Add(t);
            }
            if (one.Count == 0) return;
            ComponentCard c = FindCard(id);
            if (c != null) Ui(() => c.SetState(CardState.Installing, ""));
            RunTargets(one, null);
        }

        private void Next()
        {
            if (step == 1)
            {
                long free = InstallEngine.FreeBytesFor(dir);
                if (free >= 0 && free < InstallEngine.RequiredFreeBytes)
                {
                    if (spaceLabel != null && !spaceLabel.IsDisposed)
                    {
                        spaceLabel.Text = "That drive has less than 15 GB free. Free some space or pick another folder.";
                        spaceLabel.ForeColor = Palette.Red;
                    }
                    return;
                }
                step = 2;
                ShowStep();
                return;
            }
            if (step == 2)
            {
                bool webMissing = page.Tag is bool && (bool)page.Tag;
                if (anyMissingAtRender && !componentsReady)
                {
                    List<PrereqTarget> targets;
                    try
                    {
                        targets = PrereqUi.BuildTargets(new DefaultPrereqIo(), InstallEngine.DetectLive);
                    }
                    catch (Exception ex)
                    {
                        if (overallStatus != null && !overallStatus.IsDisposed)
                            overallStatus.Text = "Could not reach the official download index: " + ex.Message;
                        return;
                    }
                    RunTargets(targets, null);
                    return;
                }
                if (webMissing && !allowAnyway &&
                    InstallEngine.DetectLive(PrereqId.WebView2) == null)
                {
                    if (overallStatus != null && !overallStatus.IsDisposed)
                    {
                        overallStatus.Text = "WebView2 is missing and the app cannot start without it.";
                        overallStatus.ForeColor = Palette.Red;
                    }
                    return;
                }
                step = 3;
                ShowStep();
                return;
            }
            if (step == 4)
            {
                if (startChecked)
                {
                    try { Process.Start(InstallEngine.InstalledExe(dir)); }
                    catch { }
                }
                Close();
                return;
            }
            step++;
            ShowStep();
        }

        private void StepInstalling()
        {
            primaryBtn.Text = "Install";
            primaryBtn.Enabled = false;
            Heading("Installing");
            Para("Copying files...");
            SlimBar bar = new SlimBar();
            bar.Dock = DockStyle.Top;
            bar.Margin = new Padding(0, SetupLayout.ParaGap, 0, 0);
            AddRow(bar);
            Label log = Palette.MakeLabel("", 9, Palette.Mut);
            log.AutoSize = true;
            log.Margin = new Padding(0, 8, 0, 0);
            AddRow(log);
            if (!installStarted)
            {
                installStarted = true;
                Shown += (s, e) => DoInstall(bar, log);
            }
            else
            {
                DoInstall(bar, log);
            }
        }

        private void DoInstall(SlimBar bar, Label log)
        {
            try
            {
                Directory.CreateDirectory(dir);
                InstallEngine.ExtractPayload(dir, (i, n) =>
                {
                    int pct = n == 0 ? 100 : (i * 100) / n;
                    Ui(() =>
                    {
                        if (!bar.IsDisposed) bar.Fraction = pct / 100.0;
                        if (!log.IsDisposed) log.Text = "Copying files... " + pct + "%";
                    });
                });
                InstallEngine.WriteShortcut(
                    Path.Combine(InstallEngine.StartMenuDir(), "Handoff.lnk"),
                    InstallEngine.InstalledExe(dir));
                if (desktop) InstallEngine.WriteShortcut(
                    InstallEngine.DesktopLink(), InstallEngine.InstalledExe(dir));
                InstallEngine.RegisterUninstall(dir, InstallEngine.DirSizeKb(dir));
                Ui(() =>
                {
                    if (!bar.IsDisposed) bar.Fraction = 1;
                    if (!log.IsDisposed) log.Text = "Done.";
                    step = 4;
                    ShowStep();
                });
            }
            catch (Exception ex)
            {
                Ui(() =>
                {
                    if (!log.IsDisposed) log.Text = "Install failed: " + ex.Message;
                });
            }
        }

        private void StepDone()
        {
            primaryBtn.Text = "Finish";
            backBtn.Enabled = false;
            Heading("You're ready");
            Para("Handoff is installed. First run opens Setup to download the local models " +
                "(about 11.5 GB). Nothing else leaves this PC.");
            FlowLayoutPanel launchRow = new FlowLayoutPanel();
            launchRow.AutoSize = true;
            launchRow.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            launchRow.WrapContents = false;
            launchRow.BackColor = Color.Transparent;
            launchRow.Dock = DockStyle.Top;
            launchRow.Margin = new Padding(0, 16, 0, 0);
            launchToggle = new ToggleSwitch();
            launchToggle.IsOn = startChecked;
            launchToggle.Margin = new Padding(0, 0, 0, 0);
            launchToggle.Toggled += (s, e) => { startChecked = launchToggle.IsOn; };
            launchRow.Controls.Add(launchToggle);
            Label launch = Palette.MakeLabel("Launch Handoff", 9, Palette.Ink);
            launch.AutoSize = true;
            launch.Margin = new Padding(12, 3, 0, 0);
            launchRow.Controls.Add(launch);
            AddRow(launchRow);
        }
    }

    internal static class ShotRunner
    {
        public static int Run(string dir)
        {
            try
            {
                Directory.CreateDirectory(dir);
                using (SetupForm f = new SetupForm(InstallEngine.DefaultDir(), true))
                {
                    f.CreateControl();
                    Snap(f, dir, "welcome");
                    f.ShowStepPublic(1);
                    Snap(f, dir, "location");
                    f.ShowStepPublic(2);
                    Snap(f, dir, "components");
                    f.DemoCardStates();
                    Snap(f, dir, "components-states");
                    f.ShowStepPublic(3);
                    Snap(f, dir, "installing");
                    f.ShowStepPublic(4);
                    Snap(f, dir, "done");
                }
                Console.WriteLine("shots: " + dir);
                return 0;
            }
            catch (Exception ex)
            {
                Console.WriteLine("shot unavailable: " + ex.GetType().Name + " " + ex.Message);
                return 2;
            }
        }

        private static void Snap(SetupForm f, string dir, string name)
        {
            f.Refresh();
            Application.DoEvents();
            using (System.Drawing.Bitmap bmp =
                new System.Drawing.Bitmap(f.ClientSize.Width, f.ClientSize.Height))
            {
                f.DrawToBitmap(bmp, new Rectangle(Point.Empty, bmp.Size));
                bmp.Save(Path.Combine(dir, name + ".png"),
                    System.Drawing.Imaging.ImageFormat.Png);
            }
        }
    }
}
