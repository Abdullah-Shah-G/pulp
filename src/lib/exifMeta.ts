/**
 * Read and strip image metadata without uploading or re-encoding anything.
 *
 * Supported containers:
 *  - JPEG: EXIF (APP1), XMP (APP1), IPTC/Photoshop (APP13), APP12, COM
 *  - PNG: tEXt, iTXt, zTXt, eXIf, tIME chunks
 *  - WebP: EXIF and XMP chunks (and the matching VP8X feature flags)
 *
 * Stripping is lossless: segments/chunks are removed from the file bytes, the
 * compressed image data is left untouched. ICC colour profiles are kept.
 */

export type ImageContainer = "jpeg" | "png" | "webp" | "unknown";

export type MetaGroup = "Camera" | "Capture" | "Dates" | "GPS" | "Descriptive" | "XMP" | "Comment";

export interface MetaEntry {
  group: MetaGroup;
  label: string;
  value: string;
}

export interface GpsPosition {
  latitude: number;
  longitude: number;
  altitude: number | null;
}

export interface MetaReport {
  container: ImageContainer;
  entries: MetaEntry[];
  count: number;
  hasGps: boolean;
  gps: GpsPosition | null;
}

export interface StripResult {
  bytes: Uint8Array;
  container: ImageContainer;
  /** False for containers we don't know how to edit at the byte level. */
  stripped: boolean;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const PNG_DROP_CHUNKS = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);
const JPEG_DROP_MARKERS = new Set([0xe1, 0xec, 0xed, 0xfe]);

const ORIENTATION_LABELS: Record<number, string> = {
  1: "Upright",
  2: "Mirror horizontal",
  3: "Rotate 180°",
  4: "Mirror vertical",
  5: "Mirror horizontal + rotate 270° CW",
  6: "Rotate 90° CW",
  7: "Mirror horizontal + rotate 90° CW",
  8: "Rotate 270° CW",
};

const EXPOSURE_PROGRAMS: Record<number, string> = {
  0: "Not defined",
  1: "Manual",
  2: "Program AE",
  3: "Aperture priority",
  4: "Shutter priority",
  5: "Creative",
  6: "Action",
  7: "Portrait",
  8: "Landscape",
};

const METERING_MODES: Record<number, string> = {
  0: "Unknown",
  1: "Average",
  2: "Centre-weighted",
  3: "Spot",
  4: "Multi-spot",
  5: "Pattern",
  6: "Partial",
  255: "Other",
};

function startsWith(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset + text.length > bytes.length) return false;
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false;
  }
  return true;
}

export function detectContainer(bytes: Uint8Array): ImageContainer {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.length >= 8 && PNG_SIGNATURE.every((value, index) => bytes[index] === value)) return "png";
  if (bytes.length >= 12 && startsWith(bytes, 0, "RIFF") && startsWith(bytes, 8, "WEBP")) return "webp";
  return "unknown";
}

export function containerLabel(container: ImageContainer): string {
  switch (container) {
    case "jpeg":
      return "JPEG";
    case "png":
      return "PNG";
    case "webp":
      return "WebP";
    default:
      return "Other";
  }
}

function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch {
    return Array.from(bytes, (value) => String.fromCharCode(value)).join("");
  }
}

function trimNumber(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return "—";
  const fixed = value.toFixed(digits);
  return fixed.replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
}

function formatDate(value: string): string {
  // EXIF dates look like "2026:12:25 10:30:00" or "2026:12:25"; show them in ISO-ish order.
  const match = /^(\d{4}):(\d{2}):(\d{2})(?:[ T](\d{2}:\d{2}:\d{2}))?/.exec(value.trim());
  if (match) return `${match[1]}-${match[2]}-${match[3]}${match[4] ? ` ${match[4]}` : ""}`;
  return value;
}

