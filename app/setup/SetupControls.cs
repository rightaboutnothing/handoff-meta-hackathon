// Setup look and feel. Every colour, radius and font below is taken from
// the app stylesheet (styles.css :root, dark theme): bg #0B0D12, card
// #12161F, card2 #1A2130, line #232B3D, blue #0C6CFF, sky #50ADFF, ink
// #EDEFF4, mut #8B93A7, green #22C55E, amber #F59E0B, red #EF4444.
// SetupLayout is pure geometry (no window handles) so unit tests can prove
// the pages fit at 100%, 125% and 150% scaling without a display.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Windows.Forms;

namespace HandoffSetup
{
    internal static class Palette
    {
        public static readonly Color Bg = ColorTranslator.FromHtml("#0B0D12");
        public static readonly Color Card = ColorTranslator.FromHtml("#12161F");
        public static readonly Color Card2 = ColorTranslator.FromHtml("#1A2130");
        public static readonly Color Line = ColorTranslator.FromHtml("#232B3D");
        public static readonly Color Blue = ColorTranslator.FromHtml("#0C6CFF");
        public static readonly Color Sky = ColorTranslator.FromHtml("#50ADFF");
        public static readonly Color Ink = ColorTranslator.FromHtml("#EDEFF4");
        public static readonly Color Mut = ColorTranslator.FromHtml("#8B93A7");
        public static readonly Color Green = ColorTranslator.FromHtml("#22C55E");
        public static readonly Color Amber = ColorTranslator.FromHtml("#F59E0B");
        public static readonly Color Red = ColorTranslator.FromHtml("#EF4444");
        public static readonly Color GreenBg = Color.FromArgb(36, 34, 197, 94);
        public static readonly Color AmberBg = Color.FromArgb(36, 245, 158, 11);
        public static readonly Color BlueBg = Color.FromArgb(36, 12, 108, 255);
        public static readonly Color RedBg = Color.FromArgb(36, 239, 68, 68);
        public static Font Ui(double size, FontStyle style)
        {
            return new Font("Segoe UI", (float)size, style, GraphicsUnit.Point);
        }

        // Live scale factor for owner-drawn content: 1.0 at 96 DPI. Guarded
        // for headless runs (no handle yet) which always measure at 96.
        public static float ScaleOf(Control c)
        {
            try
            {
                if (c != null && c.IsHandleCreated && c.DeviceDpi > 0)
                    return c.DeviceDpi / 96f;
            }
            catch { }
            return 1f;
        }

        // The blue Handoff mark for taskbar, Alt+Tab and window chrome,
        // loaded from the embedded multi-size assets/handoff.ico (NOT the
        // exe-icon lookup, so it also resolves headless in tests).
        public static Icon AppIcon()
        {
            try
            {
                using (Stream s = Assembly.GetExecutingAssembly()
                    .GetManifestResourceStream("handoff.ico"))
                {
                    if (s != null) return new Icon(s);
                }
            }
            catch { }
            return null;
        }

        // Every label in setup comes from here, so no text can ever fall
        // back to another font family. Sizes are explicit per role.
        public static Label MakeLabel(string text, double sizePt, Color color, bool bold = false)
        {
            Label l = new Label();
            l.Text = text;
            l.Font = Ui(sizePt, bold ? FontStyle.Bold : FontStyle.Regular);
            l.ForeColor = color;
            l.AutoSize = false;
            return l;
        }

        // Real text metrics for the actual font and wrap width. Callers add
        // a few pixels so descenders never clip.
        public static Size MeasureLabel(string text, Font font, int maxWidth)
        {
            if (string.IsNullOrEmpty(text) || maxWidth <= 0)
                return new Size(Math.Max(0, maxWidth), 0);
            try
            {
                Size sz = TextRenderer.MeasureText(text, font,
                    new Size(maxWidth, int.MaxValue), TextFormatFlags.WordBreak);
                return new Size(sz.Width, sz.Height + 4);
            }
            catch
            {
                return new Size(maxWidth, font.Height * 2 + 4);
            }
        }
    }

