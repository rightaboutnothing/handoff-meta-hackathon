// Prerequisite auto-install: download official installers over HTTPS,
// verify the Authenticode publisher (plus SHA-256 where the vendor
// publishes a machine-readable checksum), run each silently one at a time,
// then re-detect. Anything already present at a suitable version is never
// touched. Uninstalling Handoff never removes these components.
// All IO goes through IPrereqIo so unit tests run fully mocked; no network
// happens unless the user clicks Install in the wizard (or passes
// /INSTALLPREREQS to silent setup).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.RegularExpressions;

namespace HandoffSetup
{
    internal enum PrereqId { WebView2, Node, Python, Ollama }

    internal sealed class PrereqTarget
    {
        public PrereqId Id;
        public string Name;
        public string ManualUrl;
        public string PublisherSubstring;
        public string Sha256;
        public string FileName;
        public string DownloadUrl;
        public string RunExe;
        public Func<string, string> RunArgs;
        public string ChecksumUrl;
        public string ChecksumFile;
    }

    internal interface IPrereqIo
    {
        byte[] Download(string url);
        byte[] Download(string url, Action<long, long> progress);
        string DownloadText(string url);
        string PublisherOf(string file);
        int Run(string exe, string args);
    }

    internal sealed class DefaultPrereqIo : IPrereqIo
    {
        // No data for this long aborts the download: without it a stalled
        // connection parks the progress bar (often near the top) forever
        // with no error and no Retry. Mutable for the stall test only.
        internal static int DownloadStallSeconds = 90;

        public byte[] Download(string url)
        {
            return Download(url, null);
        }

        // Progress is reporting only: same bytes, same errors. Totals may be
        // unknown (-1) when the server omits the length. A stall (no
        // progress events for DownloadStallSeconds) cancels the transfer,
        // which surfaces as OperationCanceledException and maps to the
        // normal download_failed outcome with its Retry link.
        public byte[] Download(string url, Action<long, long> progress)
        {
            DemandHttps(url);
            using (WebClient wc = new WebClient())
            {
                wc.Headers.Add("User-Agent", "HandoffSetup/1.0");
                if (progress == null) return wc.DownloadData(url);
                using (System.Threading.ManualResetEvent done =
                    new System.Threading.ManualResetEvent(false))
                {
                    byte[] result = null;
                    Exception err = null;
                    DateTime last = DateTime.UtcNow;
                    wc.DownloadProgressChanged += (s, e) =>
                    {
                        last = DateTime.UtcNow;
                        try { progress(e.BytesReceived, e.TotalBytesToReceive); }
                        catch { }
                    };
                    wc.DownloadDataCompleted += (s, e) =>
                    {
                        if (e.Error != null) err = e.Error;
                        else if (e.Cancelled) err = new OperationCanceledException();
                        else result = e.Result;
                        done.Set();
                    };
                    wc.DownloadDataAsync(new Uri(url));
                    while (!done.WaitOne(1000))
                    {
                        if ((DateTime.UtcNow - last).TotalSeconds >= DownloadStallSeconds)
                        {
                            try { wc.CancelAsync(); }
                            catch { }
                            done.WaitOne();
                            break;
                        }
                    }
                    if (err != null) throw err;
                    return result;
                }
            }
        }

        public string DownloadText(string url)
        {
            DemandHttps(url);
            using (WebClient wc = new WebClient())
            {
                wc.Headers.Add("User-Agent", "HandoffSetup/1.0");
                return wc.DownloadString(url);
            }
        }

        public string PublisherOf(string file)
        {
            try
            {
                X509Certificate cert = X509Certificate.CreateFromSignedFile(file);
                return cert.Subject;
            }
            catch { return null; }
        }

        // A child installer that never exits parks the progress bar with
        // no error: cap the wait, then fail to the Retry link instead of
        // hanging. Mutable for tests only.
        internal static int RunTimeoutMs = 20 * 60 * 1000;
        // Sentinel exit for a timed-out child: InstallOne maps it to a
        // "still not finished" failure, never to success.
        internal const int RunTimedOut = -2;

        public int Run(string exe, string args)
        {
            // Normal launch: a child installer that needs elevation shows
            // its own UAC prompt. Never bypassed or suppressed here.
            ProcessStartInfo psi = new ProcessStartInfo(exe, args);
            psi.UseShellExecute = true;
            using (Process p = Process.Start(psi))
            {
                if (p == null) return -1;
                if (!p.WaitForExit(RunTimeoutMs))
                {
                    try { p.Kill(); }
                    catch { }
                    return RunTimedOut;
                }
                return p.ExitCode;
            }
        }