function formatExposure(value: number): string {
  if (value <= 0) return "—";
  if (value >= 1) return `${trimNumber(value)} s`;
  return `1/${Math.round(1 / value)} s`;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function formatGpsCoordinate(values: number[], hemisphere: string): string {
  const [degrees = 0, minutes = 0, seconds = 0] = values;
  const absolute = Math.abs(degrees) + Math.abs(minutes) / 60 + Math.abs(seconds) / 3600;
  return `${absolute.toFixed(6)}° ${hemisphere}`;
}

interface TiffEntry {
  tag: number;
  type: number;
  count: number;
  valueOffset: number;
}

const TIFF_TYPE_SIZES: Record<number, number> = {
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  5: 8, // RATIONAL
  7: 1, // UNDEFINED
  9: 4, // SLONG
  10: 8, // SRATIONAL
};

class TiffReader {
  private readonly view: DataView;
  readonly little: boolean;

  constructor(bytes: Uint8Array, start: number) {
    const length = Math.max(0, bytes.length - start);
    this.view = new DataView(bytes.buffer, bytes.byteOffset + start, length);
    this.little = this.view.byteLength >= 2 && this.view.getUint16(0, false) === 0x4949;
  }

  get valid(): boolean {
    if (this.view.byteLength < 8) return false;
    const magicOk = this.view.getUint16(2, this.little) === 42;
    const bigEndian = this.view.getUint16(0, false) === 0x4d4d;
    return magicOk && (this.little || bigEndian);
  }

  get length(): number {
    return this.view.byteLength;
  }

  u16(offset: number): number {
    return this.view.getUint16(offset, this.little);
  }

  u32(offset: number): number {
    return this.view.getUint32(offset, this.little);
  }

  i32(offset: number): number {
    return this.view.getInt32(offset, this.little);
  }

  firstIfdOffset(): number {
    return this.u32(4);
  }

  readIfd(ifdOffset: number): TiffEntry[] {
    if (ifdOffset < 8 || ifdOffset + 2 > this.view.byteLength) return [];
    const count = this.u16(ifdOffset);
    const entries: TiffEntry[] = [];
    for (let index = 0; index < count; index += 1) {
      const entryOffset = ifdOffset + 2 + index * 12;
      if (entryOffset + 12 > this.view.byteLength) break;
      const tag = this.u16(entryOffset);
      const type = this.u16(entryOffset + 2);
      const entryCount = this.u32(entryOffset + 4);
      const unit = TIFF_TYPE_SIZES[type];
      if (!unit) continue;
      const size = entryCount * unit;
      if (!Number.isFinite(size) || size < 0 || size > this.view.byteLength) continue;
      const valueOffset = size <= 4 ? entryOffset + 8 : this.u32(entryOffset + 8);
      if (valueOffset < 0 || valueOffset + size > this.view.byteLength) continue;
      entries.push({ tag, type, count: entryCount, valueOffset });
    }
    return entries;
  }

  ascii(entry: TiffEntry): string {
    const length = Math.min(entry.count, this.view.byteLength - entry.valueOffset);
    if (length <= 0) return "";
    const raw = new Uint8Array(this.view.buffer, this.view.byteOffset + entry.valueOffset, length);
    let end = raw.length;
    while (end > 0 && raw[end - 1] === 0) end -= 1;
    return decodeText(raw.subarray(0, end)).replace(/\0+$/g, "").trim();
  }

  numbers(entry: TiffEntry): number[] {
    const values: number[] = [];
    for (let index = 0; index < entry.count; index += 1) {
      const offset = entry.valueOffset;
      switch (entry.type) {
        case 1:
        case 7:
          values.push(this.view.getUint8(offset + index));
          break;
        case 3:
          values.push(this.u16(offset + index * 2));
          break;
        case 4:
          values.push(this.u32(offset + index * 4));
          break;
        case 9:
          values.push(this.i32(offset + index * 4));
          break;
        case 5: {
          const numerator = this.u32(offset + index * 8);
          const denominator = this.u32(offset + index * 8 + 4);
          values.push(denominator === 0 ? 0 : numerator / denominator);
          break;
        }
        case 10: {
          const numerator = this.i32(offset + index * 8);
          const denominator = this.i32(offset + index * 8 + 4);
          values.push(denominator === 0 ? 0 : numerator / denominator);
          break;
        }
        default:
          return values;
      }
    }
    return values;
  }
}

function parseTiff(bytes: Uint8Array, start: number): { entries: MetaEntry[]; gps: GpsPosition | null } {
  const reader = new TiffReader(bytes, start);
  if (!reader.valid) return { entries: [], gps: null };
  const entries: MetaEntry[] = [];
  const add = (group: MetaGroup, label: string, value: string) => {
    if (value) entries.push({ group, label, value });
  };

  const ifd0 = reader.readIfd(reader.firstIfdOffset());
  let exifOffset = 0;
  let gpsOffset = 0;

  for (const entry of ifd0) {
    switch (entry.tag) {
      case 0x010f:
        add("Camera", "Camera make", reader.ascii(entry));
        break;
      case 0x0110:
        add("Camera", "Camera model", reader.ascii(entry));
        break;
      case 0x0112: {
        const value = reader.numbers(entry)[0] ?? 1;
        add("Capture", "Orientation", ORIENTATION_LABELS[value] ?? `Value ${value}`);
        break;
      }
      case 0x011a:
        add("Capture", "X resolution", trimNumber(reader.numbers(entry)[0] ?? 0));
        break;
      case 0x011b:
        add("Capture", "Y resolution", trimNumber(reader.numbers(entry)[0] ?? 0));
        break;
      case 0x0131:
        add("Camera", "Software", reader.ascii(entry));
        break;
      case 0x0132:
        add("Dates", "File changed", formatDate(reader.ascii(entry)));
        break;
      case 0x013b:
        add("Camera", "Artist", reader.ascii(entry));
        break;
      case 0x8298:
        add("Descriptive", "Copyright", reader.ascii(entry));
        break;
      case 0x8769:
        exifOffset = reader.numbers(entry)[0] ?? 0;
        break;
      case 0x8825:
        gpsOffset = reader.numbers(entry)[0] ?? 0;
        break;
      default:
        break;
    }
  }
  if (exifOffset > 0) {
    for (const entry of reader.readIfd(exifOffset)) {
      switch (entry.tag) {
        case 0x829a: {
          const value = reader.numbers(entry)[0] ?? 0;
          add("Capture", "Exposure time", formatExposure(value));
          break;
        }
        case 0x829d: {
          const value = reader.numbers(entry)[0] ?? 0;
          add("Capture", "Aperture", `f/${trimNumber(value, 1)}`);
          break;
        }
        case 0x8822: {
          const value = reader.numbers(entry)[0] ?? 0;
          add("Capture", "Exposure program", EXPOSURE_PROGRAMS[value] ?? `Value ${value}`);
          break;
        }
        case 0x8827: {
          const values = reader.numbers(entry);
          if (values.length > 0) add("Capture", "ISO", values.join(", "));
          break;
        }
        case 0x9000: {
          const version = reader.ascii(entry);
          if (version) add("Capture", "EXIF version", version);
          break;
        }
        case 0x9003:
          add("Dates", "Date taken", formatDate(reader.ascii(entry)));
          break;
        case 0x9004:
          add("Dates", "Date digitised", formatDate(reader.ascii(entry)));
          break;
        case 0x9204: {
          const value = reader.numbers(entry)[0] ?? 0;
          add("Capture", "Exposure bias", `${value > 0 ? "+" : ""}${trimNumber(value, 1)} EV`);
          break;
        }
        case 0x9207: {
          const value = reader.numbers(entry)[0] ?? 0;
          add("Capture", "Metering", METERING_MODES[value] ?? `Value ${value}`);
          break;
        }
        case 0x9209: {
          const value = reader.numbers(entry)[0] ?? 0;
          const fired = (value & 1) === 1;
          add("Capture", "Flash", value === 0 ? "Did not fire" : fired ? "Fired" : "Did not fire");
          break;
        }
        case 0x920a: {
          const value = reader.numbers(entry)[0] ?? 0;
          add("Capture", "Focal length", `${trimNumber(value, 1)} mm`);
          break;
        }
        case 0x9286: {
          const raw = reader.ascii(entry);
          const cleaned = raw.replace(/^(?:ASCII|UNICODE|JIS)?\0*/, "").trim();
          if (cleaned) add("Comment", "User comment", cleaned);
          break;
        }
        case 0xa002: {
          const value = reader.numbers(entry)[0] ?? 0;
          add("Capture", "Pixel width", String(value));
          break;
        }
        case 0xa003: {
          const value = reader.numbers(entry)[0] ?? 0;
          add("Capture", "Pixel height", String(value));
          break;
        }
        case 0xa402: {
          const value = reader.numbers(entry)[0] ?? 0;
          add("Capture", "Exposure mode", value === 0 ? "Auto" : value === 1 ? "Manual" : value === 2 ? "Auto bracket" : `Value ${value}`);
          break;
        }
        case 0xa403: {
          const value = reader.numbers(entry)[0] ?? 0;
          add("Capture", "White balance", value === 0 ? "Auto" : value === 1 ? "Manual" : `Value ${value}`);
          break;
        }
        case 0xa405: {
          const value = reader.numbers(entry)[0] ?? 0;
          if (value > 0) add("Capture", "35 mm equivalent", `${value} mm`);
          break;
        }
        case 0xa431:
          add("Camera", "Body serial", reader.ascii(entry));
          break;
        case 0xa432: {
          const values = reader.numbers(entry);
          if (values.length >= 4) {
            add("Camera", "Lens specification", `${trimNumber(values[0]!)}-${trimNumber(values[1]!)} mm f/${trimNumber(values[2]!)}`);
          }
          break;
        }
        case 0xa433:
          add("Camera", "Lens make", reader.ascii(entry));
          break;
        case 0xa434:
          add("Camera", "Lens model", reader.ascii(entry));
          break;
        case 0xa435:
          add("Camera", "Lens serial", reader.ascii(entry));
          break;
        default:
          break;
      }
    }
  }

  let gps: GpsPosition | null = null;
  if (gpsOffset > 0) {
    const gpsEntries = reader.readIfd(gpsOffset);
    const byTag = new Map(gpsEntries.map((entry) => [entry.tag, entry]));
    const latEntry = byTag.get(0x0002);
    const lonEntry = byTag.get(0x0004);
    const latValues = latEntry ? reader.numbers(latEntry) : [];
    const lonValues = lonEntry ? reader.numbers(lonEntry) : [];
    if (latValues.length >= 3 && lonValues.length >= 3) {
      const latRefEntry = byTag.get(0x0001);
      const lonRefEntry = byTag.get(0x0003);
      const latRef = (latRefEntry ? reader.ascii(latRefEntry) : "N").toUpperCase().startsWith("S") ? "S" : "N";
      const lonRef = (lonRefEntry ? reader.ascii(lonRefEntry) : "E").toUpperCase().startsWith("W") ? "W" : "E";
      const latitude = (latValues[0]! + latValues[1]! / 60 + latValues[2]! / 3600) * (latRef === "S" ? -1 : 1);
      const longitude = (lonValues[0]! + lonValues[1]! / 60 + lonValues[2]! / 3600) * (lonRef === "W" ? -1 : 1);
      let altitude: number | null = null;
      const altEntry = byTag.get(0x0006);
      if (altEntry) {
        const alt = reader.numbers(altEntry)[0];
        if (alt !== undefined && Number.isFinite(alt)) {
          const below = (byTag.get(0x0005) ? reader.numbers(byTag.get(0x0005)!)[0] : 0) === 1;
          altitude = below ? -alt : alt;
        }
      }
      if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
        gps = { latitude, longitude, altitude };
        add("GPS", "Latitude", formatGpsCoordinate(latValues, latRef));
        add("GPS", "Longitude", formatGpsCoordinate(lonValues, lonRef));
        if (altitude !== null) add("GPS", "Altitude", `${trimNumber(altitude, 1)} m`);
        const stamp = byTag.get(0x001d);
        if (stamp) {
          const text = reader.ascii(stamp);
          if (text) add("GPS", "GPS date", formatDate(text));
        }
      }
    }
  }

  return { entries, gps };
}