    // Spacing contract for the auto-layout wizard (logical pixels; WinForms
    // scales Padding, Margin, MinimumSize and TLP rows with DeviceDpi, and
    // owner-drawn controls scale their own painting the same way). Pages
    // flow in TableLayoutPanels, so the unit tests prove fit and non-overlap
    // without a display.
    internal static class SetupLayout
    {
        public const int ClientW = 1000;
        public const int ClientH = 760;
        public const int MinW = 900;
        public const int MinH = 680;
        public const int OuterPad = 32;
        public const int ColMaxW = 760;
        public const int TitleStepsGap = 20;
        public const int StepsContentGap = 28;
        public const int BtnTopGap = 24;
        public const int BtnBottomGap = 24;
        public const int HeadSubGap = 12;
        public const int SubCardsGap = 24;
        public const int ParaGap = 12;
        public const int CardPad = 20;
        public const int CardGap = 14;
        public const int IconTextGap = 16;
        public const int IconBox = 40;
        public const int RowGap = 4;
        public const int PillPadX = 10;
        public const int PillPadY = 4;
        public const int BtnMinW = 120;
        public const int BtnH = 40;
        public const int BtnGap = 12;
        public const int StepsH = 56;
        public const int MinClearance = 16;

        // Client height that fits the whole Components stack with no
        // vertical scrollbar: measured content plus title bar, gaps, step
        // header, button bar and the 1 px window border top and bottom.
        public static int ComponentsWindowH(int contentH, int chromeH, int stepsH, int btnH)
        {
            return contentH + chromeH + TitleStepsGap + stepsH + StepsContentGap +
                BtnTopGap + btnH + BtnBottomGap + 2;
        }

        // Display-only version cleanup: "py Python 3.14" becomes "v3.14",
        // "v24.18.0" stays as-is, "found" becomes "".
        public static string FormatVersion(string detail)
        {
            if (string.IsNullOrEmpty(detail)) return "";
            Match m = Regex.Match(detail, @"v?(\d+(?:\.\d+)+)");
            if (!m.Success) return "";
            return "v" + m.Groups[1].Value;
        }

        public static string FormatProgress(long received, long total)
        {
            if (total <= 0) return Mb(received);
            return Mb(received) + " of " + Mb(total);
        }

        private static string Mb(long bytes)
        {
            double mb = bytes / (1024.0 * 1024.0);
            if (mb >= 1024) return (mb / 1024).ToString("0.0") + " GB";
            if (mb >= 10) return mb.ToString("0") + " MB";
            return mb.ToString("0.0") + " MB";
        }
    }

    // Scroll viewport for the wizard pages: identical to Panel except the
    // horizontal scrollbar is permanently off and the vertical one uses the
    // dark theme. Cards always fit the width, so the h-bar (and its white
    // strip) can never appear. Done with the HScroll master switch: the
    // public HorizontalScroll.Enabled flag does not stick, but this does.
    internal sealed class PagePanel : Panel
    {
        [System.Runtime.InteropServices.DllImport("uxtheme.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        private static extern int SetWindowTheme(IntPtr hWnd, string pszSubAppName, string pszSubIdList);

        public PagePanel()
        {
            HScroll = false;
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            try { SetWindowTheme(Handle, "DarkMode_Explorer", null); }
            catch { }
        }
    }

    internal class RoundedPanel : Panel
    {
        public int Radius = 14;
        public Color Border = Palette.Line;
        public RoundedPanel()
        {
            BackColor = Palette.Card;
            DoubleBuffered = true;
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle r = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath p = Rounded(Radius, r))
            using (SolidBrush b = new SolidBrush(BackColor))
            using (Pen pen = new Pen(Border, 1))
            {
                e.Graphics.FillPath(b, p);
                e.Graphics.DrawPath(pen, p);
            }
        }
        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            try
            {
                using (GraphicsPath p = Rounded(Radius, new Rectangle(0, 0, Width, Height)))
                {
                    Region = new Region(p);
                }
            }
            catch { }
        }
        internal static GraphicsPath Rounded(int radius, Rectangle r)
        {
            int d = Math.Max(2, radius * 2);
            GraphicsPath p = new GraphicsPath();
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }
    }

    internal enum PillKind { Ok, Warn, Info, Bad, Neutral }

    internal enum CardState { Found, Missing, Installing, Failed }

