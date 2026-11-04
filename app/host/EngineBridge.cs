// Handoff engine bridge: local-only calls to Ollama, Python and the real
// engine runner. No cloud, no keys on any wire: the runner child has Meta
// and OpenRouter variables stripped, offline mode is forced, and the HF
// token travels only in a child-process environment block, never in argv,
// logs or the repo.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

internal static class EngineBridge
{
    public static readonly string[] AllowedModels = new string[]
    {
        "llama3.1:8b",
        "llama-guard3:8b",
        "nomic-embed-text:v1.5",
    };

    public static readonly string[] AllowedExtensions = new string[]
    {
        ".csv", ".xlsx", ".txt", ".json",
    };

    public const long MaxPickedBytes = 2L * 1024L * 1024L;
    public const int EngineTimeoutMinutes = 12;

    private static readonly Regex NameField =
        new Regex("\"name\"\\s*:\\s*\"([^\"]+)\"", RegexOptions.Compiled);

    public static string JsonEscape(string s)
    {
        if (s == null) return "";
        StringBuilder b = new StringBuilder(s.Length + 16);
        foreach (char c in s)
        {
            switch (c)
            {
                case '\\': b.Append("\\\\"); break;
                case '"': b.Append("\\\""); break;
                case '\n': b.Append("\\n"); break;
                case '\r': b.Append("\\r"); break;
                case '\t': b.Append("\\t"); break;
                default:
                    if (c < 0x20) b.Append("\\u" + ((int)c).ToString("x4"));
                    else b.Append(c);
                    break;
            }
        }
        return b.ToString();
    }

    public static string QuoteArg(string s)
    {
        return "\"" + (s ?? "").Replace("\"", "") + "\"";
    }

    // ---- paths --------------------------------------------------------

    public static string ResolveEngineDir()
    {
        string over = Environment.GetEnvironmentVariable("HANDOFF_ENGINE_DIR");
        if (!string.IsNullOrEmpty(over) && Directory.Exists(over))
        {
            return over;
        }
        const string known = @"C:\Users\itoma\OneDrive\Documents\ChatGPT\Hackathon";
        if (Directory.Exists(known))
        {
            return known;
        }
        return null;
    }

    public static bool EngineDirValid(string dir)
    {
        return !string.IsNullOrEmpty(dir) &&
            File.Exists(Path.Combine(dir, "src", "rag", "gateway.mjs"));
    }