function parseJpeg(bytes: Uint8Array): MetaReport {
  const entries: MetaEntry[] = [];
  let gps: GpsPosition | null = null;
  let offset = 2;
  let guard = 0;
  let xmpLength = 0;

  while (offset + 4 <= bytes.length && guard < 4096) {
    guard += 1;
    if (bytes[offset] !== 0xff) break;
    let marker = bytes[offset + 1]!;
    while (marker === 0xff && offset + 3 < bytes.length) {
      offset += 1;
      marker = bytes[offset + 1]!;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break;
    const length = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    if (length < 2 || offset + 2 + length > bytes.length) break;
    const data = offset + 4;
    const dataLength = length - 2;
    if (marker === 0xe1) {
      if (startsWith(bytes, data, "Exif\0\0") && data + 6 < bytes.length) {
        const parsed = parseTiff(bytes, data + 6);
        entries.push(...parsed.entries);
        if (parsed.gps) gps = parsed.gps;
      } else if (startsWith(bytes, data, "http://ns.adobe.com/xap/1.0/\0")) {
        xmpLength += dataLength;
      }
    } else if (marker === 0xed && startsWith(bytes, data, "Photoshop 3.0\0")) {
      entries.push({ group: "Descriptive", label: "IPTC / Photoshop block", value: `${dataLength} bytes present` });
    } else if (marker === 0xec && startsWith(bytes, data, "Ducky")) {
      entries.push({ group: "Descriptive", label: "APP12 (Ducky) block", value: `${dataLength} bytes present` });
    } else if (marker === 0xfe) {
      const text = decodeText(bytes.subarray(data, data + dataLength)).replace(/\0+$/g, "").trim();
      if (text) entries.push({ group: "Comment", label: "JPEG comment", value: text });
    }
    offset += 2 + length;
  }

  if (xmpLength > 0) {
    entries.push({ group: "XMP", label: "XMP packet", value: `${xmpLength} bytes present` });
  }

  return { container: "jpeg", entries, count: entries.length, hasGps: gps !== null, gps };
}

function parsePng(bytes: Uint8Array): MetaReport {
  const entries: MetaEntry[] = [];
  let offset = 8;
  let guard = 0;
  while (offset + 12 <= bytes.length && guard < 100_000) {
    guard += 1;
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 8);
    const length = view.getUint32(0, false);
    if (offset + 12 + length > bytes.length) break;
    const type = String.fromCharCode(bytes[offset + 4]!, bytes[offset + 5]!, bytes[offset + 6]!, bytes[offset + 7]!);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === "tEXt") {
      const separator = data.indexOf(0);
      if (separator > 0) {
        const keyword = decodeText(data.subarray(0, separator));
        const text = decodeText(data.subarray(separator + 1));
        entries.push({ group: "Descriptive", label: keyword, value: text });
      }
    } else if (type === "zTXt") {
      const separator = data.indexOf(0);
      if (separator > 0) {
        const keyword = decodeText(data.subarray(0, separator));
        entries.push({ group: "Descriptive", label: keyword, value: "compressed text present" });
      }
    } else if (type === "iTXt") {
      const separator = data.indexOf(0);
      if (separator > 0) {
        const keyword = decodeText(data.subarray(0, separator));
        const compressed = data[separator + 1] === 1;
        // keyword \0 flag method language \0 translated \0 text
        let cursor = separator + 3;
        const languageEnd = data.indexOf(0, cursor);
        if (languageEnd >= 0) {
          cursor = languageEnd + 1;
          const translatedEnd = data.indexOf(0, cursor);
          if (translatedEnd >= 0) {
            cursor = translatedEnd + 1;
            const text = compressed ? "compressed text present" : decodeText(data.subarray(cursor));
            entries.push({ group: "Descriptive", label: keyword, value: text });
          }
        }
      }
    } else if (type === "eXIf") {
      const parsed = parseTiff(bytes, offset + 8);
      entries.push(...parsed.entries);
      if (parsed.gps) entries.push({ group: "GPS", label: "GPS present", value: "Embedded EXIF location" });
    } else if (type === "tIME" && data.length >= 7) {
      const year = (data[0]! << 8) | data[1]!;
      const stamp = `${year}-${pad2(data[2]!)}-${pad2(data[3]!)} ${pad2(data[4]!)}:${pad2(data[5]!)}:${pad2(data[6]!)} UTC`;
      entries.push({ group: "Dates", label: "Last modified", value: stamp });
    }
    if (type === "IEND") break;
    offset += 12 + length;
  }
  return { container: "png", entries, count: entries.length, hasGps: false, gps: null };
}

