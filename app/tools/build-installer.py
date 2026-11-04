# Build helper. Packs dist/ into a single self-installing
# dist/HandoffSetup.exe: zips dist, embeds it in the setup project, compiles
# with MSBuild (offline, VS tools only). No network calls.
# Run from the repo root, after tools/build-dist.py:
#   python tools/build-dist.py
#   python tools/build-installer.py
import pathlib
import shutil
import subprocess
import zipfile

ROOT = pathlib.Path("C:/PROJECTS/Handoff_App")
DIST = ROOT / "dist"
SETUP = ROOT / "setup"
PAYLOAD = SETUP / "payload.zip"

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
    exe = DIST / "Handoff.exe"
    if not exe.is_file():
        raise SystemExit("dist/Handoff.exe is missing; run tools/build-dist.py first")
    if PAYLOAD.exists():
        PAYLOAD.unlink()
    with zipfile.ZipFile(PAYLOAD, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for f in sorted(DIST.rglob("*")):
            if not f.is_file():
                continue
            if f.name == "HandoffSetup.exe":
                continue
            z.write(f, f.relative_to(DIST).as_posix())
    print("payload:", PAYLOAD.stat().st_size, "bytes")
    msbuild = find_msbuild()
    env = dict(__import__("os").environ)
    tmp = ROOT / ".tmp"
    tmp.mkdir(exist_ok=True)
    env["TMP"] = env["TEMP"] = str(tmp)
    subprocess.run(
        [msbuild, "setup\\HandoffSetup.csproj", "/p:Configuration=Release",
         "/verbosity:minimal"],
        cwd=str(ROOT),
        env=env,
        check=True,
    )
    built = SETUP / "bin" / "Release" / "HandoffSetup.exe"
    if not built.is_file():
        raise SystemExit("setup build produced no exe")
    shutil.copy2(built, DIST / "HandoffSetup.exe")
    print("installer:", (DIST / "HandoffSetup.exe").stat().st_size, "bytes")
    PAYLOAD.unlink()
    for d in (SETUP / "bin", SETUP / "obj"):
        if d.exists():
            shutil.rmtree(d)


if __name__ == "__main__":
    main()
