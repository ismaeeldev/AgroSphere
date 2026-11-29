// Module 11.3 (S100) - privacy: a farmer's phone photo carries EXIF GPS (the location of their field), device and
// time data. The stored original must not keep it. Hand-written container parsers (no image library dependency):
// segments/chunks that can hold location or personal metadata are dropped, pixel data is copied byte for byte.
//   JPEG: APP1 (EXIF + XMP), APP13 (Photoshop/IPTC) and COM are removed; a minimal EXIF holding ONLY the
//         Orientation tag is re-inserted so camera photos still display upright.
//   PNG:  eXIf, tEXt, zTXt, iTXt (XMP) and tIME chunks are removed.
//   WebP: EXIF and "XMP " chunks are removed, the RIFF size and the VP8X feature flags are fixed up.
// Never throws and never rejects: a buffer that cannot be parsed is returned unchanged.

type Mime = "image/jpeg" | "image/png" | "image/webp";

/** Reads the EXIF Orientation (1-8) from an EXIF APP1 payload (starting at "Exif\0\0"), or null. */
export function readExifOrientation(payload: Uint8Array): number | null {
  try {
    if (payload.length < 14) return null;
    const dv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    const t = 6; // TIFF header start
    const le = dv.getUint16(t) === 0x4949;
    if (!le && dv.getUint16(t) !== 0x4d4d) return null;
    const ifd = t + dv.getUint32(t + 4, le);
    if (ifd + 2 > payload.length) return null;
    const n = dv.getUint16(ifd, le);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (e + 12 > payload.length) return null;
      if (dv.getUint16(e, le) === 0x0112) {
        const v = dv.getUint16(e + 8, le);
        return v >= 1 && v <= 8 ? v : null;
      }
    }
  } catch {
    /* fall through */
  }
  return null;
}

function orientationOnlyApp1(orientation: number): Buffer {
  const b = Buffer.alloc(2 + 2 + 6 + 26);
  b[0] = 0xff;
  b[1] = 0xe1;
  b.writeUInt16BE(2 + 6 + 26, 2);
  b.write("Exif\0\0", 4, "latin1");
  const t = 10;
  b.write("MM", t, "latin1");
  b.writeUInt16BE(0x002a, t + 2);
  b.writeUInt32BE(8, t + 4);
  b.writeUInt16BE(1, t + 8); // one IFD0 entry
  b.writeUInt16BE(0x0112, t + 10);
  b.writeUInt16BE(3, t + 12); // SHORT
  b.writeUInt32BE(1, t + 14);
  b.writeUInt16BE(orientation, t + 18);
  // remaining bytes (value padding + next-IFD offset) stay zero
  return b;
}

function stripJpeg(buf: Buffer): Buffer {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return buf;
  const out: Buffer[] = [buf.subarray(0, 2)];
  let orientation: number | null = null;
  let removed = false;
  let pos = 2;
  while (pos < buf.length) {
    if (buf[pos] !== 0xff) return buf; // malformed
    let m = buf[pos + 1];
    while (m === 0xff && pos + 2 < buf.length) { pos++; m = buf[pos + 1]; } // fill bytes
    if (m === undefined) return buf;
    if (m === 0xd9) { out.push(buf.subarray(pos)); pos = buf.length; break; } // EOI
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { out.push(buf.subarray(pos, pos + 2)); pos += 2; continue; } // no length
    if (pos + 4 > buf.length) return buf;
    const len = buf.readUInt16BE(pos + 2);
    if (len < 2 || pos + 2 + len > buf.length) return buf;
    const seg = buf.subarray(pos, pos + 2 + len);
    if (m === 0xda) { out.push(buf.subarray(pos)); pos = buf.length; break; } // SOS: entropy data to the end, copy verbatim
    if (m === 0xe1 || m === 0xed || m === 0xfe) {
      if (m === 0xe1 && orientation === null && seg.subarray(4, 10).toString("latin1") === "Exif\0\0") {
        orientation = readExifOrientation(seg.subarray(4));
      }
      removed = true;
    } else out.push(seg);
    pos += 2 + len;
  }
  if (!removed) return buf;
  if (orientation !== null && orientation !== 1) out.splice(1, 0, orientationOnlyApp1(orientation));
  return Buffer.concat(out);
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_DROP = new Set(["eXIf", "tEXt", "zTXt", "iTXt", "tIME"]);

function stripPng(buf: Buffer): Buffer {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIG)) return buf;
  const out: Buffer[] = [PNG_SIG];
  let pos = 8;
  let removed = false;
  while (pos < buf.length) {
    if (pos + 12 > buf.length) return buf;
    const len = buf.readUInt32BE(pos);
    const end = pos + 12 + len;
    if (end > buf.length) return buf;
    if (PNG_DROP.has(buf.toString("latin1", pos + 4, pos + 8))) removed = true;
    else out.push(buf.subarray(pos, end));
    pos = end;
  }
  return removed ? Buffer.concat(out) : buf;
}

function stripWebp(buf: Buffer): Buffer {
  if (buf.length < 12 || buf.toString("latin1", 0, 4) !== "RIFF" || buf.toString("latin1", 8, 12) !== "WEBP") return buf;
  const chunks: Buffer[] = [];
  let pos = 12;
  let removed = false;
  while (pos < buf.length) {
    if (pos + 8 > buf.length) return buf;
    const size = buf.readUInt32LE(pos + 4);
    const end = pos + 8 + size + (size & 1);
    if (end > buf.length + (size & 1)) return buf;
    const fourcc = buf.toString("latin1", pos, pos + 4);
    let chunk = buf.subarray(pos, Math.min(end, buf.length));
    if (fourcc === "EXIF" || fourcc === "XMP ") removed = true;
    else {
      if (fourcc === "VP8X" && size >= 10) {
        chunk = Buffer.from(chunk);
        chunk[8] &= ~0x0c; // clear the XMP (0x04) and EXIF (0x08) presence flags
      }
      chunks.push(chunk);
    }
    pos = end;
  }
  if (!removed) return buf;
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write("RIFF", 0, "latin1");
  header.writeUInt32LE(4 + body.length, 4);
  header.write("WEBP", 8, "latin1");
  return Buffer.concat([header, body]);
}

export function stripImageMetadata(buf: Buffer, mime: Mime): Buffer {
  try {
    if (mime === "image/jpeg") return stripJpeg(buf);
    if (mime === "image/png") return stripPng(buf);
    return stripWebp(buf);
  } catch {
    return buf;
  }
}

// F-3318: fail closed. stripImageMetadata returns the input unchanged when it cannot parse it; if that input still carries a
// metadata marker (EXIF, XMP, PNG text), the photo must not be stored or sent. Returns null in that case.
const METADATA_MARKERS = [Buffer.from("Exif\0\0"), Buffer.from("eXIf"), Buffer.from("XMP "), Buffer.from("http://ns.adobe.com/xap"), Buffer.from("tEXt"), Buffer.from("iTXt"), Buffer.from("zTXt")];

export function containsMetadataMarker(buf: Buffer): boolean {
  return METADATA_MARKERS.some((m) => buf.indexOf(m) !== -1);
}

export function stripImageMetadataOrNull(buf: Buffer, mime: Mime): Buffer | null {
  const out = stripImageMetadata(buf, mime);
  if (out === buf && containsMetadataMarker(buf)) return null;
  return out;
}
