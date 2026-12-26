import pagesData from "../content/pages.json";

/** Brand and site-wide constants shared by UI, metadata and tests. */
export const APP_NAME = "All For One";
export const APP_DESCRIPTOR = "local toolbox";
export const HOME_TITLE = `${APP_NAME} — ${APP_DESCRIPTOR}`;
export const HOME_DESCRIPTION =
  "All For One is a local toolbox for images, PDFs, documents, text and everyday files. Everything runs in your browser: nothing is uploaded, and it works offline.";

/** Production origin and base path of the public GitHub Pages site. */
export const SITE_ORIGIN = "https://abdullah-shah-g.github.io";
export const SITE_BASE = "/pulp/";
export const SITE_URL = `${SITE_ORIGIN}${SITE_BASE}`;

export const REPO_URL = "https://github.com/Abdullah-Shah-G/pulp";
export const ISSUES_URL = `${REPO_URL}/issues`;
export const SECURITY_URL = `${REPO_URL}/security/advisories/new`;

/** Social sharing card shown when a link is pasted into chat or social apps. */
export const SHARE_IMAGE_URL = `${SITE_URL}og-image.png`;
export const SHARE_IMAGE_WIDTH = 1200;
export const SHARE_IMAGE_HEIGHT = 630;
export const SHARE_IMAGE_ALT = `${APP_NAME} — ${APP_DESCRIPTOR}`;

export type InfoPageSlug = "about" | "contact" | "privacy" | "terms" | "accessibility";

export interface InfoPageMeta {
  slug: InfoPageSlug;
  title: string;
  navLabel: string;
  description: string;
}

export const INFO_PAGES = pagesData.pages as InfoPageMeta[];
export const INFO_PAGES_UPDATED_ISO = pagesData.updated;

/** Display date for the last review of the information pages. */
export const INFO_PAGES_UPDATED_LABEL = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
}).format(new Date(`${INFO_PAGES_UPDATED_ISO}T00:00:00Z`));

/**
 * Build the production canonical URL for a router path. Tool and information
 * pages live in directories, so their canonical form ends with a slash.
 */
export function canonicalUrl(routePath: string, base: string = SITE_BASE): string {
  const clean = routePath.replace(/^\/+|\/+$/g, "");
  const prefix = base.endsWith("/") ? base : `${base}/`;
  return clean.length > 0 ? `${SITE_ORIGIN}${prefix}${clean}/` : `${SITE_ORIGIN}${prefix}`;
}

export function getInfoPage(slug: string | undefined): InfoPageMeta | undefined {
  return INFO_PAGES.find((page) => page.slug === slug);
}
