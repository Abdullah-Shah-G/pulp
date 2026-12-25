// Rasterize the master SVG icon into the PNG sizes the manifest and iOS need,
// and derive the favicon (SVG + multi-size ICO) from the same master.
// Run once with `npm run icons`; the generated files are committed so CI never needs Chrome.
//
// public/icons/icon.svg is the single hand-authored source:
//   - icon-192.png / icon-512.png keep its transparent background outside the hexagon.
//   - icon-maskable-512.png and apple-touch-icon.png sit on a full-bleed charcoal
//     square and scale the mark to ~86% so every edge stays inside the 80% maskable
//     safe circle (the hex corners reach r≈188 of the 409.6 safe diameter).
//   - favicon.svg / favicon.ico are derived with a rounded charcoal tile so the
//     mark stays legible at 16–48 px and on light or dark browser chrome.
import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const iconsDir = path.join(root, "public", "icons");
const masterPath = path.join(iconsDir, "icon.svg");

const PNG_OUTPUTS = [
  { file: "icon-512.png", size: 512, source: "master", transparent: true },
  { file: "icon-192.png", size: 192, source: "master", transparent: true },
  { file: "icon-maskable-512.png", size: 512, source: "maskable", transparent: false },
  { file: "apple-touch-icon.png", size: 180, source: "maskable", transparent: false },
];
const ICO_SIZES = [16, 32, 48];
const FAVICON_TILE_RADIUS = 104;
const FAVICON_SCALE = 0.94;
const MASKABLE_SCALE = 0.86;

async function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // try the next one
    }
  }
  throw new Error("Chrome was not found. Set CHROME_PATH to a Chrome or Chromium executable.");
}

async function screenshot(chrome, svgContent, tempDir, name, target, size, transparent) {
  // A standalone SVG keeps its intrinsic 512 px size, so a 192 px viewport would
  // crop it instead of scaling it. Re-emit the same viewBox at the target size.
  const sized = sizeSvg(svgContent, size);
  const sourcePath = path.join(tempDir, `${name}-${size}.svg`);
  await writeFile(sourcePath, sized, "utf8");
  await run(
    chrome,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--no-first-run",
      "--no-default-browser-check",
      "--allow-file-access-from-files",
      "--force-device-scale-factor=1",
      ...(transparent ? ["--default-background-color=00000000"] : []),
      `--window-size=${size},${size}`,
      `--screenshot=${target}`,
      pathToFileURL(sourcePath).href,
    ],
    { windowsHide: true },
  );
}

/** Keep the master's viewBox but make its intrinsic size match the screenshot. */
function sizeSvg(svg, size) {
  const opening = svg.match(/<svg\b[^>]*>/)?.[0];
  if (!opening || !/viewBox="0 0 512 512"/.test(opening)) {
    throw new Error("Expected an <svg> root with viewBox=\"0 0 512 512\".");
  }
  const resized = opening
    .replace(/\swidth="[^"]*"/, "")
    .replace(/\sheight="[^"]*"/, "")
    .replace(/>$/, ` width="${size}" height="${size}">`);
  return svg.replace(opening, resized);
}

/** Wrap the master artwork in a full-bleed charcoal tile, scaled about the centre. */
function tileSvg(inner, { scale, radius = 0 }) {
  const corner = radius > 0 ? ` rx="${radius}"` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <rect width="512" height="512"${corner} fill="#0c100f"/>
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
${inner}
  </g>
</svg>
`;
}

/** Pack PNG frames into a Windows .ico container (PNG-compressed entries). */
function buildIco(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);

  const directory = Buffer.alloc(16 * frames.length);
  let offset = header.length + directory.length;
  for (const [index, frame] of frames.entries()) {
    const entry = index * 16;
    directory.writeUInt8(frame.size >= 256 ? 0 : frame.size, entry);
    directory.writeUInt8(frame.size >= 256 ? 0 : frame.size, entry + 1);
    directory.writeUInt8(0, entry + 2);
    directory.writeUInt8(0, entry + 3);
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(frame.data.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += frame.data.length;
  }

  return Buffer.concat([header, directory, ...frames.map((frame) => frame.data)]);
}

const master = await readFile(masterPath, "utf8");
const innerMatch = master.match(/<svg\b[^>]*>([\s\S]*)<\/svg>\s*$/);
if (!innerMatch) throw new Error("public/icons/icon.svg doesn't look like a complete <svg> document.");
const inner = innerMatch[1].trim();

const chrome = await findChrome();
await mkdir(iconsDir, { recursive: true });
const tempDir = await mkdtemp(path.join(os.tmpdir(), "allforone-icons-"));

try {
  const maskableSvg = tileSvg(inner, { scale: MASKABLE_SCALE });
  const faviconSvg = tileSvg(inner, { scale: FAVICON_SCALE, radius: FAVICON_TILE_RADIUS });
  const faviconPath = path.join(iconsDir, "favicon.svg");
  await writeFile(faviconPath, faviconSvg, "utf8");
  const faviconInfo = await stat(faviconPath);
  console.log(`favicon.svg  ${FAVICON_TILE_RADIUS}px tile, scale ${FAVICON_SCALE}  ${faviconInfo.size} bytes`);

  for (const output of PNG_OUTPUTS) {
    const target = path.join(iconsDir, output.file);
    const source = output.source === "master" ? master : maskableSvg;
    await screenshot(chrome, source, tempDir, output.source, target, output.size, output.transparent);
    const info = await stat(target);
    console.log(
      `${output.file}  ${output.size}x${output.size}  ${info.size} bytes  ` +
        `(${output.transparent ? "transparent outside mark" : `full-bleed tile, scale ${MASKABLE_SCALE}`})`,
    );
  }

  const frames = [];
  for (const size of ICO_SIZES) {
    const framePath = path.join(tempDir, `favicon-${size}.png`);
    await screenshot(chrome, faviconSvg, tempDir, "favicon", framePath, size, true);
    frames.push({ size, data: await readFile(framePath) });
  }
  const icoPath = path.join(iconsDir, "favicon.ico");
  await writeFile(icoPath, buildIco(frames));
  const icoInfo = await stat(icoPath);
  console.log(`favicon.ico  ${ICO_SIZES.join("+")}  ${icoInfo.size} bytes  (${frames.length} PNG frames)`);
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