function parseWebp(bytes: Uint8Array): MetaReport {
  const entries: MetaEntry[] = [];
  let gps: GpsPosition | null = null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let offset = 12;
  let guard = 0;
  let xmpBytes = 0;
  while (offset + 8 <= bytes.length && guard < 4096) {
    guard += 1;
    const fourcc = String.fromCharCode(bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!, bytes[offset + 3]!);
    const size = view.getUint32(offset + 4, true);
    if (offset + 8 + size > bytes.length) break;
    const data = offset + 8;
    if (fourcc === "EXIF") {
      const start = startsWith(bytes, data, "Exif\0\0") ? data + 6 : data;
      const parsed = parseTiff(bytes, start);
      entries.push(...parsed.entries);
      if (parsed.gps) gps = parsed.gps;
    } else if (fourcc === "XMP ") {
      xmpBytes += size;
    }
    offset += 8 + size + (size & 1);
  }
  if (xmpBytes > 0) entries.push({ group: "XMP", label: "XMP packet", value: `${xmpBytes} bytes present` });
  return { container: "webp", entries, count: entries.length, hasGps: gps !== null, gps };
}

/** Read every metadata entry we understand from a JPEG, PNG or WebP file. */
export function inspectMetadata(bytes: Uint8Array): MetaReport {
  const container = detectContainer(bytes);
  if (container === "jpeg") return parseJpeg(bytes);
  if (container === "png") return parsePng(bytes);
  if (container === "webp") return parseWebp(bytes);
  return { container, entries: [], count: 0, hasGps: false, gps: null };
}

