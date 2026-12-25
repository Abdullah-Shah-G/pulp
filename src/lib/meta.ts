import { getTool } from "../tools/registry";
import {
  APP_NAME,
  HOME_DESCRIPTION,
  HOME_TITLE,
  INFO_PAGES,
  SHARE_IMAGE_ALT,
  SHARE_IMAGE_HEIGHT,
  SHARE_IMAGE_URL,
  SHARE_IMAGE_WIDTH,
  SITE_URL,
  canonicalUrl,
} from "./site";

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

/**
 * Open Graph (property="…") and Twitter (name="…") card fields for a route.
 * The preview image is the same 1200×630 card on every page; the title,
 * description and URL follow the route being shared.
 */
export function resolveSocialMeta(meta: Pick<DocumentMeta, "title" | "description" | "canonical">): Record<string, string> {
  return {
    "og:type": "website",
    "og:site_name": APP_NAME,
    "og:locale": "en_GB",
    "og:title": meta.title,
    "og:description": meta.description,
    "og:url": meta.canonical,
    "og:image": SHARE_IMAGE_URL,
    "og:image:type": "image/png",
    "og:image:width": String(SHARE_IMAGE_WIDTH),
    "og:image:height": String(SHARE_IMAGE_HEIGHT),
    "og:image:alt": SHARE_IMAGE_ALT,
    "twitter:card": "summary_large_image",
    "twitter:title": meta.title,
    "twitter:description": meta.description,
    "twitter:image": SHARE_IMAGE_URL,
    "twitter:image:alt": SHARE_IMAGE_ALT,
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

function setPropertyMeta(property: string, content: string): void {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[property="${property}"]`);
  if (!element) {
    element = document.createElement("meta");
    element.setAttribute("property", property);
    document.head.appendChild(element);
  }
  element.content = content;
}

/** Apply route metadata to the live document (title, description, canonical, robots and share cards). */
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

  for (const [key, value] of Object.entries(resolveSocialMeta(meta))) {
    if (key.startsWith("og:")) setPropertyMeta(key, value);
    else setNamedMeta(key, value);
  }
}
