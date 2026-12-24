import { getTool } from "../tools/registry";
import { APP_NAME, HOME_DESCRIPTION, HOME_TITLE, INFO_PAGES, SITE_URL, canonicalUrl } from "./site";

export interface DocumentMeta {
  title: string;
  description: string;
  canonical: string;
  indexable: boolean;
}

export function toolDescription(tagline: string): string {
  return `${tagline} Runs entirely in your browser — no uploads, no account.`;
}

/** Resolve the document title, description, canonical URL and robots policy for a route path. */
export function resolveDocumentMeta(pathname: string): DocumentMeta {
  const clean = pathname.replace(/\/+$/, "") || "/";

  if (clean === "/") {
    return {
      title: HOME_TITLE,
      description: HOME_DESCRIPTION,
      canonical: canonicalUrl("/"),
      indexable: true,
    };
  }

  const toolMatch = clean.match(/^\/tools\/([^/]+)$/);
  const tool = toolMatch ? getTool(toolMatch[1]) : undefined;
  if (tool) {
    return {
      title: `${tool.title} — ${APP_NAME}`,
      description: toolDescription(tool.tagline),
      canonical: canonicalUrl(clean),
      indexable: true,
    };
  }

  const info = INFO_PAGES.find((page) => clean === `/${page.slug}`);
  if (info) {
    return {
      title: `${info.title} — ${APP_NAME}`,
      description: info.description,
      canonical: canonicalUrl(clean),
      indexable: true,
    };
  }

  return {
    title: `Page not found — ${APP_NAME}`,
    description: HOME_DESCRIPTION,
    canonical: SITE_URL,
    indexable: false,
  };
}

function setNamedMeta(name: string, content: string): void {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!element) {
    element = document.createElement("meta");
    element.name = name;
    document.head.appendChild(element);
  }
  element.content = content;
}

/** Apply route metadata to the live document (title, description, canonical, robots). */
export function applyDocumentMeta(meta: DocumentMeta): void {
  document.title = meta.title;
  setNamedMeta("description", meta.description);
  setNamedMeta("robots", meta.indexable ? "index, follow" : "noindex, follow");

  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement("link");
    canonical.rel = "canonical";
    document.head.appendChild(canonical);
  }
  canonical.href = meta.canonical;
}