function concatParts(parts: Uint8Array[], totalLength: number): Uint8Array {
  const output = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

function stripJpeg(bytes: Uint8Array): StripResult {
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let total = 2;
  let offset = 2;
  let changed = false;
  let guard = 0;
  while (offset < bytes.length && guard < 100_000) {
    guard += 1;
    if (bytes[offset] !== 0xff || offset + 1 >= bytes.length) break;
    // Copy any 0xFF fill bytes that precede this marker.
    const start = offset;
    while (offset + 1 < bytes.length && bytes[offset + 1] === 0xff) offset += 1;
    const marker = bytes[offset + 1]!;
    if (marker === 0xda || marker === 0xd9) {
      // Start of scan / end of image: everything from the marker to EOF is image data.
      const tail = bytes.subarray(start);
      parts.push(tail);
      total += tail.length;
      break;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      const segment = bytes.subarray(start, offset + 2);
      parts.push(segment);
      total += segment.length;
      offset += 2;
      continue;
    }
    if (offset + 4 > bytes.length) break;
    const length = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    if (length < 2 || offset + 2 + length > bytes.length) break;
    const end = offset + 2 + length;
    if (JPEG_DROP_MARKERS.has(marker)) {
      changed = true;
    } else {
      const segment = bytes.subarray(start, end);
      parts.push(segment);
      total += segment.length;
    }
    offset = end;
  }
  return { bytes: changed ? concatParts(parts, total) : bytes, container: "jpeg", stripped: true };
}

function stripPng(bytes: Uint8Array): StripResult {
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let total = 8;
  let offset = 8;
  let changed = false;
  let guard = 0;
  while (offset + 12 <= bytes.length && guard < 100_000) {
    guard += 1;
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 8);
    const length = view.getUint32(0, false);
    if (offset + 12 + length > bytes.length) break;
    const type = String.fromCharCode(bytes[offset + 4]!, bytes[offset + 5]!, bytes[offset + 6]!, bytes[offset + 7]!);
    const end = offset + 12 + length;
    if (PNG_DROP_CHUNKS.has(type)) {
      changed = true;
    } else {
      const chunk = bytes.subarray(offset, end);
      parts.push(chunk);
      total += chunk.length;
    }
    offset = end;
    if (type === "IEND") break;
  }
  return { bytes: changed ? concatParts(parts, total) : bytes, container: "png", stripped: true };
}