        private static void DemandHttps(string url)
        {
            if (!url.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("refusing non-HTTPS download: " + url);
        }
    }

    internal static class PrereqInstaller
    {
        public const string NodeIndexUrl = "https://nodejs.org/dist/index.json";

        public static PrereqTarget WebView2Target()
        {
            return new PrereqTarget
            {
                Id = PrereqId.WebView2,
                Name = "WebView2 runtime",
                // Microsoft's official Evergreen bootstrapper link.
                DownloadUrl = "https://go.microsoft.com/fwlink/p/?LinkId=2124703",
                FileName = "MicrosoftEdgeWebview2Setup.exe",
                ManualUrl = "https://developer.microsoft.com/microsoft-edge/webview2/",
                PublisherSubstring = "Microsoft Corporation",
                Sha256 = null,
                RunExe = null,
                RunArgs = (f) => "/silent /install",
            };
        }

        public static PrereqTarget PythonTarget()
        {
            // Pinned 3.12.0: python.org keeps every release published, so the
            // link cannot rot; the user may untick and install newer manually.
            const string ver = "3.12.0";
            return new PrereqTarget
            {
                Id = PrereqId.Python,
                Name = "Python 3.12+",
                DownloadUrl = "https://www.python.org/ftp/python/" + ver +
                    "/python-" + ver + "-amd64.exe",
                FileName = "python-" + ver + "-amd64.exe",
                ManualUrl = "https://www.python.org/downloads/",
                PublisherSubstring = "Python Software Foundation",
                Sha256 = null,
                RunExe = null,
                RunArgs = (f) => "/quiet InstallAllUsers=0 PrependPath=1 Include_pip=1",
            };
        }

        public static PrereqTarget OllamaTarget()
        {
            return new PrereqTarget
            {
                Id = PrereqId.Ollama,
                Name = "Ollama",
                DownloadUrl = "https://ollama.com/download/OllamaSetup.exe",
                FileName = "OllamaSetup.exe",
                ManualUrl = "https://ollama.com/download",
                PublisherSubstring = "Ollama",
                Sha256 = null,
                RunExe = null,
                RunArgs = (f) => "/SILENT",
            };
        }