    public static string ResolveNodeExe()
    {
        string[] cands = new string[]
        {
            "node",
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe"),
            @"C:\Program Files\nodejs\node.exe",
        };
        foreach (string c in cands)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = c;
                psi.Arguments = "--version";
                psi.UseShellExecute = false;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                psi.CreateNoWindow = true;
                using (Process p = Process.Start(psi))
                {
                    if (p == null) continue;
                    if (p.WaitForExit(10000) && p.ExitCode == 0) return c;
                    try { p.Kill(); } catch { }
                }
            }
            catch { }
        }
        return null;
    }

    // One interpreter for the package check, the Install packages button
    // and Prompt Guard: HANDOFF_PYTHON override, then the py launcher's
    // newest 3.12+, then PATH (WindowsApps alias skipped), then
    // conventional installs. Every candidate must report >= 3.12
    // numerically, and nothing is cached: each Check again re-detects.
    public static string ResolvePythonExe()
    {
        string over = Environment.GetEnvironmentVariable("HANDOFF_PYTHON");
        if (!string.IsNullOrEmpty(over) && !PythonDetect.IsAliasPath(over) &&
            PythonReportsSupported(over)) return over;
        try
        {
            string list = RunCapture("py", "-0p", 10000);
            if (list != null)
            {
                string pick = PythonDetect.PickPyLauncherPython(
                    list.Split(new char[] { '\r', '\n' },
                    StringSplitOptions.RemoveEmptyEntries));
                if (pick != null && PythonReportsSupported(pick)) return pick;
            }
        }
        catch { }
        foreach (string c in new string[] { "python", "python3" })
        {
            foreach (string full in WherePython(c))
            {
                if (PythonReportsSupported(full)) return full;
            }
        }
        foreach (string c in new string[]
            { @"C:\Python312\python.exe", @"C:\Python313\python.exe", @"C:\Python314\python.exe" })
        {
            if (PythonReportsSupported(c)) return c;
        }
        return null;
    }

    private static bool PythonReportsSupported(string exe)
    {
        try
        {
            string t = RunCapture(exe, "--version", 15000);
            if (t == null) return false;
            int major;
            int minor;
            return PythonDetect.TryParsePythonVersion(t, out major, out minor) &&
                PythonDetect.MeetsMinimum(major, minor);
        }
        catch { return false; }
    }

    private static string RunCapture(string exe, string args, int timeoutMs)
    {
        try
        {
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = exe;
            psi.Arguments = args;
            psi.UseShellExecute = false;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.CreateNoWindow = true;
            using (Process p = Process.Start(psi))
            {
                if (p == null) return null;
                if (!p.WaitForExit(timeoutMs)) { try { p.Kill(); } catch { } return null; }
                if (p.ExitCode != 0) return null;
                // --version may land on either stream; read both.
                string output = "";
                try { output += p.StandardOutput.ReadToEnd(); } catch { }
                try { output += p.StandardError.ReadToEnd(); } catch { }
                return output;
            }
        }
        catch { return null; }
    }

    private static IEnumerable<string> WherePython(string name)
    {
        // Resolve through `where` so a live WindowsApps alias is skipped
        // by path instead of being executed. If resolution itself fails,
        // probe the bare name once: a dead alias fails its probe.
        List<string> found = new List<string>();
        try
        {
            string w = RunCapture("where", name, 10000);
            if (w == null) return new string[] { name };
            foreach (string line in w.Split(new char[] { '\r', '\n' },
                StringSplitOptions.RemoveEmptyEntries))
            {
                string t = line.Trim();
                if (t == "" || PythonDetect.IsAliasPath(t)) continue;
                found.Add(t);
            }
            if (found.Count == 0) return new string[0];
            return found;
        }
        catch { return new string[] { name }; }
    }

    public static string RunnerScript(string appDir)
    {
        return Path.Combine(appDir, "tools", "live-run.mjs");
    }

    public static string FetchScript(string appDir)
    {
        return Path.Combine(appDir, "tools", "fetch-prompt-guard.py");
    }

    public static string SamplesDir(string appDir)
    {
        return Path.Combine(appDir, "data", "samples");
    }

    public static string EngineStateDir(string dataRoot)
    {
        string d = Path.Combine(dataRoot, "engine-state");
        try { Directory.CreateDirectory(d); } catch { }
        return d;
    }

    // Repo data/live_results.json when the exe runs from the repo dist,
    // otherwise the writable data root. Never the savings file.
    public static string ResolveLogPath(string exeDir, string dataRoot)
    {
        try
        {
            string repoData = Path.GetFullPath(Path.Combine(exeDir, "..", "data"));
            if (Directory.Exists(repoData))
            {
                try
                {
                    string probe = Path.Combine(repoData, ".writetest");
                    File.WriteAllText(probe, "ok");
                    File.Delete(probe);
                    return Path.Combine(repoData, "live_results.json");
                }
                catch { }
            }
        }
        catch { }
        return Path.Combine(dataRoot, "live_results.json");
    }

    // ---- HF token store (local config only, never logged) --------------

    private static string TokenPath(string dataRoot)
    {
        return Path.Combine(dataRoot, "handoff-config.json");
    }

    public static bool HasHfToken(string dataRoot)
    {
        try
        {
            string p = TokenPath(dataRoot);
            if (!File.Exists(p)) return false;
            return File.ReadAllText(p).Contains("hfToken");
        }
        catch { return false; }
    }

    public static string LoadHfToken(string dataRoot)
    {
        try
        {
            string text = File.ReadAllText(TokenPath(dataRoot));
            Match m = Regex.Match(text, "\"hfToken\"\\s*:\\s*\"([^\"]+)\"");
            if (m.Success) return m.Groups[1].Value;
        }
        catch { }
        return "";
    }

    public static bool SaveHfToken(string dataRoot, string token)
    {
        if (!ValidSecret(token)) return false;
        if (!WriteConfigField(dataRoot, "hfToken", token)) return false;
        Program.LogLaunchInfo("setup", "HF token saved to local config");
        return true;
    }

    // ---- Meta cloud key (Settings > Cloud model) ------------------------
    // Same local config file the engine already reads
    // (%LOCALAPPDATA%\Handoff\handoff-config.json), one field per secret.
    // Writes merge: saving one secret never drops the other. The key is
    // never logged and never echoed back; callers show last4 only.

    public static bool HasCloudKey(string dataRoot)
    {
        return LoadCloudKey(dataRoot) != "";
    }

    public static string LoadCloudKey(string dataRoot)
    {
        return ReadConfigField(dataRoot, "cloudKey");
    }

    public static bool SaveCloudKey(string dataRoot, string key)
    {
        if (!ValidSecret(key)) return false;
        if (!WriteConfigField(dataRoot, "cloudKey", key)) return false;
        Program.LogLaunchInfo("setup", "cloud key saved to local config");
        return true;
    }

    public static bool ClearCloudKey(string dataRoot)
    {
        try
        {
            return RemoveConfigField(dataRoot, "cloudKey");
        }
        catch (Exception ex)
        {
            Program.LogLaunch("setup", ex);
            return false;
        }
    }

    public static string CloudKeyLast4(string dataRoot)
    {
        try
        {
            string key = LoadCloudKey(dataRoot);
            if (key == "") return "";
            return key.Substring(Math.Max(0, key.Length - 4));
        }
        catch { return ""; }
    }

    private static bool ValidSecret(string token)
    {
        if (string.IsNullOrEmpty(token) || token.Length > 200) return false;
        foreach (char c in token)
        {
            if (c < 0x21 || c > 0x7e || c == '"' || c == '\\') return false;
        }
        return true;
    }

    private static string ReadConfigField(string dataRoot, string field)
    {
        try
        {
            string text = File.ReadAllText(TokenPath(dataRoot));
            Match m = Regex.Match(text, "\"" + field + "\"\\s*:\\s*\"([^\"]+)\"");
            if (m.Success) return m.Groups[1].Value;
        }
        catch { }
        return "";
    }

    private static bool WriteConfigField(string dataRoot, string field, string value)
    {
        try
        {
            Directory.CreateDirectory(dataRoot);
            string text = "";
            try { text = File.ReadAllText(TokenPath(dataRoot)); } catch { }
            string entry = "\"" + field + "\":\"" + value + "\"";
            Match m = Regex.Match(text, "\"" + field + "\"\\s*:\\s*\"[^\"]*\"");
            if (m.Success)
            {
                text = text.Substring(0, m.Index) + entry + text.Substring(m.Index + m.Length);
            }
            else if (text.Trim().EndsWith("}"))
            {
                int at = text.LastIndexOf('}');
                string head = text.Substring(0, at).TrimEnd();
                text = head + (head.EndsWith("{") ? "" : ",") + entry + "}";
            }
            else
            {
                text = "{" + entry + "}";
            }
            File.WriteAllText(TokenPath(dataRoot), text);
            return true;
        }
        catch (Exception ex)
        {
            Program.LogLaunch("setup", ex);
            return false;
        }
    }

    private static bool RemoveConfigField(string dataRoot, string field)
    {
        try
        {
            string p = TokenPath(dataRoot);
            string text;
            try { text = File.ReadAllText(p); } catch { return true; }
            Match m = Regex.Match(text, "\"?" + field + "\"?\\s*:\\s*\"[^\"]*\"\\s*,?");
            if (m.Success)
            {
                text = (text.Substring(0, m.Index) + text.Substring(m.Index + m.Length))
                    .Replace("{,", "{").Replace(",}", "}");
            }
            File.WriteAllText(p, text);
            return true;
        }
        catch (Exception ex)
        {
            Program.LogLaunch("setup", ex);
            return false;
        }
    }

    // ---- Ollama -------------------------------------------------------

    public static async Task<string> ModelCheckJsonAsync()
    {
        try
        {
            using (HttpClient http = new HttpClient())
            {
                http.Timeout = TimeSpan.FromSeconds(10);
                HttpResponseMessage v = await http.GetAsync("http://127.0.0.1:11434/api/version").ConfigureAwait(false);
                if (!v.IsSuccessStatusCode)
                {
                    return "{\"present\":false,\"error\":\"HTTP " + ((int)v.StatusCode) + "\"}";
                }
                string vtext = await v.Content.ReadAsStringAsync().ConfigureAwait(false);
                Match vm = Regex.Match(vtext, "\"version\"\\s*:\\s*\"([^\"]+)\"");
                string version = vm.Success ? vm.Groups[1].Value : "unknown";
                HttpResponseMessage t = await http.GetAsync("http://127.0.0.1:11434/api/tags").ConfigureAwait(false);
                if (!t.IsSuccessStatusCode)
                {
                    return "{\"present\":true,\"version\":\"" + JsonEscape(version) + "\",\"models\":[],\"error\":\"HTTP " + ((int)t.StatusCode) + "\"}";
                }
                string ttext = await t.Content.ReadAsStringAsync().ConfigureAwait(false);
                List<string> names = new List<string>();
                foreach (Match m in NameField.Matches(ttext))
                {
                    names.Add(m.Groups[1].Value);
                }
                // Test flag for setup-screen verification without touching
                // installed models: pretend one model is missing.
                if (string.Equals(Environment.GetEnvironmentVariable("HANDOFF_MODELS_TEST"), "missing", StringComparison.OrdinalIgnoreCase))
                {
                    names.RemoveAll((n) => n == "llama-guard3:8b");
                }
                StringBuilder b = new StringBuilder();
                b.Append("{\"present\":true,\"version\":\"").Append(JsonEscape(version)).Append("\",\"error\":\"\",\"models\":[");
                for (int i = 0; i < names.Count; i++)
                {
                    if (i > 0) b.Append(",");
                    b.Append("\"").Append(JsonEscape(names[i])).Append("\"");
                }
                b.Append("]}");
                return b.ToString();
            }
        }
        catch (Exception ex)
        {
            return "{\"present\":false,\"error\":\"" + JsonEscape(ex.Message) + "\"}";
        }
    }

    public static bool ModelAllowed(string name)
    {
        foreach (string m in AllowedModels)
        {
            if (string.Equals(m, name, StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
    }

    public static async Task PullModelAsync(string name, Action<string> onLine, CancellationToken ct)
    {
        if (!ModelAllowed(name)) throw new InvalidOperationException("Model is not on the approved list.");
        using (HttpClient http = new HttpClient())
        {
            http.Timeout = Timeout.InfiniteTimeSpan;
            string body = "{\"name\":\"" + JsonEscape(name) + "\",\"stream\":true}";
            using (HttpResponseMessage res = await http.PostAsync(
                "http://127.0.0.1:11434/api/pull",
                new StringContent(body, Encoding.UTF8, "application/json"), ct).ConfigureAwait(false))
            {
                if (!res.IsSuccessStatusCode)
                {
                    string err = "";
                    try { err = await res.Content.ReadAsStringAsync().ConfigureAwait(false); } catch { }
                    throw new InvalidOperationException("Ollama refused the pull (HTTP " + ((int)res.StatusCode) + "). " + err);
                }
                using (System.IO.Stream stream = await res.Content.ReadAsStreamAsync().ConfigureAwait(false))
                using (StreamReader reader = new StreamReader(stream, Encoding.UTF8))
                {
                    string line;
                    while ((line = await reader.ReadLineAsync().ConfigureAwait(false)) != null)
                    {
                        ct.ThrowIfCancellationRequested();
                        if (line.Length > 0) onLine(line);
                    }
                }
            }
        }
    }

    public sealed class RunResult
    {
        public int Code;
        public string Tail = "";
    }

    // Spawn a child with no shell, stream stdout lines, cap stderr tail.
    public static async Task<RunResult> RunProcessAsync(
        string exe, string args, string workDir,
        IDictionary<string, string> extraEnv,
        Action<string> onLine, int timeoutMinutes, CancellationToken ct)
    {
        ProcessStartInfo psi = new ProcessStartInfo();
        psi.FileName = exe;
        psi.Arguments = args ?? "";
        psi.UseShellExecute = false;
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;
        psi.CreateNoWindow = true;
        if (!string.IsNullOrEmpty(workDir)) psi.WorkingDirectory = workDir;
        if (extraEnv != null)
        {
            foreach (KeyValuePair<string, string> kv in extraEnv)
            {
                psi.EnvironmentVariables[kv.Key] = kv.Value;
            }
        }
        StringBuilder err = new StringBuilder();
        using (Process p = new Process())
        {
            p.StartInfo = psi;
            p.OutputDataReceived += (s, e) => { if (e.Data != null) { try { onLine(e.Data); } catch { } } };
            p.ErrorDataReceived += (s, e) =>
            {
                if (e.Data == null) return;
                lock (err)
                {
                    err.AppendLine(e.Data);
                    if (err.Length > 8192) err.Remove(0, err.Length - 8192);
                }
            };
            p.Start();
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
            Task exited = Task.Run(() => { try { p.WaitForExit(); } catch { } });
            Task done = await Task.WhenAny(exited, Task.Delay(TimeSpan.FromMinutes(timeoutMinutes), ct)).ConfigureAwait(false);
            if (done != exited || ct.IsCancellationRequested)
            {
                try { p.Kill(); } catch { }
                ct.ThrowIfCancellationRequested();
                throw new TimeoutException("The operation timed out and was stopped. Nothing left this PC.");
            }
            await exited.ConfigureAwait(false);
            RunResult r = new RunResult();
            r.Code = p.ExitCode;
            lock (err) { r.Tail = err.ToString(); }
            return r;
        }
    }

    public static string LiveArgs(
        string runner, string engineDir, string promptFile,
        string kind, string preset, string file, string dataDir, string logPath)
    {
        StringBuilder b = new StringBuilder();
        b.Append(QuoteArg(runner));
        b.Append(" --engine-dir ").Append(QuoteArg(engineDir));
        b.Append(" --prompt-file ").Append(QuoteArg(promptFile));
        b.Append(" --kind ").Append(QuoteArg(kind ?? "free"));
        if (!string.IsNullOrEmpty(preset)) b.Append(" --preset ").Append(QuoteArg(preset));
        if (!string.IsNullOrEmpty(file)) b.Append(" --file ").Append(QuoteArg(file));
        b.Append(" --data-dir ").Append(QuoteArg(dataDir));
        b.Append(" --log-path ").Append(QuoteArg(logPath));
        return b.ToString();
    }

    public static string ValidatePickedFile(string file, out string error)
    {
        error = "";
        if (string.IsNullOrEmpty(file) || !File.Exists(file))
        {
            error = "File not found.";
            return null;
        }
        string ext = Path.GetExtension(file).ToLowerInvariant();
        bool ok = false;
        foreach (string a in AllowedExtensions)
        {
            if (a == ext) { ok = true; break; }
        }
        if (!ok)
        {
            error = "Only CSV, XLSX, TXT and JSON files are supported.";
            return null;
        }
        try
        {
            if (new FileInfo(file).Length > MaxPickedBytes)
            {
                error = "Files larger than 2 MB are not supported in this build.";
                return null;
            }
        }
        catch
        {
            error = "File could not be read.";
            return null;
        }
        return file;
    }
}
