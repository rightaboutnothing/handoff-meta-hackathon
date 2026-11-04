using System;
using System.Collections.Generic;

// Test-only stand-in for the desktop host's Program logging, so the
// linked host EngineBridge compiles in the test assembly. Records
// messages so tests can prove secrets are never logged.
internal static class Program
{
    internal static readonly List<string> Logged = new List<string>();

    internal static void LogLaunch(string area, Exception ex)
    {
        try { Logged.Add(area + ":" + (ex != null ? ex.GetType().Name : "")); }
        catch { }
    }

    internal static void LogLaunchInfo(string area, string msg)
    {
        try { Logged.Add(area + ":" + msg); }
        catch { }
    }
}