function stripWebp(bytes: Uint8Array): StripResult {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const parts: Uint8Array[] = [];
  let total = 0;
  let offset = 12;
  let changed = false;
  let guard = 0;
  while (offset + 8 <= bytes.length && guard < 4096) {
    guard += 1;
    const fourcc = String.fromCharCode(bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!, bytes[offset + 3]!);
    const size = view.getUint32(offset + 4, true);
    if (offset + 8 + size > bytes.length) break;
    const padded = size + (size & 1);
    const end = offset + 8 + padded;
    if (fourcc === "EXIF" || fourcc === "XMP ") {
      changed = true;
    } else if (fourcc === "VP8X" && size >= 1 && (bytes[offset + 8]! & 0x0c) !== 0) {
      // Clear the EXIF (0x08) and XMP (0x04) feature bits.
      const chunk = bytes.slice(offset, end);
      chunk[8] = chunk[8]! & ~0x0c;
      parts.push(chunk);
      total += chunk.length;
      changed = true;
    } else {
      const chunk = bytes.subarray(offset, end);
      parts.push(chunk);
      total += chunk.length;
    }
    offset = end;
  }
  if (!changed) return { bytes, container: "webp", stripped: true };
  const bodyLength = 4 + total; // "WEBP" + chunks
  const output = new Uint8Array(8 + bodyLength);
  const outView = new DataView(output.buffer);
  output.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  outView.setUint32(4, bodyLength, true);
  output.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  let cursor = 12;
  for (const part of parts) {
    output.set(part, cursor);
    cursor += part.length;
  }
  return { bytes: output, container: "webp", stripped: true };
}

