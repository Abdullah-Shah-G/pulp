import { describe, expect, it } from "vitest";
import { resolveDocumentMeta, resolveSocialMeta, toolDescription } from "../src/lib/meta";
import {
  APP_NAME,
  HOME_DESCRIPTION,
  HOME_TITLE,
  INFO_PAGES,
  SHARE_IMAGE_ALT,
  SHARE_IMAGE_URL,
  canonicalUrl,
} from "../src/lib/site";
import { TOOLS } from "../src/tools/registry";

describe("site metadata", () => {
  it("builds production canonical URLs under the /pulp/ base with trailing slashes", () => {
    expect(canonicalUrl("/")).toBe("https://abdullah-shah-g.github.io/pulp/");
    expect(canonicalUrl("/tools/image-press")).toBe(
      "https://abdullah-shah-g.github.io/pulp/tools/image-press/",
    );
    expect(canonicalUrl("/tools/image-press/")).toBe(
      "https://abdullah-shah-g.github.io/pulp/tools/image-press/",
    );
    expect(canonicalUrl("/privacy")).toBe("https://abdullah-shah-g.github.io/pulp/privacy/");
    expect(canonicalUrl("/", "/")).toBe("https://abdullah-shah-g.github.io/");
  });

  it("describes the home page with the exact brand and title", () => {
    expect(APP_NAME).toBe("All For One");
    expect(HOME_TITLE).toBe("All For One — local toolbox");
    const meta = resolveDocumentMeta("/");
    expect(meta).toEqual({
      title: "All For One — local toolbox",
      description: expect.stringContaining("All For One is a local toolbox"),
      canonical: "https://abdullah-shah-g.github.io/pulp/",
      indexable: true,
    });
  });

  it("gives every registry tool its own title, description and canonical URL", () => {
    const titles = new Set<string>();
    const canonicals = new Set<string>();
    for (const tool of TOOLS) {
      const meta = resolveDocumentMeta(`/tools/${tool.slug}`);
      expect(meta.title).toBe(`${tool.title} — All For One`);
      expect(meta.description).toBe(toolDescription(tool.tagline));
      expect(meta.description).toContain(tool.tagline);
      expect(meta.canonical).toBe(
        `https://abdullah-shah-g.github.io/pulp/tools/${tool.slug}/`,
      );
      expect(meta.indexable).toBe(true);
      expect(resolveDocumentMeta(`/tools/${tool.slug}/`)).toEqual(meta);
      titles.add(meta.title);
      canonicals.add(meta.canonical);
    }
    expect(titles.size).toBe(TOOLS.length);
    expect(canonicals.size).toBe(TOOLS.length);
  });

  it("gives each information page its own metadata", () => {
    for (const page of INFO_PAGES) {
      const meta = resolveDocumentMeta(`/${page.slug}`);
      expect(meta.title).toBe(`${page.title} — All For One`);
      expect(meta.description).toBe(page.description);
      expect(meta.canonical).toBe(`https://abdullah-shah-g.github.io/pulp/${page.slug}/`);
      expect(meta.indexable).toBe(true);
    }
  });

  it("marks unknown paths as noindex and points canonical at the home page", () => {
    const meta = resolveDocumentMeta("/tools/not-a-tool");
    expect(meta.title).toBe("Page not found — All For One");
    expect(meta.indexable).toBe(false);
    expect(meta.canonical).toBe("https://abdullah-shah-g.github.io/pulp/");
  });

  it("ships 62 tools including the v2.1.1, v2.2.0 and v2.3.0 batches", () => {
    expect(TOOLS).toHaveLength(62);
    expect(new Set(TOOLS.map((tool) => tool.slug)).size).toBe(62);
    for (const slug of [
      "image-collage",
      "image-watermark",
      "zip-tools",
      "uuid-generator",
      "jwt-decoder",
      "text-diff",
      "image-trace",
      "social-card",
      "meme",
      "exif-meta",
      "id-photo",
      "gif-maker",
      "frame-extract",
      "pdf-metadata",
      "pdf-page-crop",
      "pdf-extract-images",
      "compare-pdf",
      "compress-pdf",
      "sign-pdf",
      "fill-pdf-form",
      "csv-viewer",
      "regex-tester",
      "base-converter",
      "calculators",
      "cron-explainer",
      "barcode-generator",
      "formatters",
      "network-tools",
      "data-converter",
      "pdf-convert",
      "merge-pdf-images",
      "office-to-pdf",
      "image-gray",
      "image-upscale",
      "image-split",
      "image-circle",
    ]) {
      expect(TOOLS.some((tool) => tool.slug === slug)).toBe(true);
    }
  });

  it("resolves Open Graph and Twitter share cards for the home page", () => {
    const meta = resolveDocumentMeta("/");
    expect(resolveSocialMeta(meta)).toEqual({
      "og:type": "website",
      "og:site_name": "All For One",
      "og:locale": "en_GB",
      "og:title": HOME_TITLE,
      "og:description": HOME_DESCRIPTION,
      "og:url": "https://abdullah-shah-g.github.io/pulp/",
      "og:image": "https://abdullah-shah-g.github.io/pulp/og-image.png",
      "og:image:type": "image/png",
      "og:image:width": "1200",
      "og:image:height": "630",
      "og:image:alt": SHARE_IMAGE_ALT,
      "twitter:card": "summary_large_image",
      "twitter:title": HOME_TITLE,
      "twitter:description": HOME_DESCRIPTION,
      "twitter:image": SHARE_IMAGE_URL,
      "twitter:image:alt": SHARE_IMAGE_ALT,
    });
  });

  it("varies share-card title, description and URL per tool while keeping the image", () => {
    for (const tool of TOOLS) {
      const meta = resolveDocumentMeta(`/tools/${tool.slug}`);
      const social = resolveSocialMeta(meta);
      expect(social["og:title"]).toBe(`${tool.title} — All For One`);
      expect(social["twitter:title"]).toBe(`${tool.title} — All For One`);
      expect(social["og:description"]).toBe(toolDescription(tool.tagline));
      expect(social["twitter:description"]).toBe(toolDescription(tool.tagline));
      expect(social["og:url"]).toBe(`https://abdullah-shah-g.github.io/pulp/tools/${tool.slug}/`);
      expect(social["og:image"]).toBe("https://abdullah-shah-g.github.io/pulp/og-image.png");
      expect(social["twitter:image"]).toBe("https://abdullah-shah-g.github.io/pulp/og-image.png");
      expect(social["twitter:card"]).toBe("summary_large_image");
    }
  });

  it("keeps the share image on information pages and noindex unknown routes", () => {
    for (const page of INFO_PAGES) {
      const social = resolveSocialMeta(resolveDocumentMeta(`/${page.slug}`));
      expect(social["og:title"]).toBe(`${page.title} — All For One`);
      expect(social["og:url"]).toBe(`https://abdullah-shah-g.github.io/pulp/${page.slug}/`);
      expect(social["og:image"]).toBe("https://abdullah-shah-g.github.io/pulp/og-image.png");
    }
    const missing = resolveSocialMeta(resolveDocumentMeta("/nope"));
    expect(missing["og:title"]).toBe("Page not found — All For One");
    expect(missing["og:url"]).toBe("https://abdullah-shah-g.github.io/pulp/");
  });
});
