# Build helper shared by render-titlebar-logo.py.
# Minimal PNG support with no third-party libraries: decode 8-bit
# non-interlaced RGB/RGBA, box-resample with alpha, encode RGBA,
# write multi-entry .ico files, sample pixels. Throws on anything else.
import struct
import zlib


def _chunks(data):
    pos = 8
    while pos < len(data):
        ln = struct.unpack(">I", data[pos:pos + 4])[0]
        typ = data[pos + 4:pos + 8]
        yield typ, data[pos + 8:pos + 8 + ln]
        pos += 12 + ln


def decode(path):
    data = open(path, "rb").read()
    assert data[:8] == b"\x89PNG\r\n\x1a\n", "not a png: " + path
    w = h = bit = ctype = inter = None
    idat = b""
    for typ, body in _chunks(data):
        if typ == b"IHDR":
            w, h, bit, ctype, comp, filt, inter = struct.unpack(">IIBBBBB", body)
        elif typ == b"IDAT":
            idat += body
    assert bit == 8 and ctype in (2, 6) and inter == 0, "need RGB/RGBA8: " + path
    ch = 3 if ctype == 2 else 4
    raw = zlib.decompress(idat)
    stride = w * ch
    out = bytearray(w * h * ch)
    prev = bytearray(stride)
    pos = 0
    for y in range(h):
        f = raw[pos]
        pos += 1
        line = bytearray(raw[pos:pos + stride])
        pos += stride
        if f == 1:  # Sub
            for i in range(ch, stride):
                line[i] = (line[i] + line[i - ch]) & 255
        elif f == 2:  # Up
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 255
        elif f == 3:  # Average
            for i in range(stride):
                a = line[i - ch] if i >= ch else 0
                line[i] = (line[i] + ((a + prev[i]) >> 1)) & 255
        elif f == 4:  # Paeth
            for i in range(stride):
                a = line[i - ch] if i >= ch else 0
                b = prev[i]
                c = prev[i - ch] if i >= ch else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[i] = (line[i] + pr) & 255
        elif f != 0:
            raise ValueError("bad filter")
        out[y * stride:(y + 1) * stride] = line
        prev = line
    return w, h, ch, bytes(out)


def encode_rgba(w, h, px):
    stride = w * 4
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        raw += px[y * stride:(y + 1) * stride]
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    out = [b"\x89PNG\r\n\x1a\n"]
    for typ, body in ((b"IHDR", ihdr), (b"IDAT", zlib.compress(bytes(raw)))):
        out.append(struct.pack(">I", len(body)) + typ + body +
                   struct.pack(">I", zlib.crc32(typ + body) & 0xFFFFFFFF))
    out.append(struct.pack(">I", 0) + b"IEND" +
               struct.pack(">I", zlib.crc32(b"IEND") & 0xFFFFFFFF))
    return b"".join(out)


def to_rgba(w, h, ch, px):
    if ch == 4:
        return w, h, px
    out = bytearray(w * h * 4)
    for i in range(w * h):
        out[i * 4:i * 4 + 3] = px[i * 3:i * 3 + 3]
        out[i * 4 + 3] = 255
    return w, h, bytes(out)


def resize_box(w, h, px, dw, dh):
    out = bytearray(dw * dh * 4)
    for y in range(dh):
        y0 = y * h // dh
        y1 = max(y0 + 1, (y + 1) * h // dh)
        for x in range(dw):
            x0 = x * w // dw
            x1 = max(x0 + 1, (x + 1) * w // dw)
            rs = gs = bs = aas = n = 0
            for sy in range(y0, y1):
                for sx in range(x0, x1):
                    o = (sy * w + sx) * 4
                    a = px[o + 3]
                    rs += px[o] * a
                    gs += px[o + 1] * a
                    bs += px[o + 2] * a
                    aas += a
                    n += 1
            o = (y * dw + x) * 4
            if aas:
                out[o] = rs // aas
                out[o + 1] = gs // aas
                out[o + 2] = bs // aas
                out[o + 3] = (aas + n // 2) // n
            else:
                out[o + 3] = 0
    return bytes(out)


def contain(w, h, px, size, bg=None):
    scale = min(size / w, size / h)
    nw, nh = max(1, int(w * scale)), max(1, int(h * scale))
    small = resize_box(w, h, px, nw, nh)
    canvas = bytearray(size * size * 4)
    if bg is not None:
        for i in range(size * size):
            canvas[i * 4:i * 4 + 4] = bytes(bg)
    ox, oy = (size - nw) // 2, (size - nh) // 2
    for y in range(nh):
        do = ((oy + y) * size + ox) * 4
        so = y * nw * 4
        canvas[do:do + nw * 4] = small[so:so + nw * 4]
    return bytes(canvas)


def write_ico(path, entries):
    # entries: list of (size, png_bytes); size 256 stored as 0.
    header = struct.pack("<HHH", 0, 1, len(entries))
    off = 6 + 16 * len(entries)
    dirs = b""
    for size, png in entries:
        s = 0 if size >= 256 else size
        dirs += struct.pack("<BBBBHHII", s, s, 0, 0, 1, 32, len(png), off)
        off += len(png)
    with open(path, "wb") as f:
        f.write(header + dirs)
        for _, png in entries:
            f.write(png)
