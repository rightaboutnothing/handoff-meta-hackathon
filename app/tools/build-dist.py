# Build helper. Assembles dist/ from scratch: compiles the launcher with
# MSBuild (offline, VS tools only), ships the WebView2 loader DLLs next to
# the exe, and mirrors the web UI into dist/app. dist then works on its own
# in any folder. No network calls.
# Run from the repo root: python tools/build-dist.py
import pathlib
import shutil
import subprocess

ROOT = pathlib.Path("C:/PROJECTS/Handoff_App")
DIST = ROOT / "dist"
APP = DIST / "app"

UI_FILES = [
    "index.html",
    "styles.css",
    "src/app.js",
    "src/role.mjs",
    "src/engine/engine.mjs",
    "src/engine/config.mjs",
    "src/engine/mock-engine.mjs",
    "src/engine/models.mjs",
    "src/engine/cloud.mjs",
    "src/presets.mjs",
    "src/live-log.mjs",
    "src/savings-view.mjs",
    "tools/live-run.mjs",
    "tools/python-detect.mjs",
    "tools/fetch-prompt-guard.py",
    "data/savings.json",
    "data/samples/customers.csv",
    "data/samples/delivery-notes.txt",
    "assets/handoff-mark.svg",
    "assets/handoff-logo.svg",
    "assets/handoff-logo-dark.svg",
    "assets/logo.png",
]
# The native title bar is a bare drag area by design, so no titlebar art
# is shipped. (tools/render-titlebar-logo.py is kept for manual use only.)

MSBUILD_CANDIDATES = [
    "C:/Program Files/Microsoft Visual Studio/18/Community/MSBuild/Current/Bin/MSBuild.exe",
    "C:/Program Files/Microsoft Visual Studio/2022/Community/MSBuild/Current/Bin/MSBuild.exe",
    "C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools/MSBuild/Current/Bin/MSBuild.exe",
    "C:/Program Files/Microsoft Visual Studio/2022/BuildTools/MSBuild/Current/Bin/MSBuild.exe",
]


def find_msbuild():
    for c in MSBUILD_CANDIDATES:
        if pathlib.Path(c).is_file():
            return c
    found = list(ROOT.glob("tools/msbuild-path.txt"))
    if found:
        p = found[0].read_text(encoding="utf-8").strip()
        if p and pathlib.Path(p).is_file():
            return p
    raise SystemExit("MSBuild not found; record its path in tools/msbuild-path.txt")


def main():
    msbuild = find_msbuild()
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir(parents=True)
    env = dict(__import__("os").environ)
    tmp = ROOT / ".tmp"
    tmp.mkdir(exist_ok=True)
    env["TMP"] = env["TEMP"] = str(tmp)
    subprocess.run(
        [msbuild, "host\\Handoff.csproj", "/p:Configuration=Release",
         "/verbosity:minimal"],
        cwd=str(ROOT),
        env=env,
        check=True,
    )
    shutil.copy2(ROOT / "host" / "lib" / "WebView2Loader.dll", DIST)
    APP.mkdir(parents=True)
    for rel in UI_FILES:
        src = ROOT / rel.replace("/", "\\")
        if not src.is_file():
            raise SystemExit("missing UI file: " + rel)
        dst = APP / rel.replace("/", "\\")
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
    names = sorted(p.name for p in DIST.iterdir())
    print("dist:", ", ".join(names))
    print("dist/app files:", sum(1 for _ in APP.rglob("*") if _.is_file()))


if __name__ == "__main__":
    main()
