import type { ComponentType } from "react";
import {
  AppWindow,
  ArrowLeftRight,
  Binary,
  Braces,
  Calculator,
  CalendarClock,
  CaseSensitive,
  Clock,
  Combine,
  Crop,
  FileDiff,
  FileSpreadsheet,
  FileText,
  Film,
  Fingerprint,
  FolderArchive,
  FormInput,
  GitCompareArrows,
  Grid2x2,
  Hash,
  IdCard,
  ImageDown,
  Images,
  ImagePlus,
  KeyRound,
  Laugh,
  Layers,
  Minimize2,
  LayoutGrid,
  ListOrdered,
  Paintbrush,
  Palette,
  PenLine,
  QrCode,
  RefreshCw,
  ScanBarcode,
  Ruler,
  ScanSearch,
  Scissors,
  Search,
  Shapes,
  Share2,
  ShieldCheck,
  Spline,
  SlidersHorizontal,
  Stamp,
  Table2,
  Tags,
  type LucideIcon,
} from "lucide-react";

export type CategoryId = "image" | "pdf" | "docs" | "dev" | "everyday";

export interface CategoryMeta {
  id: CategoryId;
  label: string;
  shortLabel: string;
  blurb: string;
  icon: LucideIcon;
}

export const CATEGORIES: CategoryMeta[] = [
  {
    id: "image",
    label: "Image studio",
    shortLabel: "Image",
    blurb: "Crop, edit, convert and package pictures.",
    icon: Images,
  },
  {
    id: "pdf",
    label: "PDF workshop",
    shortLabel: "PDF",
    blurb: "Merge, split, organise, stamp and render PDFs.",
    icon: FileText,
  },
  {
    id: "docs",
    label: "Documents & sheets",
    shortLabel: "Documents",
    blurb: "Move between spreadsheets, tables, PDFs and data.",
    icon: Table2,
  },
  {
    id: "dev",
    label: "Text & code",
    shortLabel: "Text & code",
    blurb: "Clean text, shape JSON, encode and verify.",
    icon: Braces,
  },
  {
    id: "everyday",
    label: "Everyday",
    shortLabel: "Everyday",
    blurb: "QR codes, passwords, units, time and colour.",
    icon: Palette,
  },
];

export interface ToolMeta {
  slug: string;
  title: string;
  tagline: string;
  category: CategoryId;
  icon: LucideIcon;
  /** Extra search terms that are not in the title or tagline. */
  keywords: string[];
  load: () => Promise<{ default: ComponentType }>;
}

