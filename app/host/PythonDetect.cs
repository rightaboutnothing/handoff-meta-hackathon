using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

// Pure Python-locator policy, mirrored from tools/python-detect.mjs:
// the py launcher's newest 3.12+ install wins, the WindowsApps alias is
// skipped, and versions compare as major/minor NUMBERS (3.14 > 3.12).
// No processes here, so the C# suite covers every rule directly.
internal static class PythonDetect
{
    internal static bool TryParsePythonVersion(string text, out int major, out int minor)
    {
        major = 0;
        minor = 0;
        try
        {
            Match m = Regex.Match(text ?? "", @"Python\s+(\d+)\.(\d+)");
            if (!m.Success) return false;
            if (!int.TryParse(m.Groups[1].Value, out major)) { major = 0; return false; }
            if (!int.TryParse(m.Groups[2].Value, out minor)) { major = 0; minor = 0; return false; }
            return true;
        }
        catch { major = 0; minor = 0; return false; }
    }

    internal static bool MeetsMinimum(int major, int minor)
    {
        return major > 3 || (major == 3 && minor >= 12);
    }

    internal static bool IsAliasPath(string p)
    {
        try
        {
            return p != null &&
                p.IndexOf("WindowsApps", StringComparison.OrdinalIgnoreCase) >= 0;
        }
        catch { return false; }
    }

    // Parse `py -0p` output; real lines look like
    // ` -V:3.14-64        C:\Python314\python.exe *`.
    // Returns the newest >= 3.12 path, preferring the starred default on
    // ties, or null when nothing qualifies.
    internal static string PickPyLauncherPython(IEnumerable<string> lines)
    {
        string best = null;
        int bestMajor = -1;
        int bestMinor = -1;
        bool bestStar = false;
        if (lines == null) return null;
        foreach (string raw in lines)
        {
            try
            {
                string line = raw ?? "";
                Match v = Regex.Match(line, @"-V:(\d+)\.(\d+)");
                if (!v.Success) v = Regex.Match(line, @"(\d+)\.(\d+)");
                if (!v.Success) continue;
                int major;
                int minor;
                if (!int.TryParse(v.Groups[1].Value, out major)) continue;
                if (!int.TryParse(v.Groups[2].Value, out minor)) continue;
                if (!MeetsMinimum(major, minor)) continue;
                Match p = Regex.Match(line, @"([A-Za-z]:\\[^""\r\n]*?\.exe)",
                    RegexOptions.IgnoreCase);
                string path = p.Success ? p.Groups[1].Value : null;
                if (path == null)
                {
                    string[] toks = line.Trim().Split(
                        new char[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
                    if (toks.Length == 0) continue;
                    string last = toks[toks.Length - 1].TrimEnd('*');
                    if (last.Length < 4 || last[1] != ':') continue;
                    path = last;
                }
                else
                {
                    path = path.TrimEnd('*');
                }
                if (IsAliasPath(path)) continue;
                bool star = line.TrimEnd().EndsWith("*");
                if (best == null || major > bestMajor ||
                    (major == bestMajor && minor > bestMinor) ||
                    (major == bestMajor && minor == bestMinor && star && !bestStar))
                {
                    best = path;
                    bestMajor = major;
                    bestMinor = minor;
                    bestStar = star;
                }
            }
            catch { }
        }
        return best;
    }
}
