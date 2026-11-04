// Prerequisite installer unit tests. Fully mocked: no network, no real
// installs, no registry. A failing test prints FAIL and the process exits
// non-zero. Build and run offline with:
//   MSBuild setup\tests\SetupTests.csproj /p:Configuration=Release /verbosity:minimal
//   setup\tests\bin\Release\SetupTests.exe
using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Windows.Forms;

namespace HandoffSetup
{
    internal sealed class FakeIo : IPrereqIo
    {
        public readonly Dictionary<string, byte[]> Bytes = new Dictionary<string, byte[]>();
        public readonly Dictionary<string, string> Text = new Dictionary<string, string>();
        public readonly Dictionary<string, string> Publishers = new Dictionary<string, string>();
        public readonly Dictionary<string, int> ExitByExe = new Dictionary<string, int>();
        public readonly List<string> Downloaded = new List<string>();
        public readonly List<string> Ran = new List<string>();
        public readonly Dictionary<string, Exception> Throw = new Dictionary<string, Exception>();

        public byte[] Download(string url)
        {
            return Download(url, null);
        }

        public byte[] Download(string url, Action<long, long> progress)
        {
            Downloaded.Add(url);
            Exception ex;
            if (Throw.TryGetValue(url, out ex)) throw ex;
            byte[] b;
            if (!Bytes.TryGetValue(url, out b)) throw new WebExceptionShim("mock offline: " + url);
            try { if (progress != null) progress(b.Length / 2, b.Length); }
            catch { }
            return b;
        }

        public string DownloadText(string url)
        {
            Downloaded.Add(url);
            string t;
            if (Text.TryGetValue(url, out t)) return t;
            throw new WebExceptionShim("mock offline: " + url);
        }

        public string PublisherOf(string file)
        {
            string s;
            if (Publishers.TryGetValue(Path.GetFileName(file), out s)) return s;
            return null;
        }

        public int Run(string exe, string args)
        {
            Ran.Add(exe + " " + args);
            int code;
            if (ExitByExe.TryGetValue(exe, out code)) return code;
            if (ExitByExe.TryGetValue(Path.GetFileName(exe), out code)) return code;
            return 0;
        }
    }

    internal sealed class WebExceptionShim : Exception
    {
        public WebExceptionShim(string message) : base(message) { }
    }

    internal static class Tests
    {
        private static int failures;
        private static string work;

        // The exact strings the Components page renders, so the measurement
        // tests prove the real text fits instead of a placeholder.
        private static readonly string[] CardTitles = new string[]
            { "WebView2 runtime", "Node.js 24+", "Python 3.12+", "Ollama" };
        private static readonly string[] CardBlurbs = new string[]
            { "Renders the app window", "Runs the local engine",
              "Runs safety screening", "Runs the local AI models" };
        private const string ToggleText = "Install automatically";
        private const string SubText =
            "Handoff needs these on the PC. Found items are skipped, always.";
        private const string FootText =
            "Tick what to fetch, then Install components. Or install by hand first.";

        private static void Check(bool cond, string name, string extra)
        {
            if (cond) Console.WriteLine("PASS " + name);
            else
            {
                Console.WriteLine("FAIL " + name + (extra == null ? "" : " :: " + extra));
                failures++;
            }
        }

        private static Dictionary<PrereqId, string> Detected(params object[] pairs)
        {
            Dictionary<PrereqId, string> d = new Dictionary<PrereqId, string>();
            for (int i = 0; i + 1 < pairs.Length; i += 2)
            {
                if (pairs[i + 1] != null) d[(PrereqId)pairs[i]] = (string)pairs[i + 1];
            }
            return d;
        }

        private static Func<PrereqId, string> DetectFn(Dictionary<PrereqId, string> d)
        {
            return (id) => { string v; return d.TryGetValue(id, out v) ? v : null; };
        }

        private static string IndexJson(params string[] specs)
        {
            // specs: "24.11.0:Jod", "22.9.0:" (empty lts = false)
            StringBuilder sb = new StringBuilder("[");
            bool first = true;
            foreach (string s in specs)
            {
                string[] bits = s.Split(':');
                if (!first) sb.Append(",");
                first = false;
                sb.Append("{\"version\":\"v").Append(bits[0]).Append("\",\"date\":\"2026-01-01\",");
                sb.Append("\"lts\":").Append(bits.Length > 1 && bits[1] != "" ? "\"" + bits[1] + "\"" : "false").Append("}");
            }
            sb.Append("]");
            return sb.ToString();
        }

        private static string ShaOf(byte[] b)
        {
            using (SHA256 s = SHA256.Create())
            {
                byte[] h = s.ComputeHash(b);
                StringBuilder sb = new StringBuilder();
                foreach (byte x in h) sb.Append(x.ToString("x2"));
                return sb.ToString();
            }
        }

        private static string WorkRoot()
        {
            // Prefer the system temp dir, but fall back to the repo scratch
            // dir when temp is not writable (for example sandboxed runs).
            try
            {
                string probe = Path.Combine(Path.GetTempPath(), "HandoffSetupTests-probe");
                Directory.CreateDirectory(probe);
                Directory.Delete(probe);
                return Path.GetTempPath();
            }
            catch { }
            string local = Path.Combine(Directory.GetCurrentDirectory(), ".tmp");
            Directory.CreateDirectory(local);
            return local + Path.DirectorySeparatorChar;
        }

