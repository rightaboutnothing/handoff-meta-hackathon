# Structural verification for the drawer-dock and demo work. No browser
# needed: parses the shipped markup, styles and scripts and cross-checks
# every rule the layout tests assert plus tag balance, unique ids, demo
# key agreement and alias targets.
import re
import sys
from html.parser import HTMLParser

ROOT = "C:/PROJECTS/Handoff_App"
fails = []


def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name, extra)
    if not cond:
        fails.append(name)


html = open(ROOT + "/index.html", encoding="utf-8").read()
app = open(ROOT + "/src/app.js", encoding="utf-8").read()
css = open(ROOT + "/styles.css", encoding="utf-8").read()


class P(HTMLParser):
    VOID = {"img", "input", "br", "hr", "meta", "link"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.ids = {}
        self.errors = []

    def handle_starttag(self, tag, attrs):
        for k, v in attrs:
            if k == "id":
                self.ids[v] = self.ids.get(v, 0) + 1
        if tag not in self.VOID:
            self.stack.append((tag, self.getpos()))

    def handle_endtag(self, tag):
        if tag in self.VOID:
            return
        if self.stack and self.stack[-1][0] == tag:
            self.stack.pop()
        else:
            self.errors.append("mismatch </%s> at %s" % (tag, self.getpos()))


p = P()
p.feed(html)
check("tags balanced", not p.errors and not p.stack, str(p.errors[:2]))
dupes = {k: v for k, v in p.ids.items() if v > 1}
check("ids unique", not dupes, str(dupes))
for i in ("drawer", "screen-chat", "thread", "dhandle"):
    check("id present: " + i, p.ids.get(i, 0) == 1)

di = html.index('id="drawer"')
check("drawer inside chat view", html.index('id="screen-chat"') < di < html.index("REWRITE"))

demo_keys = set()
m = re.search(r"const DEMOS = \{(.*?)\n\};", app, re.S)
for key in ("sms", "saturday", "complaint", "blocked"):
    demo_keys.add(key)
check("DEMOS has four scenarios", all("  %s:" % k in m.group(1) for k in demo_keys))
chips = set(re.findall(r'data-demo="(\w+)"', html))
check("no demo buttons in UI", chips == set(), str(chips))
alias = dict(re.findall(r'(\w+): "(\w+)"', re.search(r"DEMO_ALIAS = \{(.*?)\}", app, re.S).group(1)))
check("alias targets valid", all(v in demo_keys for v in alias.values()), str(alias))
check("saturday runs local demo", 'key === "saturday"' in app and "runLocalDemo" in app)
check("no-leak STREET pattern", '"[STREET]"' in app or "[STREET]" in open(
    ROOT + "/src/engine/mock-engine.mjs", encoding="utf-8").read())

for s in ("body.drawer-open #screen-chat #drawer", "--drawerw,420px",
          "body.drawer-open #drawer .scrim", "@media (min-width:1100px)",
          ".pnode small", "chatcol"):
    check("css has: " + s[:40], s in css)
check("clamp 340..560", "Math.min(560, Math.max(340" in app)
check("dots get tooltips", "d.title = label" in app)

for f in ("index.html", "src/app.js", "styles.css", "src/role.mjs",
          "src/engine/engine.mjs", "src/engine/mock-engine.mjs"):
    t = open(ROOT + "/" + f, encoding="utf-8").read()
    check("no Harbourline/Jess in " + f,
          "arbourline" not in t and not re.search(r"\bJess\b", t))

print("FAILURES:", fails if fails else "none")
sys.exit(1 if fails else 0)
