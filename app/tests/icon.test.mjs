// Icon regression tests: the mark-only assets/handoff.ico (16, 20, 24,
// 32, 40, 48, 64, 256 px, no wordmark) is embedded in both shipped exes,
// Uninstall.exe inherits it as a byte copy, the yellow-letter placeholder
// is gone, and the wordmark survives only where it belongs (sidebar,
// setup welcome). Run with:
//   node --test tests/icon.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f, enc) => readFileSync(join(root, f), enc);
const WANT = [16, 20, 24, 32, 40, 48, 64, 256];

function icoEntries(buf) {
  assert.equal(buf.readUInt16LE(0), 0, "ico reserved header");
  assert.equal(buf.readUInt16LE(2), 1, "ico type header");
  const n = buf.readUInt16LE(4);
  const out = [];
  for (let i = 0; i < n; i++) {
    const o = 6 + i * 16;
    out.push({
      size: buf[o] || 256,
      // entry layout: bytes 8..11 hold the size, bytes 12..15 the offset.
      bytes: buf.subarray(buf.readUInt32LE(o + 12), buf.readUInt32LE(o + 12) + buf.readUInt32LE(o + 8)),
    });
  }
  return out;
}

test("handoff.ico carries every required size with transparency", () => {
  const entries = icoEntries(read("assets/handoff.ico"));
  assert.deepEqual(entries.map((e) => e.size).sort((a, b) => a - b), WANT);
  for (const e of entries) {
    assert.ok(e.bytes.length > 100, "size " + e.size + " is not empty");
  }
  const big = entries.find((e) => e.size === 256).bytes;
  assert.ok(big.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    "256 px entry is PNG-compressed with alpha");
});

test("handoff.png is the 512 px master artwork", () => {
  const buf = read("assets/handoff.png");
  assert.ok(buf.readUInt32BE(12) === 0x49484452, "PNG IHDR present");
  assert.equal(buf.readUInt32BE(16), 512, "master is 512 wide");
  assert.equal(buf.readUInt32BE(20), 512, "master is 512 tall");
  assert.equal(buf[25], 6, "master keeps its alpha channel");
});

for (const exe of ["dist/Handoff.exe", "dist/HandoffSetup.exe"]) {
  test(exe + " embeds the mark icon verbatim", {
    skip: !existsSync(join(root, exe)) && exe + " not built yet",
  }, () => {
    const entries = icoEntries(read("assets/handoff.ico"));
    const bin = read(exe);
    for (const e of entries) {
      assert.ok(bin.includes(e.bytes), exe + " is missing the " + e.size + " px entry");
    }
  });
}

test("Uninstall.exe inherits the icon as a byte copy", () => {
  const cs = read("setup/SetupForm.cs", "utf8");
  assert.ok(cs.includes("File.Copy(Assembly.GetExecutingAssembly().Location, uninstallExe, true)"),
    "uninstaller is the setup exe itself, so it carries the same icon");
  assert.ok(!cs.includes("app.ico"), "no placeholder path in the installer");
});

test("placeholder icon is gone from the build", () => {
  assert.ok(!existsSync(join(root, "host/app.ico")), "host/app.ico is deleted");
  assert.ok(!existsSync(join(root, "tools/make-icon.py")), "obsolete generator is deleted");
  for (const f of ["host/Handoff.csproj", "setup/HandoffSetup.csproj",
    "setup/SetupForm.cs", "setup/Program.cs", "setup/Prereqs.cs", "tools/build-dist.py",
    "tools/build-installer.py", "tools/make-handoff-icon.py"]) {
    assert.ok(!read(f, "utf8").includes("app.ico"), f + " never names the placeholder");
  }
});

test("wordmark lives only in the sidebar and setup welcome", () => {
  const html = read("index.html", "utf8");
  assert.ok(html.includes("handoff-logo-dark.svg"), "sidebar keeps the full wordmark");
  const host = read("host/MainForm.cs", "utf8");
  assert.ok(!host.includes("logo.png"), "native chrome shows no wordmark image");
  assert.ok(host.includes("Bare slim drag area"), "title bar stays bare");
  const setup = read("setup/SetupForm.cs", "utf8") + read("setup/SetupWizard.cs", "utf8");
  assert.ok(setup.includes('MakeLabel("Handoff"'), "setup welcome keeps the wordmark");
  assert.ok(setup.includes("ExtractAssociatedIcon"), "setup brand uses the embedded mark");
});

// Wordmark ink from assets/handoff-logo.svg (#233147): any opaque pixel
// near it means text leaked into the icon.
const INK = [0x23, 0x31, 0x47];
const nearInk = (r, g, b) =>
  Math.abs(r - INK[0]) < 48 && Math.abs(g - INK[1]) < 48 &&
  Math.abs(b - INK[2]) < 56;