export const TOOLS: ToolMeta[] = [
  // --- Image studio ------------------------------------------------------
  {
    slug: "image-press",
    title: "Image press",
    tagline: "Shrink JPEG, PNG and WebP photos to a quality or a target size — in bulk.",
    category: "image",
    icon: Images,
    keywords: ["compress", "resize", "optimize", "jpeg", "png", "webp", "photo", "shrink", "reduce"],
    load: () => import("./press/PressTool"),
  },
  {
    slug: "crop-rotate",
    title: "Crop & rotate",
    tagline: "Crop to a ratio, flip, rotate and export a photo at exactly the pixels you want.",
    category: "image",
    icon: Crop,
    keywords: ["crop", "rotate", "flip", "aspect ratio", "square", "photo", "trim"],
    load: () => import("./crop/CropTool"),
  },
  {
    slug: "photo-editor",
    title: "Photo editor",
    tagline: "Brightness, contrast, saturation, warmth and more with a live preview.",
    category: "image",
    icon: SlidersHorizontal,
    keywords: ["edit", "filter", "brightness", "contrast", "saturation", "exposure", "grayscale", "sepia", "adjust"],
    load: () => import("./editor/EditorTool"),
  },
  {
    slug: "image-converter",
    title: "Image converter",
    tagline: "Batch convert images to JPEG, PNG or WebP with quality and size controls.",
    category: "image",
    icon: RefreshCw,
    keywords: ["convert", "jpeg", "png", "webp", "jpg", "format", "batch", "gif", "bmp"],
    load: () => import("./convert/ConvertTool"),
  },
  {
    slug: "svg-to-png",
    title: "SVG to PNG",
    tagline: "Rasterise an SVG at up to 4× with a transparent or solid background.",
    category: "image",
    icon: Shapes,
    keywords: ["svg", "png", "rasterize", "convert", "vector", "export", "scale"],
    load: () => import("./svg/SvgToPngTool"),
  },
  {
    slug: "image-trace",
    title: "Image to SVG",
    tagline: "Trace a photo, logo or icon into flat-colour SVG shapes — a best-effort vector trace.",
    category: "image",
    icon: Spline,
    keywords: ["trace", "vectorize", "vectorise", "svg", "png", "jpg", "logo", "outline", "imagetracer"],
    load: () => import("./trace/TraceTool"),
  },
  {
    slug: "social-card",
    title: "Social card maker",
    tagline: "Turn a photo into exact-size social and OG images with smart crop, letterbox and title text.",
    category: "image",
    icon: Share2,
    keywords: ["social", "og", "open graph", "twitter", "instagram", "youtube", "thumbnail", "linkedin", "card", "title", "share"],
    load: () => import("./social/SocialCardTool"),
  },
  {
    slug: "meme",
    title: "Meme maker",
    tagline: "Caption a photo or a locally drawn template with draggable impact text and export PNG, JPEG or WebP.",
    category: "image",
    icon: Laugh,
    keywords: ["meme", "caption", "impact", "laugh", "funny", "text", "template", "image", "share"],
    load: () => import("./meme/MemeTool"),
  },
  {
    slug: "exif-meta",
    title: "EXIF & metadata",
    tagline: "Read camera, exposure, date and GPS metadata, then strip it losslessly without re-encoding.",
    category: "image",
    icon: ScanSearch,
    keywords: ["exif", "metadata", "gps", "camera", "privacy", "strip", "remove", "xmp", "iptc", "photo"],
    load: () => import("./exif/ExifTool"),
  },
  {
    slug: "id-photo",
    title: "Passport photo sheet",
    tagline: "Crop a portrait to common ID sizes and print a 300 dpi sheet with cut guides and a face-position guide.",
    category: "image",
    icon: IdCard,
    keywords: ["passport", "id", "photo", "visa", "print", "sheet", "4x6", "a4", "300 dpi", "portrait"],
    load: () => import("./id-photo/IdPhotoTool"),
  },
  {
    slug: "gif-maker",
    title: "GIF maker",
    tagline: "Turn still images into an animated GIF89a with a custom delay, loop flag, size and matte colour.",
    category: "image",
    icon: Film,
    keywords: ["gif", "animation", "animated", "frames", "loop", "delay", "maker", "gif89a"],
    load: () => import("./gif/GifTool"),
  },
  {
    slug: "frame-extract",
    title: "Extract animation frames",
    tagline: "Pull every frame out of an animated GIF, WebP or APNG into a ZIP of full-canvas PNGs with a timing manifest.",
    category: "image",
    icon: Layers,
    keywords: ["gif", "webp", "apng", "frames", "extract", "animation", "png", "zip", "split", "still"],
    load: () => import("./frames/FramesTool"),
  },
  {
    slug: "favicon-generator",
    title: "Favicon generator",
    tagline: "Turn one image into favicons, app icons, a manifest and a ready-to-ship ZIP.",
    category: "image",
    icon: AppWindow,
    keywords: ["favicon", "ico", "app icon", "pwa", "manifest", "touch icon"],
    load: () => import("./favicon/FaviconTool"),
  },
  {
    slug: "image-collage",
    title: "Image collage",
    tagline: "Arrange up to 12 photos into a grid, row or column and export one image.",
    category: "image",
    icon: Grid2x2,
    keywords: ["collage", "grid", "combine", "montage", "stitch", "photos", "join", "row", "column"],
    load: () => import("./image-collage/CollageTool"),
  },
  {
    slug: "image-watermark",
    title: "Image watermark",
    tagline: "Stamp text onto a photo — position, opacity, size, colour or a tiled pattern.",
    category: "image",
    icon: Paintbrush,
    keywords: ["watermark", "stamp", "copyright", "brand", "photo", "text", "overlay", "tile"],
    load: () => import("./image-watermark/WatermarkTool"),
  },

  // --- PDF workshop ------------------------------------------------------
  {
    slug: "merge-pdf",
    title: "Merge PDF",
    tagline: "Join several PDFs into one, in the order you choose. Nothing leaves the tab.",
    category: "pdf",
    icon: Combine,
    keywords: ["merge", "combine", "join", "pdf"],
    load: () => import("./pdf-merge/MergePdfTool"),
  },
  {
    slug: "split-pdf",
    title: "Split & extract PDF",
    tagline: "Pull out page ranges or split a PDF page by page into a ZIP.",
    category: "pdf",
    icon: Scissors,
    keywords: ["split", "extract", "pages", "pdf", "range", "separate"],
    load: () => import("./pdf-split/SplitPdfTool"),
  },
  {
    slug: "organize-pdf",
    title: "Organize PDF pages",
    tagline: "See every page as a thumbnail, then rotate, reorder or remove pages.",
    category: "pdf",
    icon: LayoutGrid,
    keywords: ["organize", "reorder", "rotate", "delete", "pages", "pdf", "sort"],
    load: () => import("./pdf-organize/OrganizePdfTool"),
  },
  {
    slug: "images-to-pdf",
    title: "Images to PDF",
    tagline: "Turn JPEG, PNG and WebP images into a paged PDF with margins and presets.",
    category: "pdf",
    icon: ImagePlus,
    keywords: ["images", "jpg", "png", "webp", "pdf", "convert", "combine", "photos"],
    load: () => import("./images-to-pdf/ImagesToPdfTool"),
  },
  {
    slug: "pdf-to-images",
    title: "PDF to images",
    tagline: "Render PDF pages to JPG or PNG at screen, print or poster resolution.",
    category: "pdf",
    icon: ImageDown,
    keywords: ["pdf", "jpg", "png", "image", "render", "convert", "export"],
    load: () => import("./pdf-to-images/PdfToImagesTool"),
  },
  {
    slug: "pdf-to-text",
    title: "PDF to text",
    tagline: "Copy or download the selectable text from a PDF, page by page.",
    category: "pdf",
    icon: FileText,
    keywords: ["pdf", "text", "extract", "copy", "txt"],
    load: () => import("./pdf-text/PdfToTextTool"),
  },
  {
    slug: "watermark-pdf",
    title: "Watermark PDF",
    tagline: "Stamp text across a PDF — position, size, angle, opacity and colour.",
    category: "pdf",
    icon: Stamp,
    keywords: ["watermark", "stamp", "draft", "confidential", "pdf"],
    load: () => import("./pdf-watermark/WatermarkPdfTool"),
  },
  {
    slug: "pdf-page-numbers",
    title: "PDF page numbers",
    tagline: "Add page numbers with your format, position, starting number and margin.",
    category: "pdf",
    icon: ListOrdered,
    keywords: ["page numbers", "number", "pdf", "pagination", "footer"],
    load: () => import("./pdf-pagenumbers/PageNumbersTool"),
  },
  {
    slug: "pdf-metadata",
    title: "PDF metadata editor",
    tagline: "Read and edit the title, author, subject, keywords, creator, producer and language stored in a PDF.",
    category: "pdf",
    icon: Tags,
    keywords: ["pdf", "metadata", "title", "author", "subject", "keywords", "language", "properties", "info"],
    load: () => import("./pdf-metadata/PdfMetadataTool"),
  },
  {
    slug: "pdf-page-crop",
    title: "Crop, rotate & resize PDF pages",
    tagline: "Trim margins or keep a region, rotate pages in 90° steps, or fit every page to A4, Letter, Legal, A3 or A5.",
    category: "pdf",
    icon: Crop,
    keywords: ["pdf", "crop", "trim", "resize", "scale", "rotate", "paper", "a4", "letter", "margins", "pages"],
    load: () => import("./pdf-pages/ResizePdfTool"),
  },
  {
    slug: "pdf-extract-images",
    title: "Extract images from PDF",
    tagline: "Pull embedded JPEGs and decoded bitmaps out of a PDF into a ZIP with a manifest.",
    category: "pdf",
    icon: Images,
    keywords: ["pdf", "extract", "images", "pictures", "photos", "jpeg", "png", "zip", "xobject", "media"],
    load: () => import("./pdf-images/ExtractPdfImagesTool"),
  },
  {
    slug: "compare-pdf",
    title: "Compare two PDFs",
    tagline: "Diff two PDFs word by word, page by page, with side-by-side thumbnails and a copyable report.",
    category: "pdf",
    icon: GitCompareArrows,
    keywords: ["pdf", "compare", "diff", "changes", "two", "versions", "word", "text", "review", "report"],
    load: () => import("./pdf-compare/ComparePdfTool"),
  },
  {
    slug: "compress-pdf",
    title: "Compress PDF",
    tagline: "Rasterise pages to JPEG for scans or re-encode large Flate images, keeping text selectable.",
    category: "pdf",
    icon: Minimize2,
    keywords: ["pdf", "compress", "shrink", "reduce", "size", "optimise", "optimize", "jpeg", "rasterise", "scan"],
    load: () => import("./compress/CompressPdfTool"),
  },
  {
    slug: "sign-pdf",
    title: "Sign PDF",
    tagline: "Draw, type or upload a signature and flatten it onto the pages you choose — a visual signature, not a digital certificate.",
    category: "pdf",
    icon: PenLine,
    keywords: ["pdf", "sign", "signature", "esign", "initial", "draw", "type", "upload", "flatten"],
    load: () => import("./pdf-sign/SignPdfTool"),
  },
  {
    slug: "fill-pdf-form",
    title: "Fill PDF forms",
    tagline: "Detect AcroForm text boxes, checkboxes, dropdowns, radios and lists, fill them in and optionally flatten.",
    category: "pdf",
    icon: FormInput,
    keywords: ["pdf", "form", "fill", "acroform", "fields", "checkbox", "dropdown", "radio", "flatten"],
    load: () => import("./pdf-forms/FillPdfFormTool"),
  },

  // --- Documents & sheets ------------------------------------------------
  {
    slug: "excel-to-pdf",
    title: "Excel & CSV to PDF",
    tagline: "Preview an XLSX or CSV as a clean print sheet and save it as PDF.",
    category: "docs",
    icon: FileSpreadsheet,
    keywords: ["excel", "xlsx", "csv", "pdf", "print", "table", "spreadsheet", "convert"],
    load: () => import("./sheets-pdf/SheetsToPdfTool"),
  },
  {
    slug: "pdf-to-excel",
    title: "PDF to Excel",
    tagline: "Rebuild text-based PDF tables into an editable XLSX — a careful beta.",
    category: "docs",
    icon: Table2,
    keywords: ["pdf", "excel", "xlsx", "table", "extract", "convert", "spreadsheet"],
    load: () => import("./pdf-excel/PdfToExcelTool"),
  },
  {
    slug: "spreadsheet-converter",
    title: "Spreadsheet converter",
    tagline: "Convert XLSX and CSV between CSV, JSON and XLSX, sheet by sheet.",
    category: "docs",
    icon: ArrowLeftRight,
    keywords: ["xlsx", "csv", "json", "excel", "convert", "tsv", "spreadsheet"],
    load: () => import("./sheets-convert/SheetsConvertTool"),
  },
  {
    slug: "csv-viewer",
    title: "CSV viewer & cleaner",
    tagline: "Preview a CSV or TSV table, sort, filter, find and replace, trim, dedupe, drop columns and export CSV or XLSX.",
    category: "docs",
    icon: Table2,
    keywords: ["csv", "tsv", "table", "viewer", "clean", "cleaner", "sort", "filter", "dedupe", "replace", "trim", "xlsx"],
    load: () => import("./csv/CsvTool"),
  },
  {
    slug: "zip-tools",
    title: "ZIP toolkit",
    tagline: "Bundle files into a ZIP, or list an existing ZIP and extract only what you need.",
    category: "docs",
    icon: FolderArchive,
    keywords: ["zip", "unzip", "archive", "compress", "extract", "bundle", "deflate", "files"],
    load: () => import("./zip-tools/ZipTool"),
  },

  // --- Text & code -------------------------------------------------------
  {
    slug: "text-toolkit",
    title: "Text toolkit",
    tagline: "Change case, count words, slugify, sort or dedupe lines and make lorem ipsum.",
    category: "dev",
    icon: CaseSensitive,
    keywords: ["text", "case", "uppercase", "lowercase", "word count", "slug", "sort", "dedupe", "lorem"],
    load: () => import("./text/TextToolkitTool"),
  },
  {
    slug: "json-formatter",
    title: "JSON formatter",
    tagline: "Validate, pretty-print or minify JSON with clear error positions.",
    category: "dev",
    icon: Braces,
    keywords: ["json", "format", "pretty", "minify", "validate", "beautify"],
    load: () => import("./json/JsonTool"),
  },
  {
    slug: "base64-encoder",
    title: "Base64 & URL encoder",
    tagline: "Encode and decode Base64 and URL components as UTF-8 — text or files.",
    category: "dev",
    icon: Binary,
    keywords: ["base64", "url", "encode", "decode", "data url", "percent"],
    load: () => import("./encode/EncodeTool"),
  },
  {
    slug: "hash-checksum",
    title: "Hash & checksum",
    tagline: "MD5, SHA-1 and SHA-256/384/512 for text or a dropped file.",
    category: "dev",
    icon: Hash,
    keywords: ["hash", "md5", "sha256", "checksum", "verify", "digest"],
    load: () => import("./hash/HashTool"),
  },
  {
    slug: "uuid-generator",
    title: "UUID & ULID generator",
    tagline: "Generate UUID v4, time-ordered UUID v7 or ULID in batches, with copy and download.",
    category: "dev",
    icon: Fingerprint,
    keywords: ["uuid", "ulid", "guid", "v4", "v7", "identifier", "random", "generate"],
    load: () => import("./uuid/UuidTool"),
  },
  {
    slug: "jwt-decoder",
    title: "JWT decoder",
    tagline: "Decode a JWT's header, payload and expiry, and verify HS256/384/512 signatures locally.",
    category: "dev",
    icon: ShieldCheck,
    keywords: ["jwt", "token", "json web token", "decode", "verify", "hmac", "hs256", "claims", "expiry"],
    load: () => import("./jwt-decoder/JwtTool"),
  },
  {
    slug: "text-diff",
    title: "Text diff",
    tagline: "Compare two texts line by line — side-by-side, unified patch, copy or download.",
    category: "dev",
    icon: FileDiff,
    keywords: ["diff", "compare", "patch", "unified", "changes", "text", "side by side"],
    load: () => import("./text-diff/DiffTool"),
  },
  {
    slug: "regex-tester",
    title: "Regex tester",
    tagline: "Test JavaScript regular expressions live with match highlighting, capture groups, flags and replace preview.",
    category: "dev",
    icon: Search,
    keywords: ["regex", "regexp", "regular expression", "tester", "match", "capture", "groups", "flags", "replace", "pattern"],
    load: () => import("./regex/RegexTool"),
  },

  // --- Everyday ----------------------------------------------------------
  {
    slug: "qr-code",
    title: "QR code generator",
    tagline: "Make QR codes for text, links or Wi-Fi — PNG or SVG, never uploaded.",
    category: "everyday",
    icon: QrCode,
    keywords: ["qr", "qrcode", "wifi", "url", "png", "svg", "barcode"],
    load: () => import("./qr/QrTool"),
  },
  {
    slug: "barcode-generator",
    title: "Barcode generator",
    tagline: "Make Code 128, EAN-13, UPC-A, EAN-8, Code 39 and ITF-14 barcodes as SVG or PNG, with check digits and bulk ZIP export.",
    category: "everyday",
    icon: ScanBarcode,
    keywords: ["barcode", "code 128", "ean-13", "upc-a", "ean-8", "code 39", "itf-14", "svg", "png", "label", "sku", "bulk"],
    load: () => import("./barcode/BarcodeTool"),
  },
  {
    slug: "password-generator",
    title: "Password generator",
    tagline: "Strong random passwords with a readable entropy meter, made locally.",
    category: "everyday",
    icon: KeyRound,
    keywords: ["password", "random", "security", "entropy", "generate"],
    load: () => import("./password/PasswordTool"),
  },
  {
    slug: "unit-converter",
    title: "Unit converter",
    tagline: "Length, mass, temperature, data, area, speed and time — converted live.",
    category: "everyday",
    icon: Ruler,
    keywords: ["unit", "convert", "length", "weight", "temperature", "data", "metric", "imperial"],
    load: () => import("./units/UnitsTool"),
  },
  {
    slug: "timestamp-converter",
    title: "Timestamp converter",
    tagline: "Translate Unix timestamps, ISO strings and local dates both ways.",
    category: "everyday",
    icon: Clock,
    keywords: ["unix", "timestamp", "epoch", "date", "iso", "time", "timezone"],
    load: () => import("./timestamp/TimestampTool"),
  },
  {
    slug: "base-converter",
    title: "Number bases, Roman numerals & aspect ratio",
    tagline: "Convert between binary, octal, decimal, hex, base 32 and 36, Roman numerals, and simplify or scale aspect ratios.",
    category: "everyday",
    icon: Binary,
    keywords: ["base", "binary", "hex", "octal", "decimal", "radix", "roman", "numeral", "aspect", "ratio", "scale", "bit"],
    load: () => import("./bases/BasesTool"),
  },
  {
    slug: "color-tools",
    title: "Colour converter",
    tagline: "HEX, RGB and HSL in one place, with a WCAG contrast checker.",
    category: "everyday",
    icon: Palette,
    keywords: ["color", "colour", "hex", "rgb", "hsl", "contrast", "wcag", "accessibility"],
    load: () => import("./color/ColorTool"),
  },
  {
    slug: "calculators",
    title: "Calculators",
    tagline: "Percentage, VAT, stacked discounts, loan/EMI, compound interest, salary and tip-split calculators in one place.",
    category: "everyday",
    icon: Calculator,
    keywords: ["calculator", "percentage", "vat", "tax", "discount", "loan", "emi", "mortgage", "compound", "interest", "salary", "hourly", "tip", "split"],
    load: () => import("./calculators/CalculatorsTool"),
  },
  {
    slug: "cron-explainer",
    title: "Cron expression explainer",
    tagline: "Turn a 5 or 6-field cron expression into plain English and see the next 8 times it fires.",
    category: "everyday",
    icon: CalendarClock,
    keywords: ["cron", "crontab", "schedule", "explain", "expression", "next run", "scheduler", "calendar"],
    load: () => import("./cron/CronTool"),
  },
];

const TOOL_BY_SLUG = new Map(TOOLS.map((tool) => [tool.slug, tool]));

export function getTool(slug: string | undefined): ToolMeta | undefined {
  return slug ? TOOL_BY_SLUG.get(slug) : undefined;
}

export function getCategory(id: CategoryId): CategoryMeta {
  return CATEGORIES.find((category) => category.id === id) as CategoryMeta;
}

export function toolsInCategory(id: CategoryId): ToolMeta[] {
  return TOOLS.filter((tool) => tool.category === id);
}

/** Case-insensitive search over title, tagline, keywords and category label. */
export function filterTools(query: string, category: CategoryId | "all"): ToolMeta[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  return TOOLS.filter((tool) => {
    if (category !== "all" && tool.category !== category) return false;
    if (terms.length === 0) return true;
    const haystack = [
      tool.title,
      tool.tagline,
      tool.keywords.join(" "),
      getCategory(tool.category).label,
    ]
      .join(" ")
      .toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}