/**
 * Remove metadata segments/chunks from a JPEG, PNG or WebP without re-encoding
 * the image data. Unknown containers are returned unchanged with stripped=false.
 */
export function stripMetadata(bytes: Uint8Array): StripResult {
  const container = detectContainer(bytes);
  if (container === "jpeg") return stripJpeg(bytes);
  if (container === "png") return stripPng(bytes);
  if (container === "webp") return stripWebp(bytes);
  return { bytes, container, stripped: false };
}

/* ------------------------------------------------------------------ */
/* Sample EXIF builder — lets the viewer demo itself with no upload.   */
/* ------------------------------------------------------------------ */

interface BuildEntry {
  tag: number;
  type: number;
  count: number;
  inline?: number[];
  data?: Uint8Array;
}

function asciiBytes(text: string): Uint8Array {
  const output = new Uint8Array(text.length + 1);
  for (let index = 0; index < text.length; index += 1) output[index] = text.charCodeAt(index) & 0x7f;
  return output;
}

function rationalBytes(pairs: Array<[number, number]>): Uint8Array {
  const output = new Uint8Array(pairs.length * 8);
  const view = new DataView(output.buffer);
  pairs.forEach(([numerator, denominator], index) => {
    view.setUint32(index * 8, numerator, true);
    view.setUint32(index * 8 + 4, denominator, true);
  });
  return output;
}

function longBytes(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff];
}

function blockSize(entries: BuildEntry[]): number {
  const table = 2 + entries.length * 12 + 4;
  let data = 0;
  for (const entry of entries) {
    if (entry.data) data += entry.data.length + (entry.data.length & 1);
  }
  return table + data;
}

function writeBlock(entries: BuildEntry[], baseOffset: number, output: Uint8Array): void {
  const view = new DataView(output.buffer);
  view.setUint16(baseOffset, entries.length, true);
  let dataOffset = baseOffset + 2 + entries.length * 12 + 4;
  entries.forEach((entry, index) => {
    const at = baseOffset + 2 + index * 12;
    view.setUint16(at, entry.tag, true);
    view.setUint16(at + 2, entry.type, true);
    view.setUint32(at + 4, entry.count, true);
    if (entry.data) {
      view.setUint32(at + 8, dataOffset, true);
      output.set(entry.data, dataOffset);
      dataOffset += entry.data.length + (entry.data.length & 1);
    } else {
      const bytes = entry.inline ?? [0, 0, 0, 0];
      for (let i = 0; i < 4; i += 1) output[at + 8 + i] = bytes[i] ?? 0;
    }
  });
  view.setUint32(baseOffset + 2 + entries.length * 12, 0, true);
}

/**
 * A tiny little-endian TIFF/EXIF block with obviously fake sample values
 * (camera, exposure, date and London coordinates) for the built-in demo.
 */
