// Handoff app file locations. The web UI ships in the "app" folder next to
// the exe (xcopy deployment: dist works on its own in any folder). Paths
// resolve from AppContext.BaseDirectory, never from the working directory,
// and nothing is extracted to a cache that could go stale. No sockets.
using System;
using System.IO;

internal static class AppPaths
{
    public const string HostName = "handoff.local";

    public static string ExeDir
    {
        get { return AppContext.BaseDirectory; }
    }

    public static string AppDir
    {
        get { return Path.Combine(ExeDir, "app"); }
    }

    public static string IndexPath
    {
        get { return Path.Combine(AppDir, "index.html"); }
    }

    public static string IndexUrl
    {
        get { return "http://" + HostName + "/index.html"; }
    }

    // Every UI file the window needs at startup. Served through the
    // virtual host mapping, so the list must match the dist/app mirror.
    public static readonly string[] Required = new string[]
    {
        "index.html",
        "styles.css",
        "src/app.js",
        "src/role.mjs",
        "src/engine/engine.mjs",
        "src/engine/config.mjs",
        "src/engine/mock-engine.mjs",
        "src/engine/models.mjs",
        "src/presets.mjs",
        "src/savings-view.mjs",
        "data/savings.json",
        "assets/handoff-mark.svg",
        "assets/handoff-logo.svg",
        "assets/handoff-logo-dark.svg",
        "assets/logo.png",
    };
    // Optional: tools/render-titlebar-logo.py can add
    // assets/titlebar-logo.png (approved dark lockup raster). The bar shows
    // a clean text name when it is absent.

    // First required file missing from dist/app, or null when complete.
    public static string MissingRequired()
    {
        foreach (string rel in Required)
        {
            string full = Path.Combine(AppDir,
                rel.Replace('/', Path.DirectorySeparatorChar));
            if (!File.Exists(full))
            {
                return full;
            }
        }
        return null;
    }
}
