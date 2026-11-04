# Throwaway screenshot helper. Inlines all CSS and JS into one file so that
# headless Chrome can render the app from file:// with no local server.
# NOT part of the deliverable.
import re, pathlib

ROOT = pathlib.Path("C:/PROJECTS/Handoff_App")

html = (ROOT / "index.html").read_text(encoding="utf-8")
css = (ROOT / "styles.css").read_text(encoding="utf-8")
config = (ROOT / "src/engine/config.mjs").read_text(encoding="utf-8")
mock = (ROOT / "src/engine/mock-engine.mjs").read_text(encoding="utf-8")
engine = (ROOT / "src/engine/engine.mjs").read_text(encoding="utf-8")
app = (ROOT / "src/app.js").read_text(encoding="utf-8")

def strip_mods(src):
    src = re.sub(r'^import[^\n]*\n', '', src, flags=re.M)
    src = src.replace("export async function", "async function")
    src = src.replace("export function", "function")
    src = src.replace("export const", "const")
    return src

NAMES = ["engineName", "checkInjection", "checkSafety", "rewritePrivacy",
         "finalCheck", "sendToCloud", "inboundCheck", "restore",
         "runPipeline", "canOverride", "loadSavings"]

mock_ns = strip_mods(mock)
for n in NAMES:
    mock_ns = re.sub(r'\bfunction %s\(' % n, 'function mock_%s(' % n, mock_ns)
for n in NAMES:
    mock_ns = re.sub(r'(?<![\w.$])\b%s\b' % n, 'mock_' + n, mock_ns)

engine_ns = strip_mods(engine)
for n in NAMES:
    engine_ns = engine_ns.replace('mock.' + n, 'mock_' + n)
engine_ns = engine_ns.replace('return mock;', 'return MOCK;')
ns = 'const MOCK = {%s};' % ', '.join('%s: mock_%s' % (n, n) for n in NAMES)

savings_view = strip_mods((ROOT / "src" / "savings-view.mjs").read_text(encoding="utf-8"))

js = "\n".join([strip_mods(config), mock_ns, engine_ns, ns, savings_view,
                strip_mods(app).replace("engine.", "")])

# Captures run from file://, where file fetch is blocked. Point the savings
# fetch at an inline data URL instead. Product code is untouched.
import json as _json
import urllib.parse as _up
_sj = _json.dumps(_json.loads((ROOT / "data" / "savings.json").read_text(encoding="utf-8")))
_dataurl = "data:application/json," + _up.quote(_sj, safe="")
js = js.replace('new URL("data/savings.json", document.baseURI)', '"%s"' % _dataurl)

html = html.replace('<link rel="stylesheet" href="styles.css">',
                    "<style>\n" + css + "\n</style>")
html = html.replace('<script type="module" src="src/app.js"></script>',
                    "<script>\n" + js + "\n</script>")
# Freeze transitions/animations in captures only, so screenshots show end
# states deterministically. Never part of the shipped product.
html = html.replace("</head>",
                    "<style>*{transition:none!important;animation:none!important}</style></head>")

out = ROOT / "screenshots" / "bundle.html"
out.write_text(html, encoding="utf-8")
print("wrote", out, len(html), "bytes")

# Mirror brand assets next to the bundle so relative paths resolve.
import shutil
dest = ROOT / "screenshots" / "assets"
shutil.rmtree(dest, ignore_errors=True)
shutil.copytree(ROOT / "assets", dest)
dest = ROOT / "screenshots" / "data"
shutil.rmtree(dest, ignore_errors=True)
shutil.copytree(ROOT / "data", dest)
print("mirrored assets")