        // Node resolves the newest LTS 24+ from the official release index,
        // so no version is ever hardcoded or stale.
        public static PrereqTarget ResolveNodeTarget(IPrereqIo io)
        {
            string json = io.DownloadText(NodeIndexUrl);
            int bestMajor = 0, bestMinor = 0, bestPatch = 0;
            bool found = false;
            foreach (Match block in Regex.Matches(json, @"\{[^{}]*\}"))
            {
                Match v = Regex.Match(block.Value, @"""version""\s*:\s*""v(\d+)\.(\d+)\.(\d+)""");
                Match lts = Regex.Match(block.Value, @"""lts""\s*:\s*(false|""[^""]*"")");
                if (!v.Success || !lts.Success) continue;
                if (lts.Groups[1].Value == "false") continue;
                int major = int.Parse(v.Groups[1].Value);
                if (major < 24) continue;
                int minor = int.Parse(v.Groups[2].Value);
                int patch = int.Parse(v.Groups[3].Value);
                if (!found || major > bestMajor ||
                    (major == bestMajor && minor > bestMinor) ||
                    (major == bestMajor && minor == bestMinor && patch > bestPatch))
                {
                    bestMajor = major; bestMinor = minor; bestPatch = patch;
                    found = true;
                }
            }
            if (!found) throw new InvalidOperationException("no LTS Node 24+ in the release index.");
            string ver = bestMajor + "." + bestMinor + "." + bestPatch;
            string file = "node-v" + ver + "-x64.msi";
            return new PrereqTarget
            {
                Id = PrereqId.Node,
                Name = "Node.js 24+",
                DownloadUrl = "https://nodejs.org/dist/v" + ver + "/" + file,
                FileName = file,
                ManualUrl = "https://nodejs.org/en/download",
                PublisherSubstring = "OpenJS",
                Sha256 = null,
                RunExe = "msiexec",
                RunArgs = (f) => "/i \"" + f + "\" /qn /norestart",
                ChecksumUrl = "https://nodejs.org/dist/v" + ver + "/SHASUMS256.txt",
                ChecksumFile = file,
            };
        }

        public static string Sha256OfFile(string path)
        {
            return Sha256OfFile(path, null);
        }

        // Same digest, but reports (hashed, total) as it goes: hashing a
        // ~1 GB installer otherwise freezes the progress bar with no word
        // about which phase is running. Progress never changes the digest.
        public static string Sha256OfFile(string path, Action<long, long> progress)
        {
            using (SHA256 sha = SHA256.Create())
            using (FileStream s = new FileStream(path, FileMode.Open, FileAccess.Read))
            {
                if (progress == null) return HexOf(sha.ComputeHash(s));
                long total = s.Length;
                byte[] buf = new byte[1024 * 1024];
                int n;
                long done = 0;
                while ((n = s.Read(buf, 0, buf.Length)) > 0)
                {
                    sha.TransformBlock(buf, 0, n, null, 0);
                    done += n;
                    try { progress(done, total); }
                    catch { }
                }
                sha.TransformFinalBlock(new byte[0], 0, 0);
                return HexOf(sha.Hash);
            }
        }

        private static string HexOf(byte[] hash)
        {
            char[] hex = new char[hash.Length * 2];
            const string digits = "0123456789abcdef";
            for (int i = 0; i < hash.Length; i++)
            {
                hex[i * 2] = digits[hash[i] >> 4];
                hex[i * 2 + 1] = digits[hash[i] & 15];
            }
            return new string(hex);
        }

        public static bool PublisherMatches(string subject, string expected)
        {
            if (string.IsNullOrEmpty(subject) || string.IsNullOrEmpty(expected)) return false;
            return subject.IndexOf(expected, StringComparison.OrdinalIgnoreCase) >= 0;
        }

        public static string ChecksumFor(string shaText, string fileName)
        {
            if (shaText == null) return null;
            foreach (string line in shaText.Split('\n'))
            {
                string t = line.Trim().TrimEnd('\r');
                string[] parts = t.Split(new char[] { ' ', '\t' },
                    StringSplitOptions.RemoveEmptyEntries);
                if (parts.Length >= 2 && parts[1].TrimStart('*') == fileName &&
                    Regex.IsMatch(parts[0], @"\A[0-9a-fA-F]{64}\z"))
                    return parts[0].ToLowerInvariant();
            }
            return null;
        }

        public sealed class ItemResult
        {
            public PrereqId Id;
            public string Outcome;
            public string Detail;
        }

        // detect maps an id to a suitable-version string, or null when the
        // component is missing or too old. selected decides per-item opt-out.
        // byteProgress reports (received, total) per item for progress bars;
        // it never changes the outcome.
        public static List<ItemResult> InstallMissing(IPrereqIo io,
            Func<PrereqId, string> detect, IEnumerable<PrereqTarget> targets,
            Func<PrereqTarget, bool> selected, Action<string> log, string workDir,
            Action<PrereqId, long, long> byteProgress = null)
        {
            Action<string> say = log ?? ((s) => { });
            List<ItemResult> results = new List<ItemResult>();
            Directory.CreateDirectory(workDir);
            foreach (PrereqTarget t in targets)
            {
                string have = null;
                try { have = detect(t.Id); }
                catch { have = null; }
                if (have != null)
                {
                    say(t.Name + ": found (" + have + "), skipped");
                    results.Add(new ItemResult { Id = t.Id, Outcome = "skipped", Detail = have });
                    continue;
                }
                if (selected != null && !selected(t))
                {
                    say(t.Name + ": unticked, skipped");
                    results.Add(new ItemResult { Id = t.Id, Outcome = "skipped", Detail = "unticked" });
                    continue;
                }
                results.Add(InstallOne(io, detect, t, say, workDir, byteProgress));
            }
            return results;
        }

        private static ItemResult Fail(PrereqId id, string outcome, string detail)
        {
            return new ItemResult { Id = id, Outcome = outcome, Detail = detail };
        }

        private static ItemResult InstallOne(IPrereqIo io, Func<PrereqId, string> detect,
            PrereqTarget t, Action<string> say, string workDir,
            Action<PrereqId, long, long> byteProgress)
        {
            string file = Path.Combine(workDir, t.FileName);
            try
            {
                say(t.Name + ": downloading " + t.DownloadUrl);
                File.WriteAllBytes(file, io.Download(t.DownloadUrl, (r, tot) =>
                {
                    try { if (byteProgress != null) byteProgress(t.Id, r, tot); }
                    catch { }
                }));
            }
            catch (OperationCanceledException)
            {
                // Includes the stall watchdog cancelling a dead transfer.
                return Fail(t.Id, "download_failed",
                    "download stalled and was stopped. Retry, or get it from " + t.ManualUrl);
            }
            catch (Exception ex)
            {
                return Fail(t.Id, "download_failed",
                    "download failed (" + ex.GetType().Name + "). Get it from " + t.ManualUrl);
            }
            try
            {
                say(t.Name + ": verifying signature...");
                string subject = io.PublisherOf(file);
                if (!PublisherMatches(subject, t.PublisherSubstring))
                {
                    try { File.Delete(file); } catch { }
                    return Fail(t.Id, "verify_failed",
                        "signature is not from " + t.PublisherSubstring + ". Get it from " + t.ManualUrl);
                }
                say(t.Name + ": signature OK (" + t.PublisherSubstring + ")");
                // Hashing reports through the same progress channel as the
                // download, so the bar keeps moving through verification.
                Action<long, long> hashProgress = (r, tot) =>
                {
                    try { if (byteProgress != null) byteProgress(t.Id, r, tot); }
                    catch { }
                };
                if (t.ChecksumUrl != null)
                {
                    string hash = null;
                    say(t.Name + ": fetching vendor checksum...");
                    try { hash = ChecksumFor(io.DownloadText(t.ChecksumUrl), t.ChecksumFile); }
                    catch { hash = null; }
                    say(t.Name + ": verifying checksum...");
                    if (hash == null || hash != Sha256OfFile(file, hashProgress))
                    {
                        try { File.Delete(file); } catch { }
                        return Fail(t.Id, "verify_failed",
                            "SHA-256 does not match the vendor checksum. Get it from " + t.ManualUrl);
                    }
                    say(t.Name + ": SHA-256 OK");
                }
                else if (t.Sha256 != null)
                {
                    say(t.Name + ": verifying checksum...");
                    if (t.Sha256.ToLowerInvariant() != Sha256OfFile(file, hashProgress))
                    {
                        try { File.Delete(file); } catch { }
                        return Fail(t.Id, "verify_failed",
                            "SHA-256 does not match. Get it from " + t.ManualUrl);
                    }
                    say(t.Name + ": SHA-256 OK");
                }
                string exe = t.RunExe ?? file;
                say(t.Name + ": installing (accept the Windows permission prompt if one appears)");
                int code = io.Run(exe, t.RunArgs(file));
                if (code == DefaultPrereqIo.RunTimedOut)
                {
                    return Fail(t.Id, "install_failed",
                        "installer did not finish within 20 minutes (it may still show a window or wait for permission). Retry, or get it from " + t.ManualUrl);
                }
                if (code != 0)
                {
                    return Fail(t.Id, "install_failed",
                        "installer exited with code " + code + ". Get it from " + t.ManualUrl);
                }
                RefreshPathForSession();
                string now = null;
                try { now = detect(t.Id); }
                catch { now = null; }
                if (now == null)
                {
                    return Fail(t.Id, "install_failed",
                        "finished but still not detected. Restart the PC or use " + t.ManualUrl);
                }
                say(t.Name + ": found (" + now + ")");
                return new ItemResult { Id = t.Id, Outcome = "installed", Detail = now };
            }
            finally { try { File.Delete(file); } catch { } }
        }

        public static void RefreshPathForSession()
        {
            try
            {
                string machine = Environment.GetEnvironmentVariable("PATH",
                    EnvironmentVariableTarget.Machine) ?? "";
                string user = Environment.GetEnvironmentVariable("PATH",
                    EnvironmentVariableTarget.User) ?? "";
                Environment.SetEnvironmentVariable("PATH", machine + ";" + user);
            }
            catch { }
        }
    }

    // UI and silent flows share one target list. Node's release index is
    // only fetched when Node is actually missing, so a present install
    // costs no network at all.
    internal static class PrereqUi
    {
        public static List<PrereqTarget> BuildTargets(IPrereqIo io, Func<PrereqId, string> detect)
        {
            List<PrereqTarget> list = new List<PrereqTarget>();
            list.Add(PrereqInstaller.WebView2Target());
            string nodeHave = null;
            try { nodeHave = detect(PrereqId.Node); }
            catch { nodeHave = null; }
            if (nodeHave != null)
            {
                list.Add(new PrereqTarget
                {
                    Id = PrereqId.Node,
                    Name = "Node.js 24+",
                    ManualUrl = "https://nodejs.org/en/download",
                    PublisherSubstring = "OpenJS",
                });
            }
            else
            {
                list.Add(PrereqInstaller.ResolveNodeTarget(io));
            }
            list.Add(PrereqInstaller.PythonTarget());
            list.Add(PrereqInstaller.OllamaTarget());
            return list;
        }
    }
}
