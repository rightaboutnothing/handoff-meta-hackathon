# Build helper. Renders the Handoff mark only (assets/handoff-mark.svg
# geometry: two rounded bars, #0C6CFF and #50ADFF, rotated 24 degrees; no
# wordmark text, so it stays readable at taskbar sizes) with PIL at high
# resolution, then writes assets/handoff.png (512 px), assets/handoff.ico
# (16, 20, 24, 32, 40, 48, 64, 256 px, transparent) and a side-by-side
# preview of every size at .logs/icon-preview.png.
# The mark is scaled so its bounding box fills ~80% of each square and is
# centred; tiny sizes get alpha-halo cleanup for crisp edges.
# Run from the repo root: python tools/make-handoff-icon.py
import io
import pathlib
import struct

from PIL import Image, ImageDraw

ROOT = pathlib.Path("C:/PROJECTS/Handoff_App")
SUPER = 32  # supersample factor against the 64-unit viewBox
BLUE = (12, 108, 255, 255)
SKY = (80, 173, 255, 255)
SIZES = (16, 20, 24, 32, 40, 48, 64, 256)
FILL = 0.80  # mark bounding box spans ~80% of each square


def bar(color, x, cx):
    layer = Image.new("RGBA", (64 * SUPER, 64 * SUPER), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle(
        [x * SUPER, 14 * SUPER, (x + 17) * SUPER, 50 * SUPER],
        radius=int(8.5 * SUPER),
        fill=color,
    )
    # PIL rotates counter-clockwise; SVG rotate() goes clockwise.
    return layer.rotate(-24, resample=Image.BICUBIC, center=(cx * SUPER, 32 * SUPER))


def fit_mark(mark):
    bbox = mark.getbbox()
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    side = mark.width
    scale = FILL * side / max(w, h)
    grown = mark.resize(
        (int(round(mark.width * scale)), int(round(mark.height * scale))),
        Image.LANCZOS,
    )
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    gb = grown.getbbox()
    canvas.alpha_composite(
        grown,
        (int(round((side - (gb[2] - gb[0])) / 2)) - gb[0],
         int(round((side - (gb[3] - gb[1])) / 2)) - gb[1]),
    )
    return canvas


def crisp_small(img):
    # Kill sub-visible halo pixels so 16/20/24 px edges stay sharp.
    px = img.load()
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = px[x, y]
            if a < 10:
                px[x, y] = (r, g, b, 0)
    return img


def bmp_entry(img):
    # Classic BMP ICO frame: BITMAPINFOHEADER (double height) + bottom-up
    # 32bpp BGRA pixels + 1bpp AND mask (1 where transparent).
    s = img.width
    px = img.load()
    xor = bytearray()
    mask_bits = bytearray()
    for y in range(s - 1, -1, -1):
        row_mask = 0
        bits = 0
        for x in range(s):
            r, g, b, a = px[x, y]
            xor += struct.pack("BBBB", b, g, r, a)
            row_mask = (row_mask << 1) | (1 if a < 128 else 0)
            bits += 1
            if bits == 8:
                mask_bits.append(row_mask)
                row_mask = 0
                bits = 0
        if bits:
            mask_bits.append(row_mask << (8 - bits))
        while len(mask_bits) % 4:
            mask_bits.append(0)
    dib = struct.pack("<IIIHHIIIIII", 40, s, 2 * s, 1, 32, 0,
                      len(xor) + len(mask_bits), 0, 0, 0, 0)
    return dib + bytes(xor) + bytes(mask_bits)


def png_entry(img):
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


def write_ico(path, images):
    # Manual ICO writer: PIL's saver would re-downscale the base image
    # itself, dropping the per-size crisp_small cleanup, so entries are
    # packed here. 256 px ships as PNG (required above 255-byte width),
    # the rest as classic BMP frames.
    blobs = []
    for img in images:
        blobs.append(png_entry(img) if img.width >= 256 else bmp_entry(img))
    head = struct.pack("<HHH", 0, 1, len(blobs))
    offset = 6 + 16 * len(blobs)
    for img, blob in zip(images, blobs):
        w = img.width if img.width < 256 else 0
        head += struct.pack("<BBBBHHII", w, w, 0, 0, 1, 32,
                            len(blob), offset)
        offset += len(blob)
    with open(path, "wb") as f:
        f.write(head)
        for blob in blobs:
            f.write(blob)


def preview(sizes, rendered):
    tile = 32
    gap = 24
    label_h = 28
    widths = [max(s, tile) for s in sizes]
    total_w = sum(widths) + gap * (len(sizes) + 1)
    total_h = max(max(sizes), tile) + label_h + gap * 2 + 20
    sheet = Image.new("RGBA", (total_w, total_h), (11, 13, 18, 255))
    d = ImageDraw.Draw(sheet)
    x = gap
    for s, img in zip(sizes, rendered):
        cell_w, cell_h = max(s, tile), max(max(sizes), tile)
        ox = x + (cell_w - s) // 2
        oy = gap + 20 + (cell_h - s) // 2
        sheet.alpha_composite(img, (ox, oy))
        d.text((x + cell_w // 2 - 12, gap + 20 + cell_h + 6), str(s),
               fill=(139, 147, 167, 255))
        x += cell_w + gap
    out = ROOT / ".logs" / "icon-preview.png"
    out.parent.mkdir(exist_ok=True)
    sheet.save(out)
    return out


def main():
    mark = Image.alpha_composite(bar(BLUE, 14, 22.5), bar(SKY, 33.5, 42))
    mark = fit_mark(mark)
    png512 = mark.resize((512, 512), Image.LANCZOS)
    png512.save(ROOT / "assets" / "handoff.png")
    rendered = []
    for s in SIZES:
        img = mark.resize((s, s), Image.LANCZOS)
        if s <= 24:
            img = crisp_small(img)
        rendered.append(img)
    write_ico(ROOT / "assets" / "handoff.ico", rendered)
    # Re-read each size back from the written ico so the preview shows the
    # exact bytes that ship (BMP vs PNG entries per size).
    with Image.open(ROOT / "assets" / "handoff.ico") as ico:
        want = sorted(ico.info.get("sizes", []))
        assert [s for s, _ in want] == sorted(SIZES), want
        back = []
        for s in SIZES:
            ico.size = (s, s)
            back.append(ico.copy().convert("RGBA"))
    shot = preview(SIZES, back)
    print("wrote assets/handoff.png (512) and assets/handoff.ico",
          list(SIZES))
    print("wrote", shot)


if __name__ == "__main__":
    main()