        [STAThread]
        private static int Main()
        {
            work = Path.Combine(WorkRoot(), "HandoffSetupTests-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(work);
            try
            {
                FoundSkipsEverything();
                MissingInstallsEndToEnd();
                BadSignatureRefusesToRun();
                ShaMismatchRefusesToRun();
                FailedInstallReportsRetryThenSucceeds();
                AlreadyNewerVersionIsNeverTouched();
                UntickedItemIsSkipped();
                StillMissingAfterRunIsFailure();
                NonHttpsDownloadIsRefused();
                PublisherMatchingRules();
                NodeResolvesNewestSuitableLts();
                ProgressEventsFireWithoutChangingOutcomes();
                StalledAndTimedOutRunsFailCleanly();
                CloudKeyStore();
                PythonDetectRules();
                PagesLayoutAtAllDpi();
                WindowMathHolds();
                MinWindowStillOrdersContent();
                UninstallDialogHolds();
                RealCardsCoverText();
                MonoToggleAtAllDpi();
                ComponentsPageStacksWithoutClipping();
                FontsStaySegoeUi();
                CardStatesRender();
                FormatProgressReads();
                FormatVersionReads();
                RealCardsMatchSpec();
            }
            finally { try { Directory.Delete(work, true); } catch { } }
            Console.WriteLine(failures == 0 ? "ALL_GREEN" : "FAILURES: " + failures);
            return failures == 0 ? 0 : 1;
        }

        private static void FoundSkipsEverything()
        {
            FakeIo io = new FakeIo();
            Dictionary<PrereqId, string> d = Detected(
                PrereqId.WebView2, "120.0.0.0", PrereqId.Node, "v24.1.0",
                PrereqId.Python, "py 3.12.1", PrereqId.Ollama, "0.1.0");
            List<PrereqTarget> targets = PrereqUi.BuildTargets(io, DetectFn(d));
            List<PrereqInstaller.ItemResult> rs = PrereqInstaller.InstallMissing(
                io, DetectFn(d), targets, (t) => true, (s) => { }, work);
            bool allSkipped = true;
            foreach (PrereqInstaller.ItemResult r in rs)
            {
                if (r.Outcome != "skipped") allSkipped = false;
            }
            Check(allSkipped && rs.Count == 4, "found-skips",
                "outcomes=" + string.Join(",", rs.ConvertAll((r) => r.Outcome)));
            Check(io.Ran.Count == 0, "found-never-runs", "ran=" + io.Ran.Count);
            bool msi = false;
            foreach (string u in io.Downloaded) { if (u.EndsWith(".msi")) msi = true; }
            Check(!msi, "found-never-downloads-installers", string.Join(",", io.Downloaded.ToArray()));
        }

        private static void MissingInstallsEndToEnd()
        {
            FakeIo io = new FakeIo();
            io.Text[PrereqInstaller.NodeIndexUrl] = IndexJson("24.11.0:Jod", "22.9.0:", "25.0.0:Future");
            Dictionary<PrereqId, string> d = Detected();
            List<PrereqTarget> targets = PrereqUi.BuildTargets(io, DetectFn(d));
            foreach (PrereqTarget t in targets)
            {
                if (t.Id == PrereqId.Node)
                {
                    byte[] msi = Encoding.UTF8.GetBytes("fake-msi-bytes");
                    io.Bytes[t.DownloadUrl] = msi;
                    io.Text[t.ChecksumUrl] = ShaOf(msi) + "  " + t.FileName + "\n";
                    io.Publishers[t.FileName] = "CN=OpenJS Foundation, O=OpenJS Foundation";
                }
                else
                {
                    io.Bytes[t.DownloadUrl] = Encoding.UTF8.GetBytes("fake-" + t.FileName);
                    io.Publishers[t.FileName] = t.Id == PrereqId.WebView2 ? "CN=Microsoft Corporation"
                        : t.Id == PrereqId.Python ? "CN=Python Software Foundation" : "CN=Ollama Inc";
                }
            }
            // Simulate the machine gaining each component once its installer runs.
            Dictionary<PrereqId, string> after = Detected();
            Func<PrereqId, string> detect = (id) =>
            {
                string v;
                if (after.TryGetValue(id, out v)) return v;
                return null;
            };
            List<PrereqInstaller.ItemResult> rs = PrereqInstaller.InstallMissing(
                io, detect, targets, (t) => true, (s) => { }, work);
            // First pass: runs happened but re-detect still null -> install_failed.
            Check(rs.Count == 4 && io.Ran.Count == 4, "missing-runs-each-once",
                "ran=" + io.Ran.Count);
            // Now pretend the installs landed and retry the failed ones.
            foreach (PrereqInstaller.ItemResult r in rs)
            {
                if (r.Outcome == "install_failed") after[r.Id] = "new";
            }
            List<PrereqTarget> retry = new List<PrereqTarget>();
            foreach (PrereqInstaller.ItemResult r in rs)
            {
                if (r.Outcome == "install_failed")
                {
                    foreach (PrereqTarget t in targets)
                    {
                        if (t.Id == r.Id) retry.Add(t);
                    }
                }
            }
            // Mark them detected so retry short-circuits to skipped (already fixed),
            // proving retry converges instead of looping forever.
            List<PrereqInstaller.ItemResult> rs2 = PrereqInstaller.InstallMissing(
                io, detect, retry, (t) => true, (s) => { }, work);
            bool ok = true;
            foreach (PrereqInstaller.ItemResult r in rs2)
            {
                if (r.Outcome != "skipped") ok = false;
            }
            Check(ok, "retry-converges", "outcomes=" + string.Join(",", rs2.ConvertAll((r) => r.Outcome)));
            bool silent = true;
            foreach (string cmd in io.Ran)
            {
                if (!(cmd.Contains("/SILENT") || cmd.Contains("/qn") ||
                    cmd.Contains("/quiet") || cmd.Contains("/silent"))) silent = false;
            }
            Check(silent, "runs-are-silent", string.Join(" | ", io.Ran.ToArray()));
            bool official = true;
            foreach (string u in io.Downloaded)
            {
                if (!(u.StartsWith("https://go.microsoft.com/") || u.StartsWith("https://www.python.org/") ||
                    u.StartsWith("https://ollama.com/") || u.StartsWith("https://nodejs.org/"))) official = false;
            }
            Check(official, "downloads-are-official-only", string.Join(",", io.Downloaded.ToArray()));
        }

        private static void BadSignatureRefusesToRun()
        {
            FakeIo io = new FakeIo();
            PrereqTarget t = PrereqInstaller.OllamaTarget();
            io.Bytes[t.DownloadUrl] = Encoding.UTF8.GetBytes("evil-bytes");
            io.Publishers[t.FileName] = "CN=Someone Else";
            Dictionary<PrereqId, string> d = Detected();
            List<PrereqInstaller.ItemResult> rs = PrereqInstaller.InstallMissing(
                io, DetectFn(d), new PrereqTarget[] { t }, (x) => true, (s) => { }, work);
            Check(rs.Count == 1 && rs[0].Outcome == "verify_failed", "bad-signature-refuses",
                rs.Count == 0 ? "no result" : rs[0].Outcome);
            Check(io.Ran.Count == 0, "bad-signature-never-runs", "ran=" + io.Ran.Count);
            Check(rs[0].Detail.Contains(t.ManualUrl), "bad-signature-links-manual", rs[0].Detail);
            PrereqTarget t2 = PrereqInstaller.OllamaTarget();
            FakeIo io2 = new FakeIo();
            io2.Bytes[t2.DownloadUrl] = Encoding.UTF8.GetBytes("unsigned-bytes");
            List<PrereqInstaller.ItemResult> rs2 = PrereqInstaller.InstallMissing(
                io2, DetectFn(d), new PrereqTarget[] { t2 }, (x) => true, (s) => { }, work);
            Check(rs2[0].Outcome == "verify_failed" && io2.Ran.Count == 0, "unsigned-refuses",
                rs2[0].Outcome);
        }

        private static void ShaMismatchRefusesToRun()
        {
            FakeIo io = new FakeIo();
            io.Text[PrereqInstaller.NodeIndexUrl] = IndexJson("24.11.0:Jod");
            Dictionary<PrereqId, string> d = Detected();
            PrereqTarget t = PrereqInstaller.ResolveNodeTarget(io);
            io.Bytes[t.DownloadUrl] = Encoding.UTF8.GetBytes("tampered-msi");
            io.Text[t.ChecksumUrl] = new string('0', 64) + "  " + t.FileName + "\n";
            io.Publishers[t.FileName] = "CN=OpenJS Foundation";
            List<PrereqInstaller.ItemResult> rs = PrereqInstaller.InstallMissing(
                io, DetectFn(d), new PrereqTarget[] { t }, (x) => true, (s) => { }, work);
            Check(rs[0].Outcome == "verify_failed" && io.Ran.Count == 0, "sha-mismatch-refuses",
                rs[0].Outcome);
        }

        private static void FailedInstallReportsRetryThenSucceeds()
        {
            FakeIo io = new FakeIo();
            PrereqTarget t = PrereqInstaller.PythonTarget();
            io.Bytes[t.DownloadUrl] = Encoding.UTF8.GetBytes("py-bytes");
            io.Publishers[t.FileName] = "CN=Python Software Foundation";
            io.ExitByExe[t.FileName] = 1603;
            Dictionary<PrereqId, string> d = Detected();
            List<PrereqInstaller.ItemResult> rs = PrereqInstaller.InstallMissing(
                io, DetectFn(d), new PrereqTarget[] { t }, (x) => true, (s) => { }, work);
            Check(rs[0].Outcome == "install_failed", "failed-install-reports",
                rs[0].Outcome + " " + rs[0].Detail);
            Check(rs[0].Detail.Contains("1603") && rs[0].Detail.Contains(t.ManualUrl),
                "failed-install-links-manual", rs[0].Detail);
            // Retry after the user fixes the machine: exit 0 and detected.
            io.ExitByExe[t.FileName] = 0;
            Dictionary<PrereqId, string> d2 = Detected(PrereqId.Python, "py 3.12.0");
            List<PrereqInstaller.ItemResult> rs2 = PrereqInstaller.InstallMissing(
                io, DetectFn(d2), new PrereqTarget[] { t }, (x) => true, (s) => { }, work);
            Check(rs2[0].Outcome == "skipped", "retry-after-fix-skips",
                rs2[0].Outcome);
        }

        private static void AlreadyNewerVersionIsNeverTouched()
        {
            FakeIo io = new FakeIo();
            io.Text[PrereqInstaller.NodeIndexUrl] = IndexJson("24.11.0:Jod");
            // Node 25 is already installed: suitable, so it must be skipped
            // even though the resolver would fetch 24.x.
            Dictionary<PrereqId, string> d = Detected(PrereqId.Node, "v25.2.0");
            List<PrereqTarget> targets = PrereqUi.BuildTargets(io, DetectFn(d));
            PrereqTarget node = null;
            foreach (PrereqTarget t in targets) { if (t.Id == PrereqId.Node) node = t; }
            List<PrereqInstaller.ItemResult> rs = PrereqInstaller.InstallMissing(
                io, DetectFn(d), new PrereqTarget[] { node }, (x) => true, (s) => { }, work);
            Check(rs[0].Outcome == "skipped", "newer-never-touched", rs[0].Outcome);
            bool msi = false;
            foreach (string u in io.Downloaded) { if (u.EndsWith(".msi")) msi = true; }
            Check(!msi && io.Ran.Count == 0, "newer-no-download-no-run",
                string.Join(",", io.Downloaded.ToArray()));
        }

        private static void UntickedItemIsSkipped()
        {
            FakeIo io = new FakeIo();
            PrereqTarget t = PrereqInstaller.OllamaTarget();
            Dictionary<PrereqId, string> d = Detected();
            List<PrereqInstaller.ItemResult> rs = PrereqInstaller.InstallMissing(
                io, DetectFn(d), new PrereqTarget[] { t }, (x) => false, (s) => { }, work);
            Check(rs[0].Outcome == "skipped" && io.Downloaded.Count == 0 && io.Ran.Count == 0,
                "unticked-skipped", rs[0].Outcome);
        }

        private static void StillMissingAfterRunIsFailure()
        {
            FakeIo io = new FakeIo();
            PrereqTarget t = PrereqInstaller.WebView2Target();
            io.Bytes[t.DownloadUrl] = Encoding.UTF8.GetBytes("wv2-bytes");
            io.Publishers[t.FileName] = "CN=Microsoft Corporation";
            Dictionary<PrereqId, string> d = Detected();
            List<PrereqInstaller.ItemResult> rs = PrereqInstaller.InstallMissing(
                io, DetectFn(d), new PrereqTarget[] { t }, (x) => true, (s) => { }, work);
            Check(rs[0].Outcome == "install_failed", "silent-miss-is-failure",
                rs[0].Outcome + " " + rs[0].Detail);
        }

        private static void NonHttpsDownloadIsRefused()
        {
            DefaultPrereqIo io = new DefaultPrereqIo();
            bool threw = false;
            try { io.Download("http://example.com/x.exe"); }
            catch (InvalidOperationException) { threw = true; }
            catch { threw = false; }
            Check(threw, "non-https-refused", "no network was touched");
        }

        private static void PublisherMatchingRules()
        {
            Check(PrereqInstaller.PublisherMatches("CN=Microsoft Corporation, O=X", "Microsoft Corporation"),
                "publisher-substring", null);
            Check(PrereqInstaller.PublisherMatches("cn=ollama inc", "Ollama"),
                "publisher-case-insensitive", null);
            Check(!PrereqInstaller.PublisherMatches(null, "Microsoft Corporation"),
                "publisher-null-safe", null);
            Check(!PrereqInstaller.PublisherMatches("CN=Someone Else", "Microsoft Corporation"),
                "publisher-mismatch", null);
        }

        private static void ProgressEventsFireWithoutChangingOutcomes()
        {
            FakeIo io = new FakeIo();
            PrereqTarget t = PrereqInstaller.OllamaTarget();
            io.Bytes[t.DownloadUrl] = Encoding.UTF8.GetBytes("ollama-bytes-0123456789");
            io.Publishers[t.FileName] = "CN=Ollama Inc";
            Dictionary<PrereqId, string> d = Detected();
            List<string> events = new List<string>();
            List<PrereqInstaller.ItemResult> rs = PrereqInstaller.InstallMissing(
                io, DetectFn(d), new PrereqTarget[] { t }, (x) => true, (s) => { }, work,
                (id, r, tot) => events.Add(id + ":" + r + "/" + tot));
            Check(events.Count == 1 && events[0].StartsWith("Ollama:"),
                "progress-events-fire", string.Join(",", events.ToArray()));
            Check(rs[0].Outcome == "install_failed", "progress-keeps-outcome", rs[0].Outcome);
        }

        // The stuck-bar blockers, all with mocked IO (no network): a
        // cancelled/stall-stopped download fails with the manual link, a
        // child that never exits (RunTimedOut) fails instead of hanging,
        // hashing reports progress without changing the digest, and the
        // setup log keeps every line it is given.
        private static void StalledAndTimedOutRunsFailCleanly()
        {
            PrereqTarget t = PrereqInstaller.OllamaTarget();
            Dictionary<PrereqId, string> d = Detected();
            FakeIo io = new FakeIo();
            io.Throw[t.DownloadUrl] = new OperationCanceledException();
            List<PrereqInstaller.ItemResult> rs = PrereqInstaller.InstallMissing(
                io, DetectFn(d), new PrereqTarget[] { t }, (x) => true, (s) => { }, work);
            Check(rs[0].Outcome == "download_failed", "stall-is-download-failed", rs[0].Outcome);
            Check(rs[0].Detail.Contains(t.ManualUrl), "stall-keeps-manual-link", rs[0].Detail);

            io = new FakeIo();
            io.Bytes[t.DownloadUrl] = Encoding.UTF8.GetBytes("ollama-bytes-0123456789");
            io.Publishers[t.FileName] = "CN=Ollama Inc";
            io.ExitByExe[t.FileName] = DefaultPrereqIo.RunTimedOut;
            rs = PrereqInstaller.InstallMissing(
                io, DetectFn(d), new PrereqTarget[] { t }, (x) => true, (s) => { }, work);
            Check(rs[0].Outcome == "install_failed", "timeout-is-install-failed", rs[0].Outcome);
            Check(rs[0].Detail.Contains(t.ManualUrl), "timeout-keeps-manual-link", rs[0].Detail);
            Check(rs[0].Detail.Contains("20 minutes"), "timeout-says-how-long", rs[0].Detail);

            string hp = Path.Combine(work, "hashprobe.bin");
            byte[] hb = new byte[300000];
            new Random(7).NextBytes(hb);
            File.WriteAllBytes(hp, hb);
            List<string> events = new List<string>();
            string withProgress = PrereqInstaller.Sha256OfFile(hp,
                (r, tot) => events.Add(r + "/" + tot));
            Check(withProgress == PrereqInstaller.Sha256OfFile(hp), "hash-progress-same-digest",
                withProgress);
            Check(events.Count >= 1 && events[events.Count - 1] == hb.Length + "/" + hb.Length,
                "hash-progress-reaches-total", events.Count.ToString());

            string lp = SetupForm.SetupLog.NewPath();
            Check(lp.Contains("HandoffSetup-") && lp.EndsWith(".log"), "setup-log-path", lp);
            SetupForm.SetupLog.Append(lp, "first line");
            SetupForm.SetupLog.Append(lp, "second line");
            string logged = File.ReadAllText(lp);
            Check(logged.Contains("first line") && logged.Contains("second line"),
                "setup-log-appends", logged);
            try { File.Delete(lp); }
            catch { }
        }

        // Every wizard page at 96, 120, 144 and 192 DPI: all text fits its
        // bounds, nothing overlaps, content keeps 16 px from the window
        // border and card edges, and the window icon is set. DPI is
        // simulated the way Windows renders it (SetupForm.RescalePage grows
        // fonts like a higher-DPI raster); the window stays put, so scaled
        // runs are harsher than a real monitor, where the window grows too.
        private static void PagesLayoutAtAllDpi()
        {
            foreach (int dpi in new int[] { 96, 120, 144, 192 })
            {
                double s = dpi / 96.0;
                for (int p = 0; p <= 4; p++)
                {
                    PageContractAtDpi(p, dpi, s);
                }
            }
        }

        private static void PageContractAtDpi(int page, int dpi, double s)
        {
            string tag = dpi + "-page" + page;
            SetupForm f = null;
            try { f = new SetupForm(Path.GetTempPath(), false); }
            catch (Exception ex) { Check(false, "contract-create-" + tag, ex.GetType().Name); return; }
            try
            {
                f.ShowStepPublic(page);
                f.RescalePage(s);
                if (s != 1.0)
                {
                    // Grow the window with the fonts, exactly how PerMonitorV2
                    // renders a real monitor: proportions stay honest, while
                    // anything sized in fixed pixels stands out as a failure.
                    f.ClientSize = new Size(
                        (int)(f.ClientSize.Width * s), (int)(f.ClientSize.Height * s));
                }
            }
            catch (Exception ex) { Check(false, "contract-show-" + tag, ex.GetType().Name); return; }
            try
            {
                Check(f.Icon != null, "contract-icon-" + tag, null);
                AssertFitsLeaves(f, tag);
                AssertNoOverlap(f, tag);
                AssertClearance(f, tag);
                if (page == 1) AssertLocationControls(f, tag);
                // The window grew with the fonts above, so the stack must
                // fit at every DPI exactly like a real scaled monitor.
                if (page == 2) AssertComponentsOrder(f, tag, true);
            }
            finally { try { f.Dispose(); } catch { } }
        }

        private static string LeafName(Control c)
        {
            string t = c.Text;
            if (t == null) t = "";
            if (t.Length > 18) t = t.Substring(0, 18);
            return c.GetType().Name + "-" + t.Replace(" ", "_").Replace("\r", "").Replace("\n", "");
        }

        // Every text leaf must be tall enough for its own preferred size at
        // its own width (wrapping labels included); buttons and pills must
        // fit both dimensions. Layout containers are skipped: they size from
        // their children, which are checked here.
        // Design-time visibility: Control.Visible ANDs up the parent chain,
        // so it reads false for every control of a never-shown form. The
        // raw STATE_VISIBLE flag (bit 2, probed) tells whether the layout
        // itself hid the control (collapsed rows, state-swapped card rows).
        private static readonly MethodInfo ControlGetState = typeof(Control).GetMethod(
            "GetState", BindingFlags.Instance | BindingFlags.NonPublic, null,
            new Type[] { typeof(int) }, null);

        private static bool DesignVisible(Control c)
        {
            try
            {
                if (ControlGetState != null)
                {
                    object r = ControlGetState.Invoke(c, new object[] { 2 });
                    if (r is bool) return (bool)r;
                }
            }
            catch { }
            return true;
        }

        private static void AssertFitsLeaves(Control parent, string tag)
        {
            foreach (Control c in parent.Controls)
            {
                // PictureBoxes are fixed bitmaps in fixed boxes: nothing to
                // clip by construction, and their preferred size counts
                // image chrome, so they are out of scope here.
                if (c == null || c.IsDisposed || !DesignVisible(c) || c is PictureBox) continue;
                bool container = (c is Panel || c is TableLayoutPanel ||
                    c is FlowLayoutPanel || c is Form) && !(c is ComponentCard);
                if (!container)
                {
                    Size pref = Size.Empty;
                    bool wrap = !(c is Button) && !(c is Pill) && !(c is ToggleSwitch);
                    try
                    {
                        pref = wrap ? c.GetPreferredSize(new Size(Math.Max(50, c.Width), 0))
                                    : c.GetPreferredSize(Size.Empty);
                    }
                    catch { }
                    Check(c.Height >= pref.Height - 1, "fit-h-" + tag + "-" + LeafName(c),
                        c.Height + " vs " + pref.Height);
                    if (c is Button || c is Pill || c is ToggleSwitch)
                    {
                        Check(c.Width >= pref.Width - 1, "fit-w-" + tag + "-" + LeafName(c),
                            c.Width + " vs " + pref.Width);
                    }
                }
                if (c.HasChildren) AssertFitsLeaves(c, tag);
            }
        }

        // Siblings must never overlap, at any depth. TLP cells, flow items
        // and stacked rows satisfy this by construction; hand positioning
        // used to break it at real DPI, which is what this guards.
        private static void AssertNoOverlap(Control parent, string tag)
        {
            List<Control> kids = new List<Control>();
            foreach (Control c in parent.Controls)
            {
                if (c != null && !c.IsDisposed && DesignVisible(c)) kids.Add(c);
            }
            for (int a = 0; a < kids.Count; a++)
            {
                for (int b = a + 1; b < kids.Count; b++)
                {
                    Check(!kids[a].Bounds.IntersectsWith(kids[b].Bounds),
                        "overlap-" + tag + "-" + LeafName(kids[a]) + "-" + b,
                        kids[a].Bounds + " vs " + kids[b].Bounds);
                }
            }
            foreach (Control c in kids) AssertNoOverlap(c, tag);
        }

        private static readonly Type[] ClearKinds = new Type[]
        {
            typeof(Label), typeof(LinkLabel), typeof(Button), typeof(CheckBox),
            typeof(TextBox), typeof(ToggleSwitch), typeof(Pill), typeof(PictureBox),
            typeof(SlimBar), typeof(StepHeader), typeof(ComponentCard)
        };

        private static bool IsClearKind(Control c)
        {
            foreach (Type t in ClearKinds)
            {
                if (t.IsInstanceOfType(c)) return true;
            }
            return false;
        }

        private static void WalkVisible(Control parent, Action<Control> fn)
        {
            foreach (Control c in parent.Controls)
            {
                if (c == null || c.IsDisposed || !DesignVisible(c)) continue;
                try { fn(c); }
                catch { }
                if (c.HasChildren) WalkVisible(c, fn);
            }
        }

        // Bounds of c in ancestor's coordinates, accumulated up the parent
        // chain without touching handles. Tests never scroll, so no scroll
        // offset applies.
        private static Rectangle RectIn(Control c, Control ancestor)
        {
            int x = c.Left, y = c.Top;
            Control p = c.Parent;
            while (p != null && p != ancestor) { x += p.Left; y += p.Top; p = p.Parent; }
            return new Rectangle(x, y, c.Width, c.Height);
        }

        private static bool IsInside(Control c, Control ancestor)
        {
            Control p = c.Parent;
            while (p != null)
            {
                if (p == ancestor) return true;
                p = p.Parent;
            }
            return false;
        }

        // Nothing text-like may come closer than 16 px to the window border,
        // and nothing inside a card closer than 16 px to the card edge.
        private static void AssertClearance(Form f, string tag)
        {
            Rectangle client = new Rectangle(Point.Empty, f.ClientSize);
            List<ComponentCard> cards = new List<ComponentCard>();
            WalkVisible(f, delegate (Control c)
            {
                ComponentCard card = c as ComponentCard;
                if (card != null) cards.Add(card);
            });
            WalkVisible(f, delegate (Control c)
            {
                if (!IsClearKind(c)) return;
                Rectangle r = RectIn(c, f);
                Check(r.Left >= SetupLayout.MinClearance &&
                    r.Top >= SetupLayout.MinClearance &&
                    client.Width - r.Right >= SetupLayout.MinClearance &&
                    client.Height - r.Bottom >= SetupLayout.MinClearance,
                    "clear-window-" + tag + "-" + LeafName(c), r.ToString());
                foreach (ComponentCard card in cards)
                {
                    if (card == c || card.IsDisposed || !IsInside(c, card)) continue;
                    Rectangle rc = RectIn(c, card);
                    Check(rc.Left >= SetupLayout.MinClearance &&
                        rc.Top >= SetupLayout.MinClearance &&
                        card.Width - rc.Right >= SetupLayout.MinClearance &&
                        card.Height - rc.Bottom >= SetupLayout.MinClearance,
                        "clear-card-" + tag + "-" + LeafName(c), rc.ToString());
                }
            });
        }

        private static void AssertLocationControls(SetupForm f, string tag)
        {
            bool dirBox = false, browse = false;
            string dirText = "";
            WalkVisible(f, delegate (Control c)
            {
                TextBox tb = c as TextBox;
                if (tb != null) { dirBox = true; dirText = tb.Text; }
                Button b = c as Button;
                if (b != null && b.Text.IndexOf("Browse") >= 0) browse = true;
            });
            Check(dirBox, "location-folderbox-" + tag, null);
            Check(browse, "location-browse-" + tag, null);
            Check(dirText.IndexOf("Handoff") >= 0, "location-default-" + tag, dirText);
        }

        // Components order: heading, subtitle 12 px below it, first card
        // 24 px below the subtitle, 14 px card gaps, footer after the last
        // card. At 96 DPI the default window must swallow it all.
        private static void AssertComponentsOrder(SetupForm f, string tag, bool fit)
        {
            Check(f.cards.Count == 4, "order-four-cards-" + tag, f.cards.Count.ToString());
            if (f.compHead == null || f.compSub == null)
            {
                Check(false, "order-head-sub-" + tag, null);
                return;
            }
            Check(f.compSub.Top == f.compHead.Bottom + SetupLayout.HeadSubGap,
                "order-subgap-" + tag, f.compSub.Top + " vs " + f.compHead.Bottom);
            if (f.cards.Count == 0) return;
            Check(f.cards[0].Top == f.compSub.Bottom + SetupLayout.SubCardsGap,
                "order-firstcard-" + tag, f.cards[0].Top + " vs " + f.compSub.Bottom);
            int prevBottom = f.cards[0].Bottom;
            for (int i = 1; i < f.cards.Count; i++)
            {
                Check(f.cards[i].Top == prevBottom + SetupLayout.CardGap,
                    "order-cardgap-" + tag + "-" + i, f.cards[i].Top + " vs " + prevBottom);
                prevBottom = f.cards[i].Bottom;
            }
            foreach (ComponentCard c in f.cards)
            {
                Check(c.FirstNonSegoeUi() == "", "order-font-" + tag, c.FirstNonSegoeUi());
                Check(c.PillBox.Right + SetupLayout.CardPad <= c.Width,
                    "order-pill-clear-" + tag, c.PillBox.ToString());
                Check(c.LinkBox.Right + SetupLayout.CardPad <= c.Width,
                    "order-link-clear-" + tag, c.LinkBox.ToString());
            }
            if (f.overallBar != null && !f.overallBar.IsDisposed)
            {
                Check(f.overallBar.Top >= prevBottom, "order-bar-after-" + tag,
                    f.overallBar.Top + " vs " + prevBottom);
                prevBottom = f.overallBar.Bottom;
            }
            if (f.overallStatus != null && !f.overallStatus.IsDisposed)
            {
                Check(f.overallStatus.Top >= prevBottom, "order-status-after-" + tag, null);
                prevBottom = f.overallStatus.Bottom;
            }
            if (fit)
            {
                Check(f.contentCol.Bottom <= f.page.ClientSize.Height, "order-fits-" + tag,
                    f.contentCol.Bottom + " vs " + f.page.ClientSize.Height);
            }
        }

        private static void WindowMathHolds()
        {
            Check(SetupLayout.ComponentsWindowH(500, 60, 56, 40) ==
                500 + 60 + SetupLayout.TitleStepsGap + SetupLayout.StepsH +
                SetupLayout.StepsContentGap + SetupLayout.BtnTopGap + 40 +
                SetupLayout.BtnBottomGap + 2, "window-math", null);
        }

        // The minimum window keeps every page ordered and unclipped; taller
        // content scrolls instead of overlapping.
        private static void MinWindowStillOrdersContent()
        {
            SetupForm f = null;
            try { f = new SetupForm(Path.GetTempPath(), false); }
            catch (Exception ex) { Check(false, "min-create", ex.GetType().Name); return; }
            try
            {
                f.ClientSize = new Size(SetupLayout.MinW, SetupLayout.MinH);
                f.ShowStepPublic(2);
                f.RescalePage(1.0);
            }
            catch (Exception ex) { Check(false, "min-show", ex.GetType().Name); return; }
            try
            {
                AssertFitsLeaves(f, "min");
                AssertNoOverlap(f, "min");
                // No window clearance here: scrolled content legitimately
                // extends past the viewport, which is what the next check
                // proves. Clearance is asserted on every unscrollable page.
                AssertComponentsOrder(f, "min", false);
                Check(f.contentCol.Height > f.page.ClientSize.Height, "min-scrolls-instead",
                    f.contentCol.Height + " vs " + f.page.ClientSize.Height);
            }
            finally { try { f.Dispose(); } catch { } }
        }

        private static void UninstallDialogHolds()
        {
            UninstallForm u = null;
            try { u = new UninstallForm(); }
            catch (Exception ex) { Check(false, "uninstall-create", ex.GetType().Name); return; }
            try
            {
                Check(u.Icon != null, "uninstall-icon", null);
                AssertFitsLeaves(u, "uninstall");
                AssertNoOverlap(u, "uninstall");
                AssertClearance(u, "uninstall");
                bool remove = false, cancel = false;
                WalkVisible(u, delegate (Control c)
                {
                    Button b = c as Button;
                    if (b == null) return;
                    if (b.Text == "Remove") remove = true;
                    if (b.Text == "Cancel") cancel = true;
                });
                Check(remove && cancel, "uninstall-buttons", null);
            }
            finally { try { u.Dispose(); } catch { } }
        }

        private static void FormatVersionReads()
        {
            Check(SetupLayout.FormatVersion("v24.18.0") == "v24.18.0", "ver-node", null);
            Check(SetupLayout.FormatVersion("py Python 3.14") == "v3.14", "ver-python", null);
            Check(SetupLayout.FormatVersion("py Python 3.12") == "v3.12", "ver-python12", null);
            Check(SetupLayout.FormatVersion("120.0.0.0") == "v120.0.0.0", "ver-webview", null);
            Check(SetupLayout.FormatVersion("0.40.13") == "v0.40.13", "ver-plain", null);
            Check(SetupLayout.FormatVersion("found") == "", "ver-none", null);
            Check(SetupLayout.FormatVersion("") == "", "ver-empty", null);
            Check(SetupLayout.FormatVersion(null) == "", "ver-null", null);
        }

        // Independent text measure: no +4 padding, so a label bound that
        // covers this proves the layout padding handles descenders.
        private static int NeedH(string text, Font font, int maxWidth)
        {
            try
            {
                Size sz = TextRenderer.MeasureText(text, font,
                    new Size(maxWidth, int.MaxValue), TextFormatFlags.WordBreak);
                return sz.Height;
            }
            catch { return font.Height * 2; }
        }

        // A card hosted in a plain form, so the grid actually runs: title
        // and description stack in the text column with the icon gap, the
        // pill and manual link hug the right edge inside the card padding.
        private static Form HostCard(ComponentCard c, int w)
        {
            Form host = new Form();
            host.ClientSize = new Size(w, 600);
            host.Controls.Add(c);
            c.Dock = DockStyle.Top;
            try { host.PerformLayout(); }
            catch { }
            return host;
        }

        private static void RealCardsMatchSpec()
        {
            ComponentCard c = new ComponentCard(PrereqId.Node, "Node.js 24+",
                "Runs the local engine", 'N', "https://nodejs.org/en/download");
            Form host = null;
            try { host = HostCard(c, 900); }
            catch (Exception ex) { Check(false, "card-host", ex.GetType().Name); return; }
            try
            {
                int tx = SetupLayout.CardPad + SetupLayout.IconBox + SetupLayout.IconTextGap;
                Check(c.NameBox.X == tx && c.NameBox.Y == SetupLayout.CardPad,
                    "real-title-pos", c.NameBox.ToString());
                Check(c.DescBox.X == tx && c.DescBox.Y == c.NameBox.Bottom + SetupLayout.RowGap,
                    "real-desc-pos", c.DescBox.ToString());
                Check(c.PillBox.Right == 900 - SetupLayout.CardPad, "real-pill-right",
                    c.PillBox.ToString());
                Check(c.LinkBox.Right == 900 - SetupLayout.CardPad, "real-link-right",
                    c.LinkBox.ToString());
                Check(!c.NameBox.IntersectsWith(c.PillBox), "real-title-pill", null);
                Check(!c.DescBox.IntersectsWith(c.PillBox), "real-desc-pill", null);
                Check(!c.ToggleCtlBox.IntersectsWith(c.LinkBox), "real-toggle-link", null);
                Check(!c.ToggleLabelBox.IntersectsWith(c.LinkBox), "real-label-link", null);
                Check(c.FirstNonSegoeUi() == "", "real-font", c.FirstNonSegoeUi());
            }
            finally { try { host.Dispose(); } catch { } }
            c.SetState(CardState.Found, "v24.18.0");
            Check(c.PillTextNow == "Installed v24.18.0", "real-pill-node", c.PillTextNow);
            c.SetState(CardState.Found, "py Python 3.14");
            Check(c.PillTextNow == "Installed v3.14", "real-pill-python", c.PillTextNow);
            c.SetState(CardState.Missing, "");
            Check(c.PillTextNow == "Missing", "real-pill-missing", c.PillTextNow);
            c.SetState(CardState.Installing, "");
            Check(c.PillTextNow.StartsWith("Installing"), "real-pill-installing", c.PillTextNow);
            c.SetProgress(0.5);
            c.TickSpin(2);
            c.SetState(CardState.Failed, "");
            Check(c.PillTextNow == "Failed", "real-pill-failed", c.PillTextNow);
        }

        // Every label bound on every real card must cover one line of its
        // independently measured text. Single-line need (not width-fitted)
        // on purpose: autosized labels carry their own padding and measure
        // at exactly their natural width, where a second measurement can
        // wrap on rounding. A fixed pixel height below one text line — the
        // original clipping bug — fails here; wrapping is proven instead by
        // the page-level fit checks with MaximumSize caps.
        private static void RealCardsCoverText()
        {
            char[] monos = new char[] { 'W', 'N', 'P', 'O' };
            using (Font titleF = Palette.Ui(10, FontStyle.Bold))
            using (Font descF = Palette.Ui(9, FontStyle.Regular))
            using (Font labF = Palette.Ui(9, FontStyle.Regular))
            {
                for (int i = 0; i < 4; i++)
                {
                    ComponentCard c = new ComponentCard((PrereqId)i, CardTitles[i],
                        CardBlurbs[i], monos[i], "https://example.com/manual");
                    Form host = null;
                    try { host = HostCard(c, 900); }
                    catch (Exception ex)
                    {
                        Check(false, "cover-host-" + i, ex.GetType().Name);
                        continue;
                    }
                    try
                    {
                        Check(c.NameBox.Height >= NeedH(CardTitles[i], titleF, int.MaxValue),
                            "cover-title-" + i, c.NameBox.Height.ToString());
                        Check(c.DescBox.Height >= NeedH(CardBlurbs[i], descF, int.MaxValue),
                            "cover-desc-" + i, c.DescBox.Height.ToString());
                        Check(c.ToggleLabelBox.Height >= NeedH(ToggleText, labF, int.MaxValue),
                            "cover-toggle-" + i, c.ToggleLabelBox.Height.ToString());
                        Check(c.PillBox.Right + SetupLayout.CardPad <= c.Width,
                            "cover-pill-" + i, c.PillBox.ToString());
                        Check(c.LinkBox.Right + SetupLayout.CardPad <= c.Width,
                            "cover-link-" + i, c.LinkBox.ToString());
                        Check(!c.NameBox.IntersectsWith(c.PillBox), "cover-title-pill-" + i, null);
                        Check(!c.DescBox.IntersectsWith(c.PillBox), "cover-desc-pill-" + i, null);
                    }
                    finally { try { host.Dispose(); } catch { } }
                }
            }
        }

        // Cloud key store: round trip, last4, secrets merge instead of
        // clobbering, validation rejects, and nothing secret is logged.
        private static void CloudKeyStore()
        {
            string dir = Path.Combine(work, "cloudkey");
            try { Directory.CreateDirectory(dir); } catch { }
            Program.Logged.Clear();
            // Scan-safe fake shape (no sk-/hf_ prefix): the
            // publication scanner rejects realistic key material.
            string secret = "fakekey-AbC-123xYz";
            Check(!EngineBridge.HasCloudKey(dir), "cloud-absent-first", null);
            Check(EngineBridge.SaveCloudKey(dir, secret), "cloud-save", null);
            Check(EngineBridge.HasCloudKey(dir), "cloud-has", null);
            Check(EngineBridge.LoadCloudKey(dir) == secret, "cloud-load", null);
            Check(EngineBridge.CloudKeyLast4(dir) == "3xYz", "cloud-last4",
                EngineBridge.CloudKeyLast4(dir));
            Check(EngineBridge.SaveHfToken(dir, "hf_abcDEF123"), "cloud-hf-save", null);
            Check(EngineBridge.LoadCloudKey(dir) == secret, "cloud-survives-hf", null);
            Check(EngineBridge.LoadHfToken(dir) == "hf_abcDEF123", "hf-survives-cloud", null);
            Check(EngineBridge.ClearCloudKey(dir), "cloud-clear", null);
            Check(!EngineBridge.HasCloudKey(dir), "cloud-gone", null);
            Check(EngineBridge.LoadHfToken(dir) == "hf_abcDEF123", "hf-survives-clear", null);
            Check(!EngineBridge.SaveCloudKey(dir, "bad\"quote"), "cloud-rejects-quote", null);
            Check(!EngineBridge.SaveCloudKey(dir, ""), "cloud-rejects-empty", null);
            foreach (string m in Program.Logged)
            {
                Check(!m.Contains(secret), "cloud-never-logged", m);
            }
        }

        // Python locator rules mirror tools/python-detect.mjs: versions
        // parse and compare numerically (3.14 beats 3.12), the py
        // launcher's newest 3.12+ wins with starred-default tiebreak, and
        // WindowsApps aliases never qualify.
        private static void PythonDetectRules()
        {
            int major;
            int minor;
            Check(PythonDetect.TryParsePythonVersion("Python 3.14.6", out major, out minor) &&
                major == 3 && minor == 14, "py-parse-314", major + "." + minor);
            Check(PythonDetect.TryParsePythonVersion("Python 3.12.0\r\n", out major, out minor) &&
                major == 3 && minor == 12, "py-parse-312", major + "." + minor);
            Check(!PythonDetect.TryParsePythonVersion("no python here", out major, out minor),
                "py-parse-garbage", null);
            Check(PythonDetect.MeetsMinimum(3, 14), "py-min-314", null);
            Check(PythonDetect.MeetsMinimum(3, 12), "py-min-312", null);
            Check(!PythonDetect.MeetsMinimum(3, 11), "py-min-311", null);
            Check(!PythonDetect.MeetsMinimum(2, 7), "py-min-27", null);
            Check(PythonDetect.MeetsMinimum(4, 0), "py-min-40", null);
            Check(PythonDetect.IsAliasPath(
                "C:\\Users\\x\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe"),
                "py-alias-hit", null);
            Check(!PythonDetect.IsAliasPath("C:\\Python314\\python.exe"),
                "py-alias-miss", null);
            string[] list = new string[]
            {
                "Installed Pythons found by py Launcher for Windows",
                " -V:3.11-64        C:\\Python311\\python.exe",
                " -V:3.14-64        C:\\Python314\\python.exe *",
                " -V:3.12-64        C:\\Python312\\python.exe",
            };
            Check(PythonDetect.PickPyLauncherPython(list) == "C:\\Python314\\python.exe",
                "py-pick-newest", PythonDetect.PickPyLauncherPython(list));
            string[] oldOnly = new string[] { " -V:3.11-64        C:\\Python311\\python.exe" };
            Check(PythonDetect.PickPyLauncherPython(oldOnly) == null,
                "py-pick-oldonly", PythonDetect.PickPyLauncherPython(oldOnly));
            string[] aliased = new string[]
            {
                " -V:3.13-64        C:\\Users\\x\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe *",
            };
            Check(PythonDetect.PickPyLauncherPython(aliased) == null,
                "py-pick-aliasskip", PythonDetect.PickPyLauncherPython(aliased));
            string[] tie = new string[]
            {
                " -V:3.12-64        C:\\A\\python.exe",
                " -V:3.12-64        C:\\B\\python.exe *",
            };
            Check(PythonDetect.PickPyLauncherPython(tie) == "C:\\B\\python.exe",
                "py-pick-startie", PythonDetect.PickPyLauncherPython(tie));
        }

        // Monogram tiles and toggle rows at 96, 120, 144 and 192 DPI,
        // through the real Components page and its RescalePage simulation
        // (fonts grow, icon boxes grow, window grows): every glyph's
        // TextRenderer measure fits its tile, each tile top meets its
        // title top, and each toggle shares its label's vertical centre
        // within 1 px.
        private static void MonoToggleAtAllDpi()
        {
            foreach (int dpi in new int[] { 96, 120, 144, 192 })
            {
                MonoToggleAtDpi(dpi, dpi / 96.0);
            }
        }

        private static void MonoToggleAtDpi(int dpi, double s)
        {
            string tag = dpi + "-mono";
            SetupForm f = null;
            try { f = new SetupForm(Path.GetTempPath(), false); }
            catch (Exception ex) { Check(false, "mono-create-" + tag, ex.GetType().Name); return; }
            try
            {
                f.ShowStepPublic(2);
                f.RescalePage(s);
                if (s != 1.0)
                {
                    f.ClientSize = new Size(
                        (int)(f.ClientSize.Width * s), (int)(f.ClientSize.Height * s));
                }
            }
            catch (Exception ex) { Check(false, "mono-show-" + tag, ex.GetType().Name); return; }
            try
            {
                Check(f.cards.Count == 4, "mono-cards-" + tag, f.cards.Count.ToString());
                foreach (ComponentCard c in f.cards)
                {
                    string id = c.Id.ToString() + "-" + tag;
                    int tile = (int)Math.Round(SetupLayout.IconBox * s);
                    Check(c.MonoBox.Width == tile && c.MonoBox.Height == tile,
                        "mono-tile-" + id, c.MonoBox.ToString());
                    Size need = TextRenderer.MeasureText(c.MonoGlyph, c.MonoFont,
                        new Size(int.MaxValue, int.MaxValue),
                        TextFormatFlags.NoPadding | TextFormatFlags.SingleLine);
                    Check(need.Width <= c.MonoBox.Width && need.Height <= c.MonoBox.Height,
                        "mono-fit-" + id, need.ToString() + " in " + c.MonoBox.Size.ToString());
                    Check(c.MonoBox.Y == c.NameBox.Y, "mono-title-top-" + id,
                        c.MonoBox.Y + " vs " + c.NameBox.Y);
                    // Live detection may have marked this card Found (and
                    // hidden its toggle row) on the machine running the
                    // suite: pin Missing so the row geometry is asserted
                    // in its visible state on every machine.
                    c.SetState(CardState.Missing, "");
                    if (s == 1.0)
                    {
                        Check(c.ToggleCtlBox.Size == new Size(36, 20), "toggle-size-" + id,
                            c.ToggleCtlBox.Size.ToString());
                    }
                    c.SettleToggleRowForTest();
                    int tc = c.ToggleCtlBox.Y + c.ToggleCtlBox.Height / 2;
                    int lc = c.ToggleLabelBox.Y + c.ToggleLabelBox.Height / 2;
                    Check(Math.Abs(tc - lc) <= 1, "toggle-center-" + id,
                        "toggle " + c.ToggleCtlBox.ToString() +
                        " label " + c.ToggleLabelBox.ToString() +
                        " pill " + c.PillTextNow);
                }
            }
            finally { try { f.Dispose(); } catch { } }
        }

        // The live Components page at native scale: the content column is
        // capped and centred, the button bar docks to it, and the default
        // window swallows the whole stack.
        private static void ComponentsPageStacksWithoutClipping()
        {
            SetupForm f = null;
            try { f = new SetupForm(Path.GetTempPath(), false); }
            catch (Exception ex) { Check(false, "page-create", ex.GetType().Name); return; }
            try { f.ShowStepPublic(2); }
            catch (Exception ex) { Check(false, "page-show", ex.GetType().Name); return; }
            try
            {
                Check(f.page.GetType().Name == "PagePanel", "page-panel-kind",
                    f.page.GetType().Name);
                Check(!f.page.HorizontalScroll.Visible, "page-hscroll-hidden", null);
                int colW = Math.Min(SetupLayout.ColMaxW, f.page.ClientSize.Width);
                Check(f.contentCol.Width <= colW, "page-column-capped",
                    f.contentCol.Width + " vs " + colW);
                int wantLeft = Math.Max(0, (f.page.ClientSize.Width - f.contentCol.Width) / 2);
                Check(f.contentCol.Left == wantLeft, "page-column-centred",
                    f.contentCol.Left + " vs " + wantLeft);
                Check(f.btnFlow.Width == f.contentCol.Width &&
                    f.btnFlow.Left == f.page.Left + f.contentCol.Left,
                    "page-buttons-dock-to-column",
                    f.btnFlow.Bounds + " vs " + f.contentCol.Bounds);
                int primaryClear = f.btnFlow.Width - f.primaryBtn.Right;
                Check(primaryClear >= 0 && primaryClear <= 8, "page-primary-right",
                    "clearance=" + primaryClear);
                Check(f.cancelBtn.Left == f.backBtn.Right + SetupLayout.BtnGap,
                    "page-button-gap", f.cancelBtn.Left + " vs " + f.backBtn.Right);
                foreach (Button b in new Button[] { f.backBtn, f.cancelBtn, f.primaryBtn })
                {
                    Check(b.Width >= SetupLayout.BtnMinW && b.Height >= SetupLayout.BtnH,
                        "page-button-size-" + b.Text, b.Size.ToString());
                }
                Check(f.contentCol.Bottom <= f.page.ClientSize.Height, "page-fits-no-scroll",
                    f.contentCol.Bottom + " vs " + f.page.ClientSize.Height);
            }
            finally { try { f.Dispose(); } catch { } }
        }

        private static void FontsStaySegoeUi()
        {
            Check(Palette.MakeLabel("x", 9, Color.Black, false).Font.Name == "Segoe UI",
                "font-factory", null);
            Check(Palette.MakeLabel("x", 12, Color.Black, true).Font.Name == "Segoe UI",
                "font-factory-bold", null);
            using (Font f = Palette.Ui(9.75f, FontStyle.Regular))
            {
                Check(f.Name == "Segoe UI", "font-base", f.Name);
            }
            ComponentCard c = new ComponentCard(PrereqId.Node, CardTitles[1],
                CardBlurbs[1], 'N', "https://example.com/manual");
            Check(c.FirstNonSegoeUi() == "", "font-card", c.FirstNonSegoeUi());
        }

        private static void CardStatesRender()
        {
            foreach (CardState st in new CardState[]
                { CardState.Found, CardState.Missing, CardState.Installing, CardState.Failed })
            {
                Check(CardStates.PillText(st).Length > 0, "pill-text-" + st, null);
            }
            Check(CardStates.PillText(CardState.Found) == "Installed", "pill-found", null);
            Check(CardStates.PillText(CardState.Missing) == "Missing", "pill-missing", null);
            Check(CardStates.PillText(CardState.Installing) == "Installing...", "pill-installing", null);
            Check(CardStates.PillText(CardState.Failed) == "Failed", "pill-failed", null);
            Check(CardStates.PillKindFor(CardState.Found) == PillKind.Ok, "kind-found", null);
            Check(CardStates.PillKindFor(CardState.Missing) == PillKind.Warn, "kind-missing", null);
            Check(CardStates.PillKindFor(CardState.Installing) == PillKind.Info, "kind-installing", null);
            Check(CardStates.PillKindFor(CardState.Failed) == PillKind.Bad, "kind-failed", null);
        }

        private static void FormatProgressReads()
        {
            Check(SetupLayout.FormatProgress(312L * 1024 * 1024, 1181116006L) == "312 MB of 1.1 GB",
                "format-with-total", SetupLayout.FormatProgress(312L * 1024 * 1024, 1181116006L));
            Check(SetupLayout.FormatProgress(512L * 1024 * 1024, -1) == "512 MB",
                "format-unknown-total", null);
            Check(SetupLayout.FormatProgress(0, 100) == "0.0 MB of 0.0 MB", "format-zero", null);
        }

        private static void NodeResolvesNewestSuitableLts()
        {
            FakeIo io = new FakeIo();
            io.Text[PrereqInstaller.NodeIndexUrl] = IndexJson("22.9.0:Hydrogen", "24.10.1:Jod", "24.11.0:Jod", "26.0.0:Future");
            PrereqTarget t = PrereqInstaller.ResolveNodeTarget(io);
            Check(t.DownloadUrl == "https://nodejs.org/dist/v26.0.0/node-v26.0.0-x64.msi",
                "node-newest-lts", t.DownloadUrl);
            Check(t.ChecksumUrl != null && t.RunExe == "msiexec", "node-sha-and-msiexec",
                t.ChecksumUrl + " " + t.RunExe);
            FakeIo io2 = new FakeIo();
            io2.Text[PrereqInstaller.NodeIndexUrl] = IndexJson("22.9.0:Hydrogen");
            bool threw = false;
            try { PrereqInstaller.ResolveNodeTarget(io2); }
            catch (InvalidOperationException) { threw = true; }
            Check(threw, "node-no-suitable-lts-throws", null);
        }
    }
}
