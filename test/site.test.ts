import { describe, expect, it } from "vitest";
import { resolveDocumentMeta, toolDescription } from "../src/lib/meta";
import { APP_NAME, HOME_TITLE, INFO_PAGES, canonicalUrl } from "../src/lib/site";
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
    expect(APP_NAME).toBe("All For One Tool");
    expect(HOME_TITLE).toBe("All For One Tool — local toolbox");
    const meta = resolveDocumentMeta("/");
    expect(meta).toEqual({
      title: "All For One Tool — local toolbox",
      description: expect.stringContaining("All For One Tool is a local toolbox"),
      canonical: "https://abdullah-shah-g.github.io/pulp/",
      indexable: true,
    });
  });

  it("gives every registry tool its own title, description and canonical URL", () => {
    const titles = new Set<string>();
    const canonicals = new Set<string>();
    for (const tool of TOOLS) {
      const meta = resolveDocumentMeta(`/tools/${tool.slug}`);
      expect(meta.title).toBe(`${tool.title} — All For One Tool`);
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
      expect(meta.title).toBe(`${page.title} — All For One Tool`);
      expect(meta.description).toBe(page.description);
      expect(meta.canonical).toBe(`https://abdullah-shah-g.github.io/pulp/${page.slug}/`);
      expect(meta.indexable).toBe(true);
    }
  });

  it("marks unknown paths as noindex and points canonical at the home page", () => {
    const meta = resolveDocumentMeta("/tools/not-a-tool");
    expect(meta.title).toBe("Page not found — All For One Tool");
    expect(meta.indexable).toBe(false);
    expect(meta.canonical).toBe("https://abdullah-shah-g.github.io/pulp/");
  });
});