export function sampleExifTiff(): Uint8Array {
  const make = asciiBytes("All For One");
  const model = asciiBytes("Sample Camera");
  const software = asciiBytes("All For One Local Toolbox");
  const date = asciiBytes("2026:12:25 10:30:00");
  const lens = asciiBytes("Local 35mm f/2.8");
  const comment = new Uint8Array(8 + asciiBytes("Synthetic sample metadata").length);
  comment.set([0x41, 0x53, 0x43, 0x49, 0x49, 0, 0, 0]); // "ASCII\0\0\0"
  comment.set(asciiBytes("Synthetic sample metadata"), 8);

  const ifd0Base: BuildEntry[] = [
    { tag: 0x010f, type: 2, count: make.length, data: make },
    { tag: 0x0110, type: 2, count: model.length, data: model },
    { tag: 0x0112, type: 3, count: 1, inline: [1, 0, 0, 0] },
    { tag: 0x0131, type: 2, count: software.length, data: software },
    { tag: 0x0132, type: 2, count: date.length, data: date },
    { tag: 0x8769, type: 4, count: 1, inline: [0, 0, 0, 0] },
    { tag: 0x8825, type: 4, count: 1, inline: [0, 0, 0, 0] },
  ];
  const exifEntries: BuildEntry[] = [
    { tag: 0x829a, type: 5, count: 1, data: rationalBytes([[1, 250]]) },
    { tag: 0x829d, type: 5, count: 1, data: rationalBytes([[28, 10]]) },
    { tag: 0x8822, type: 3, count: 1, inline: [3, 0, 0, 0] },
    { tag: 0x8827, type: 3, count: 1, inline: [200, 0, 0, 0] },
    { tag: 0x9000, type: 7, count: 4, inline: [0x30, 0x32, 0x33, 0x32] },
    { tag: 0x9003, type: 2, count: date.length, data: date },
    { tag: 0x9204, type: 10, count: 1, data: (() => { const b = new Uint8Array(8); const v = new DataView(b.buffer); v.setInt32(0, -3, true); v.setInt32(4, 10, true); return b; })() },
    { tag: 0x9207, type: 3, count: 1, inline: [5, 0, 0, 0] },
    { tag: 0x9209, type: 3, count: 1, inline: [25, 0, 0, 0] },
    { tag: 0x920a, type: 5, count: 1, data: rationalBytes([[350, 10]]) },
    { tag: 0x9286, type: 7, count: comment.length, data: comment },
    { tag: 0xa002, type: 4, count: 1, inline: longBytes(360) },
    { tag: 0xa003, type: 4, count: 1, inline: longBytes(270) },
    { tag: 0xa405, type: 3, count: 1, inline: [35, 0, 0, 0] },
    { tag: 0xa434, type: 2, count: lens.length, data: lens },
  ];
  const gpsEntries: BuildEntry[] = [
    { tag: 0x0000, type: 1, count: 4, inline: [2, 3, 0, 0] },
    { tag: 0x0001, type: 2, count: 2, inline: [0x4e, 0, 0, 0] },
    { tag: 0x0002, type: 5, count: 3, data: rationalBytes([[51, 1], [30, 1], [2592, 100]]) },
    { tag: 0x0003, type: 2, count: 2, inline: [0x57, 0, 0, 0] },
    { tag: 0x0004, type: 5, count: 3, data: rationalBytes([[0, 1], [7, 1], [4056, 100]]) },
    { tag: 0x0005, type: 1, count: 1, inline: [0, 0, 0, 0] },
    { tag: 0x0006, type: 5, count: 1, data: rationalBytes([[155, 10]]) },
    { tag: 0x001d, type: 2, count: 11, data: asciiBytes("2026:12:25") },
  ];

  const ifd0Offset = 8;
  const exifOffset = ifd0Offset + blockSize(ifd0Base);
  const gpsOffset = exifOffset + blockSize(exifEntries);
  ifd0Base[5]!.inline = longBytes(exifOffset);
  ifd0Base[6]!.inline = longBytes(gpsOffset);

  const output = new Uint8Array(gpsOffset + blockSize(gpsEntries));
  output.set([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00], 0);
  writeBlock(ifd0Base, ifd0Offset, output);
  writeBlock(exifEntries, exifOffset, output);
  writeBlock(gpsEntries, gpsOffset, output);
  return output;
}

/** Insert the sample EXIF block as an APP1 segment right after the JPEG SOI marker. */
export function injectSampleExif(jpeg: Uint8Array): Uint8Array {
  if (!(jpeg.length >= 3 && jpeg[0] === 0xff && jpeg[1] === 0xd8)) return jpeg;
  const tiff = sampleExifTiff();
  const payloadLength = 6 + tiff.length;
  const segment = new Uint8Array(2 + 2 + payloadLength);
  segment.set([0xff, 0xe1, ((payloadLength + 2) >> 8) & 0xff, (payloadLength + 2) & 0xff], 0);
  segment.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 4); // "Exif\0\0"
  segment.set(tiff, 10);
  const output = new Uint8Array(jpeg.length + segment.length);
  output.set(jpeg.subarray(0, 2), 0);
  output.set(segment, 2);
  output.set(jpeg.subarray(2), 2 + segment.length);
  return output;
}