const nearBlue = (r, g, b) =>
  (Math.abs(r - 0x0c) < 60 && Math.abs(g - 0x6c) < 70 && b > 0xaa) ||
  (Math.abs(r - 0x50) < 70 && Math.abs(g - 0xad) < 70 && b > 0xaa);

// Decode one ico entry to top-down RGBA pixels (BMP frames and PNGs).
function decodeEntry(e) {
  const blob = e.bytes;
  if (blob[0] === 0x89 && blob[1] === 0x50) return decodePng(blob);
  assert.equal(blob.readUInt32LE(0), 40, e.size + "px BMP header is 40 bytes");
  assert.equal(blob.readInt32LE(4), e.size, "BMP width matches");
  assert.equal(blob.readInt32LE(8), e.size * 2, "BMP height is doubled");
  assert.equal(blob.readUInt16LE(14), 32, "BMP is 32bpp");
  const px = Buffer.alloc(e.size * e.size * 4);
  const rowBytes = e.size * 4;
  for (let y = 0; y < e.size; y++) {
    const src = 40 + (e.size - 1 - y) * rowBytes;
    for (let x = 0; x < e.size; x++) {
      const s = src + x * 4, d = (y * e.size + x) * 4;
      px[d] = blob[s + 2]; px[d + 1] = blob[s + 1];
      px[d + 2] = blob[s]; px[d + 3] = blob[s + 3];
    }
  }
  return { size: e.size, px };
}

function decodePng(blob) {
  assert.deepEqual([...blob.subarray(0, 8)],
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "PNG magic");
  let pos = 8, w = 0, h = 0;
  const idat = [];
  while (pos < blob.length) {
    const len = blob.readUInt32BE(pos), type = blob.toString("ascii", pos + 4, pos + 8);
    const data = blob.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      assert.equal(data[8], 8, "8-bit PNG");
      assert.equal(data[9], 6, "RGBA PNG");
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    pos += 12 + len;
  }
  const rawPx = inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(w * h * 4);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const f = rawPx[p++];
    for (let x = 0; x < w; x++) {
      const d = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) {
        let v = rawPx[p + c];
        const left = x ? px[d - 4 + c] : 0;
        const up = y ? px[d - w * 4 + c] : 0;
        const upLeft = x && y ? px[d - w * 4 - 4 + c] : 0;
        if (f === 1) v = (v + left) & 255;
        else if (f === 2) v = (v + up) & 255;
        else if (f === 3) v = (v + ((left + up) >> 1)) & 255;
        else if (f === 4) {
          const q = left + up - upLeft, pa = Math.abs(q - left),
            pb = Math.abs(q - up), pc = Math.abs(q - upLeft);
          v = (v + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft)) & 255;
        }
        px[d + c] = v;
      }
      p += 4;
    }
  }
  return { size: w, px };
}

test("every ico size is mark-only: no wordmark ink, blue bars present", () => {
  for (const e of icoEntries(read("assets/handoff.ico"))) {
    const { size, px } = decodeEntry(e);
    let ink = 0, blue = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 128) continue;
      if (nearInk(px[i], px[i + 1], px[i + 2])) ink++;
      else if (nearBlue(px[i], px[i + 1], px[i + 2])) blue++;
    }
    assert.equal(ink, 0, size + "px has no wordmark-coloured pixels");
    assert.ok(blue > 10, size + "px shows the blue mark (" + blue + " px)");
  }
});

test("generator emits the same 8 sizes from bars only", () => {
  const gen = read("tools/make-handoff-icon.py", "utf8");
  assert.ok(gen.includes("SIZES = (16, 20, 24, 32, 40, 48, 64, 256)"),
    "generator size list matches the contract");
  assert.ok(!gen.includes("translate("), "generator draws bars, no glyph paths");
});

test("every exe takes the ico through ApplicationIcon", () => {
  const host = read("host/Handoff.csproj", "utf8");
  assert.ok(host.includes("<ApplicationIcon>..\\assets\\handoff.ico</ApplicationIcon>"),
    "Handoff.exe embeds handoff.ico");
  assert.ok(read("host/MainForm.cs", "utf8").includes("ExtractAssociatedIcon(Application.ExecutablePath)"),
    "app window/taskbar takes the exe icon");
  const setup = read("setup/HandoffSetup.csproj", "utf8");
  assert.ok(setup.includes("<ApplicationIcon>..\\assets\\handoff.ico</ApplicationIcon>"),
    "HandoffSetup.exe embeds handoff.ico");
  assert.ok(setup.includes("<LogicalName>handoff.ico</LogicalName>"),
    "ico ships as an embedded resource for Form.Icon");
  const form = read("setup/SetupForm.cs", "utf8");
  assert.ok(form.includes("k.SetValue(\"DisplayIcon\", InstalledExe(dir) + \",0\")"),
    "Apps & Features shows the installed exe icon");
  assert.ok(form.includes("new object[] { exe + \",0\" }"),
    "Start menu and desktop shortcuts take the exe icon");
});
