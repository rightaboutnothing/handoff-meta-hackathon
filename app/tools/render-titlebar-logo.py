# Build helper. Renders the approved dark lockup SVG to a PNG tile on the
# exact native title bar color, so the WinForms title bar can show the real
# artwork (WinForms cannot render SVG) with a seamless join.
# Run from the repo root: python tools/render-titlebar-logo.py
import pathlib
import subprocess

ROOT = pathlib.Path("C:/PROJECTS/Handoff_App")
CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe"
BAR = "#1F2A37"
W = 490  # 2x of the 245x64 viewBox

html = (
    "<!DOCTYPE html><html><head><meta charset=\"utf-8\"></head>"
    '<body style="margin:0;background:' + BAR + '">'
    '<img src="file:///C:/PROJECTS/Handoff_App/MockUp%20Files/handoff-logo-dark.svg" '
    'style="width:' + str(W) + 'px;display:block"></body></html>'
)
tmp = ROOT / ".tmp"
tmp.mkdir(exist_ok=True)
src = tmp / "titlebar-src.html"
out = tmp / "titlebar-shot.png"
src.write_text(html, encoding="utf-8")
subprocess.run(
    [CHROME, "--headless", "--no-first-run", "--no-default-browser-check",
     "--disable-gpu", "--disable-dev-shm-usage", "--hide-scrollbars",
     "--window-size=%d,%d" % (W, W * 64 // 245),
     "--screenshot=%s" % out, "file:///%s" % src.as_posix()],
    check=True,
    timeout=120,
)
print("shot", out, out.stat().st_size, "bytes")