    internal static class CardStates
    {
        public static string PillText(CardState s)
        {
            switch (s)
            {
                case CardState.Found: return "Installed";
                case CardState.Missing: return "Missing";
                case CardState.Installing: return "Installing...";
                default: return "Failed";
            }
        }
        public static PillKind PillKindFor(CardState s)
        {
            switch (s)
            {
                case CardState.Found: return PillKind.Ok;
                case CardState.Missing: return PillKind.Warn;
                case CardState.Installing: return PillKind.Info;
                default: return PillKind.Bad;
            }
        }
    }

    internal sealed class Pill : Control
    {
        private PillKind kind = PillKind.Neutral;
        public PillKind Kind
        {
            get { return kind; }
            set { kind = value; Invalidate(); }
        }
        public Pill()
        {
            Font = Palette.Ui(8, FontStyle.Bold);
            AutoSize = true;
            SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint |
                ControlStyles.AllPaintingInWmPaint | ControlStyles.ResizeRedraw, true);
        }
        private void Colors(out Color bg, out Color fg)
        {
            switch (kind)
            {
                case PillKind.Ok: bg = Palette.GreenBg; fg = Palette.Green; break;
                case PillKind.Warn: bg = Palette.AmberBg; fg = Palette.Amber; break;
                case PillKind.Info: bg = Palette.BlueBg; fg = Palette.Sky; break;
                case PillKind.Bad: bg = Palette.RedBg; fg = Palette.Red; break;
                default: bg = Palette.Card2; fg = Palette.Mut; break;
            }
        }
        // TextRenderer (logical units, DPI-consistent) instead of
        // Graphics.MeasureString (device pixels): the old mix measured a
        // device-pixel width into logical bounds, which pushed wide pills
        // left until their text clipped at real DPI. Padding follows the
        // spacing contract: 10 px horizontal, 4 px vertical per side.
        public override Size GetPreferredSize(Size proposed)
        {
            try
            {
                Size s = TextRenderer.MeasureText(Text ?? "", Font,
                    new Size(int.MaxValue, int.MaxValue), TextFormatFlags.SingleLine);
                return new Size(s.Width + SetupLayout.PillPadX * 2,
                    s.Height + SetupLayout.PillPadY * 2);
            }
            catch
            {
                return new Size(108, 22);
            }
        }
        public void Fit()
        {
            try
            {
                Size = GetPreferredSize(Size.Empty);
            }
            catch
            {
                Size = new Size(108, 22);
            }
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            e.Graphics.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
            Colors(out Color bg, out Color fg);
            Rectangle r = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath p = RoundedPanel.Rounded(Height / 2, r))
            using (SolidBrush b = new SolidBrush(bg))
            {
                e.Graphics.FillPath(b, p);
            }
            using (SolidBrush t = new SolidBrush(fg))
            {
                StringFormat f = new StringFormat();
                f.Alignment = StringAlignment.Center;
                f.LineAlignment = StringAlignment.Center;
                e.Graphics.DrawString(Text, Font, t, ClientRectangle, f);
            }
        }
    }

    internal sealed class ToggleSwitch : Control
    {
        private bool isOn = true;
        public bool IsOn
        {
            get { return isOn; }
            set { isOn = value; Invalidate(); }
        }
        public event EventHandler Toggled;
        public ToggleSwitch()
        {
            Size = new Size(36, 20);
            TabStop = true;
            SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint |
                ControlStyles.AllPaintingInWmPaint | ControlStyles.ResizeRedraw |
                ControlStyles.Selectable, true);
        }
        protected override void OnClick(EventArgs e)
        {
            base.OnClick(e);
            IsOn = !IsOn;
            if (Toggled != null) Toggled(this, EventArgs.Empty);
        }
        protected override void OnKeyDown(KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Space) { OnClick(e); e.Handled = true; }
            base.OnKeyDown(e);
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            e.Graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
            Color track = IsOn ? Palette.Blue : ColorTranslator.FromHtml("#3B4356");
            Rectangle r = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath p = RoundedPanel.Rounded(Height / 2, r))
            using (SolidBrush b = new SolidBrush(track))
            {
                e.Graphics.FillPath(b, p);
            }
            // Logical geometry is a 36x20 pill with a 16 px knob inset
            // 2 px; everything scales from the live size so any DPI stays
            // proportional and the knob stays centred in its track.
            double s = Width / 36.0;
            int knob = Math.Max(1, (int)Math.Round(16 * s));
            int inset = Math.Max(0, (int)Math.Round(2 * s));
            int x = IsOn ? Width - knob - inset : inset;
            int y = (Height - knob) / 2;
            using (SolidBrush k = new SolidBrush(Color.White))
            {
                e.Graphics.FillEllipse(k, x, y, knob, knob);
            }
            if (Focused)
            {
                int f = Math.Max(1, (int)Math.Round(2 * s));
                using (Pen pen = new Pen(Palette.Sky, Math.Max(1, (int)Math.Round(s))))
                {
                    e.Graphics.DrawPath(pen, RoundedPanel.Rounded(Height / 2,
                        new Rectangle(f, f, Width - 2 * f - 1, Height - 2 * f - 1)));
                }
            }
        }
    }

    // Monogram tile for a component card: fixed 40x40 logical px with
    // rounded 8 px corners, the letter drawn with TextRenderer centred
    // both ways (NoPadding), so no glyph edge clips at any DPI. The grid
    // row span aligns the tile top with the card title top.
    internal sealed class MonogramTile : Control
    {
        private char glyph = ' ';
        public char Glyph
        {
            get { return glyph; }
            set { glyph = value; Invalidate(); }
        }
        public MonogramTile(char mono)
        {
            glyph = mono;
            Size = new Size(SetupLayout.IconBox, SetupLayout.IconBox);
            Font = Palette.Ui(14, FontStyle.Bold);
            ForeColor = Palette.Sky;
            // A plain owner-painted control rejects the translucent
            // BlueBg the old label tolerated, so bake the same wash as an
            // opaque blend over the card colour: identical pixels, no
            // transparent BackColor exception at any DPI.
            BackColor = TileBg();
            TabStop = false;
            SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint |
                ControlStyles.AllPaintingInWmPaint | ControlStyles.ResizeRedraw, true);
        }
        private static Color TileBg()
        {
            Color over = Palette.Card;
            int a = Palette.BlueBg.A;
            return Color.FromArgb(
                (Palette.BlueBg.R * a + over.R * (255 - a)) / 255,
                (Palette.BlueBg.G * a + over.G * (255 - a)) / 255,
                (Palette.BlueBg.B * a + over.B * (255 - a)) / 255);
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            e.Graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
            double s = Height / (double)SetupLayout.IconBox;
            int radius = Math.Max(1, (int)Math.Round(8 * s));
            using (GraphicsPath p = RoundedPanel.Rounded(radius,
                new Rectangle(0, 0, Width - 1, Height - 1)))
            using (SolidBrush b = new SolidBrush(BackColor))
            {
                e.Graphics.FillPath(b, p);
            }
            TextRenderer.DrawText(e.Graphics, glyph.ToString(), Font,
                new Rectangle(0, 0, Width, Height), ForeColor,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter |
                TextFormatFlags.NoPadding | TextFormatFlags.SingleLine);
        }
    }

    // Step tracker across the top, in the app's dots-and-line style: done
    // steps green with a check, the current step filled blue, the rest
    // outlined grey with muted labels.
    internal sealed class StepHeader : Control
    {
        private readonly string[] steps = new string[]
            { "Welcome", "Location", "Components", "Installing", "Done" };
        private int current;
        private double uiScale;
        public int Current
        {
            get { return current; }
            set { current = value; Invalidate(); }
        }
        public int Count { get { return steps.Length; } }
        // 0 follows the live DPI; headless tests set an explicit factor to
        // simulate a monitor scale (see SetupForm.RescalePage).
        internal double UiScale
        {
            get { return uiScale > 0 ? uiScale : Palette.ScaleOf(this); }
            set { uiScale = value; Invalidate(); }
        }
        public StepHeader()
        {
            SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint |
                ControlStyles.AllPaintingInWmPaint | ControlStyles.ResizeRedraw, true);
        }
        public override Size GetPreferredSize(Size proposed)
        {
            float sc = (float)UiScale;
            if (sc <= 0) sc = 1f;
            return new Size(0, (int)Math.Ceiling(SetupLayout.StepsH * sc));
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            // Every coordinate scales with the DPI factor: fixed pixels here
            // used to paint a 96-DPI tracker in the corner of a scaled box.
            float sc = (float)UiScale;
            if (sc <= 0) sc = 1f;
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            e.Graphics.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
            int n = steps.Length;
            float[] cx = new float[n];
            for (int i = 0; i < n; i++)
            {
                cx[i] = (Width * (i + 0.5f)) / n;
            }
            using (Pen line = new Pen(Palette.Line, 2 * sc))
            {
                e.Graphics.DrawLine(line, cx[0], 13 * sc, cx[n - 1], 13 * sc);
            }
            for (int i = 0; i < n; i++)
            {
                bool done = i < current;
                bool now = i == current;
                Color fill = done ? Palette.Green : now ? Palette.Blue : Palette.Bg;
                Color ring = done ? Palette.Green : now ? Palette.Blue : Palette.Mut;
                int d = (int)Math.Ceiling(22 * sc);
                Rectangle dot = new Rectangle((int)cx[i] - d / 2, (int)Math.Ceiling(2 * sc), d, d);
                using (GraphicsPath p = RoundedPanel.Rounded(d / 2, dot))
                using (SolidBrush b = new SolidBrush(fill))
                using (Pen pen = new Pen(ring, 2 * sc))
                {
                    e.Graphics.FillPath(b, p);
                    e.Graphics.DrawPath(pen, p);
                }
                if (done)
                {
                    using (SolidBrush t = new SolidBrush(Palette.Bg))
                    using (Font f = Palette.Ui(10, FontStyle.Bold))
                    {
                        StringFormat sf = new StringFormat();
                        sf.Alignment = StringAlignment.Center;
                        sf.LineAlignment = StringAlignment.Center;
                        e.Graphics.DrawString("✓", f, t, dot, sf);
                    }
                }
                Color lc = now ? Palette.Ink : done ? Palette.Green : Palette.Mut;
                using (SolidBrush t = new SolidBrush(lc))
                using (Font f = Palette.Ui(8, now ? FontStyle.Bold : FontStyle.Regular))
                {
                    StringFormat sf = new StringFormat();
                    sf.Alignment = StringAlignment.Center;
                    e.Graphics.DrawString(steps[i], f, t, cx[i], 30 * sc, sf);
                }
            }
        }
    }

    internal sealed class SlimBar : Control
    {
        private double fraction;
        public double Fraction
        {
            get { return fraction; }
            set
            {
                fraction = Math.Max(0, Math.Min(1, value));
                Invalidate();
            }
        }
        public SlimBar()
        {
            Size = new Size(200, 8);
            SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint |
                ControlStyles.AllPaintingInWmPaint, true);
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle r = new Rectangle(0, 0, Width - 1, Height - 1);
            using (GraphicsPath p = RoundedPanel.Rounded(Height / 2, r))
            using (SolidBrush bg = new SolidBrush(Palette.Card2))
            {
                e.Graphics.FillPath(bg, p);
            }
            int w = (int)(Width * fraction);
            if (w > 2)
            {
                using (GraphicsPath p = RoundedPanel.Rounded(Height / 2, new Rectangle(0, 0, w, Height - 1)))
                using (SolidBrush b = new SolidBrush(Palette.Blue))
                {
                    e.Graphics.FillPath(b, p);
                }
            }
        }
    }

    // One prerequisite as a card: monogram icon, name, blurb, status pill,
    // and a second row that swaps between the auto-install toggle, the
    // install progress bar, and the retry link. An AutoSize TableLayoutPanel
    // (icon AutoSize, text Percent 100, pill AutoSize) so rows measure from
    // the real fonts at any DPI: no hand positioning, nothing clips.
    internal sealed class ComponentCard : TableLayoutPanel
    {
        public PrereqId Id { get; private set; }
        private readonly Pill pill = new Pill();
        private readonly ToggleSwitch toggle = new ToggleSwitch();
        private readonly Label toggleLabel = Palette.MakeLabel("", 9, Palette.Mut, false);
        private readonly LinkLabel manual = new LinkLabel();
        private readonly LinkLabel retry = new LinkLabel();
        private readonly SlimBar bar = new SlimBar();
        private readonly MonogramTile icon;
        private readonly FlowLayoutPanel row2flow = new FlowLayoutPanel();
        private CardState state = CardState.Missing;
        public event Action<PrereqId> RetryClicked;
        public bool AutoSelected { get { return toggle.IsOn; } }
        internal Rectangle NameBox { get { return name.Bounds; } }
        internal Rectangle DescBox { get { return desc.Bounds; } }
        internal Rectangle ToggleCtlBox { get { return toggle.Bounds; } }
        internal Rectangle ToggleLabelBox { get { return toggleLabel.Bounds; } }
        internal Rectangle MonoBox { get { return icon.Bounds; } }
        internal Font MonoFont { get { return icon.Font; } }
        internal string MonoGlyph { get { return icon.Glyph.ToString(); } }
        internal Rectangle PillBox { get { return pill.Bounds; } }
        internal Rectangle LinkBox { get { return manual.Bounds; } }
        internal Rectangle BarBox { get { return bar.Bounds; } }
        internal string PillTextNow { get { return pill.Text; } }
        // Test hook: names the first text control whose font family is not
        // Segoe UI, or "" when every label, pill and link matches the app.
        internal string FirstNonSegoeUi()
        {
            foreach (Control c in new Control[] { name, desc, toggleLabel, manual, retry, pill })
            {
                try
                {
                    if (c.Font == null || c.Font.Name != "Segoe UI") return c.GetType().Name;
                }
                catch { return c.GetType().Name; }
            }
            return "";
        }

        private readonly Label name = Palette.MakeLabel("", 10, Palette.Ink, true);
        private readonly Label desc = Palette.MakeLabel("", 9, Palette.Mut, false);

        public ComponentCard(PrereqId id, string title, string blurb, char mono, string manualUrl)
        {
            Id = id;
            BackColor = Palette.Card;
            AutoSize = true;
            AutoSizeMode = AutoSizeMode.GrowAndShrink;
            GrowStyle = TableLayoutPanelGrowStyle.FixedSize;
            Padding = new Padding(SetupLayout.CardPad);
            Margin = new Padding(0, 0, 0, SetupLayout.CardGap);
            ColumnCount = 3;
            ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100f));
            ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
            RowCount = 3;
            RowStyles.Add(new RowStyle(SizeType.AutoSize));
            RowStyles.Add(new RowStyle(SizeType.AutoSize));
            RowStyles.Add(new RowStyle(SizeType.AutoSize));
            icon = new MonogramTile(mono);
            icon.Margin = new Padding(0, 0, SetupLayout.IconTextGap, 0);
            Controls.Add(icon, 0, 0);
            SetRowSpan(icon, 3);
            name.Text = title;
            name.Font = Palette.Ui(10, FontStyle.Bold);
            name.ForeColor = Palette.Ink;
            name.AutoSize = true;
            name.Margin = new Padding(0, 0, 0, 0);
            Controls.Add(name, 1, 0);
            desc.Text = blurb;
            desc.Font = Palette.Ui(9, FontStyle.Regular);
            desc.ForeColor = Palette.Mut;
            desc.AutoSize = true;
            desc.Margin = new Padding(0, SetupLayout.RowGap, 0, 0);
            Controls.Add(desc, 1, 1);
            pill.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            pill.Margin = new Padding(12, 0, 0, 0);
            Controls.Add(pill, 2, 0);
            row2flow.AutoSize = true;
            row2flow.AutoSizeMode = AutoSizeMode.GrowAndShrink;
            row2flow.WrapContents = false;
            row2flow.BackColor = Color.Transparent;
            row2flow.Dock = DockStyle.Top;
            row2flow.Margin = new Padding(0, SetupLayout.RowGap, 0, 0);
            toggle.Margin = new Padding(0, 0, 0, 0);
            row2flow.Controls.Add(toggle);
            toggleLabel.Text = "Install automatically";
            toggleLabel.Font = Palette.Ui(9, FontStyle.Regular);
            toggleLabel.ForeColor = Palette.Mut;
            toggleLabel.AutoSize = true;
            toggleLabel.Margin = new Padding(10, 0, 0, 0);
            row2flow.Controls.Add(toggleLabel);
            row2flow.Layout += (s, e) => CenterToggleRow();
            toggle.SizeChanged += (s, e) => CenterToggleRow();
            toggleLabel.SizeChanged += (s, e) => CenterToggleRow();
            Controls.Add(row2flow, 1, 2);
            bar.Visible = false;
            bar.Dock = DockStyle.Top;
            bar.Margin = new Padding(0, 8, 0, 8);
            Controls.Add(bar, 1, 2);
            retry.Text = "Retry";
            retry.Font = Palette.Ui(9, FontStyle.Bold);
            retry.LinkColor = Palette.Sky;
            retry.ActiveLinkColor = Palette.Sky;
            retry.BackColor = Color.Transparent;
            retry.AutoSize = true;
            retry.Visible = false;
            retry.Anchor = AnchorStyles.Left;
            retry.Margin = new Padding(2, 3, 0, 0);
            retry.LinkClicked += (s, e) => { if (RetryClicked != null) RetryClicked(Id); };
            Controls.Add(retry, 1, 2);
            manual.Text = "Download manually";
            manual.Font = Palette.Ui(9, FontStyle.Regular);
            manual.LinkColor = Palette.Sky;
            manual.ActiveLinkColor = Palette.Sky;
            manual.BackColor = Color.Transparent;
            manual.AutoSize = true;
            manual.Anchor = AnchorStyles.Right;
            manual.Margin = new Padding(0, 3, 0, 0);
            manual.Tag = manualUrl;
            manual.LinkClicked += (s, e) =>
            {
                try { Process.Start((string)((LinkLabel)s).Tag); }
                catch { }
            };
            Controls.Add(manual, 2, 2);
            SetState(CardState.Missing, "");
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            try
            {
                using (GraphicsPath p = RoundedPanel.Rounded(14,
                    new Rectangle(0, 0, Width, Height)))
                {
                    Region = new Region(p);
                }
            }
            catch { }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            try
            {
                using (Pen pen = new Pen(Palette.Line, 1))
                {
                    e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                    e.Graphics.DrawPath(pen, RoundedPanel.Rounded(14,
                        new Rectangle(0, 0, Width - 1, Height - 1)));
                }
            }
            catch { }
        }

        public void SetState(CardState s, string detail)
        {
            state = s;
            if (s == CardState.Found)
            {
                string v = SetupLayout.FormatVersion(detail);
                pill.Text = string.IsNullOrEmpty(v) ? "Installed" : "Installed " + v;
            }
            else
            {
                pill.Text = CardStates.PillText(s);
            }
            pill.Kind = CardStates.PillKindFor(s);
            pill.Fit();
            bool missing = s == CardState.Missing;
            toggle.Visible = missing;
            toggleLabel.Visible = missing;
            row2flow.Visible = missing;
            manual.Visible = missing || s == CardState.Failed;
            bar.Visible = s == CardState.Installing;
            retry.Visible = s == CardState.Failed;
        }

        // Test hook for the headless DPI simulation (see
        // SetupForm.RescalePage): the icon glyph keeps a fixed point size
        // while this box must grow with the simulated scale, exactly like
        // WinForms auto-scaling grows it at real DPI.
        internal void ScaleIconForTest(double s)
        {
            try
            {
                int box = Math.Max(12, (int)Math.Round(SetupLayout.IconBox * s));
                icon.Size = new Size(box, box);
            }
            catch { }
        }

        // The toggle (fixed 36x20 logical) and its label (autosized text)
        // share one vertical centre: margins absorb the height difference
        // so neither sits high at any DPI. Guarded so an identical margin
        // never re-triggers layout: this converges within the passes the
        // flow layout already runs.
        private void CenterToggleRow()
        {
            try
            {
                int tm = Math.Max(0, (toggleLabel.Height - toggle.Height + 1) / 2);
                int lm = Math.Max(0, (toggle.Height - toggleLabel.Height + 1) / 2);
                if (toggle.Margin.Top != tm)
                    toggle.Margin = new Padding(0, tm, 0, 0);
                if (toggleLabel.Margin.Left != 10 || toggleLabel.Margin.Top != lm)
                    toggleLabel.Margin = new Padding(10, lm, 0, 0);
            }
            catch { }
        }

        // Test hook: run the toggle-row centring plus the flow layout
        // until margins converge, so a headless read sees the settled
        // row without showing the form.
        internal void SettleToggleRowForTest()
        {
            try
            {
                for (int k = 0; k < 4; k++)
                {
                    CenterToggleRow();
                    row2flow.PerformLayout();
                }
                CenterToggleRow();
            }
            catch { }
        }

        public void SetProgress(double frac)
        {
            bar.Fraction = frac;
        }

        public void TickSpin(int tick)
        {
            if (state == CardState.Installing)
            {
                pill.Text = "Installing" + new string('.', 1 + (tick % 3));
            }
        }
    }
}
