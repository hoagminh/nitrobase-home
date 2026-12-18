import { defaultLocale, type Locale, locales } from "#/libs/i18n";

/**
 * Alternate hreflang link entry for multilingual SEO.
 */
export type AlternateEntry = {
	hrefLang: Locale | "x-default";
	href: string;
};

/**
 * Structured SEO metadata for a page route.
 */
export type PageSeo = {
	title: string;
	description?: string;
	keywords?: string;
	type?: "website" | "article";
	canonicalUrl?: string;
	imageUrl?: string;
	imageAlt?: string;
	locale: Locale;
	alternates?: AlternateEntry[];
	twitterHandle?: string;
	siteName?: string;
	meta?: Array<Record<string, string>>;
	jsonLd?: Record<string, unknown>;
};

/**
 * Canonical public site origin used across SEO metadata and sitemaps.
 */
export const SITE_ORIGIN = "https://nitrobase.app";

/**
 * Safely serializes JSON-LD so `</script>` cannot break out of a script tag.
 */
export function serializeJsonLd(data: Record<string, unknown>): string {
	return JSON.stringify(data).replaceAll("<", "\\u003c");
}

/**
 * Builds canonical and hreflang alternate URLs for a localized route path.
 */
export function getLocalizedSeoUrls(
	origin: string,
	path: string,
	locale: Locale,
): { canonicalUrl: string; alternates: AlternateEntry[] } {
	const normalizedOrigin = origin.replace(/\/+$/, "");
	const normalizedPath = path.startsWith("/") ? path : `/${path}`;
	const urlFor = (loc: Locale) =>
		loc === defaultLocale
			? `${normalizedOrigin}${normalizedPath}`
			: `${normalizedOrigin}/${loc}${normalizedPath}`;

	return {
		canonicalUrl: urlFor(locale),
		alternates: [
			...locales.map((l) => ({
				hrefLang: l.code,
				href: urlFor(l.code),
			})),
			{ hrefLang: "x-default", href: urlFor(defaultLocale) },
		],
	};
}

/**
 * Converts structured `PageSeo` metadata into TanStack Router `head()` tags.
 */
export function generatePageHead(seo?: PageSeo) {
	if (!seo) return { meta: [], links: [], scripts: [] };

	const title = seo.title;
	const description = seo.description;
	const keywords = seo.keywords;
	const type = seo.type || "website";
	const canonicalUrl = seo.canonicalUrl;
	const imageUrl = seo.imageUrl;
	const imageAlt = seo.imageAlt || title;
	const twitterHandle = seo.twitterHandle;
	const siteName = seo.siteName;

	return {
		meta: [
			{ title },
			...(description ? [{ name: "description", content: description }] : []),
			...(keywords ? [{ name: "keywords", content: keywords }] : []),
			{ property: "og:type", content: type },
			...(canonicalUrl ? [{ property: "og:url", content: canonicalUrl }] : []),
			{ property: "og:title", content: title },
			...(description
				? [{ property: "og:description", content: description }]
				: []),
			...(siteName ? [{ property: "og:site_name", content: siteName }] : []),
			...(imageUrl
				? [
						{ property: "og:image", content: imageUrl },
						{ property: "og:image:alt", content: imageAlt },
					]
				: []),
			{
				name: "twitter:card",
				content: imageUrl ? "summary_large_image" : "summary",
			},
			{ name: "twitter:title", content: title },
			...(description
				? [{ name: "twitter:description", content: description }]
				: []),
			...(canonicalUrl ? [{ name: "twitter:url", content: canonicalUrl }] : []),
			...(twitterHandle
				? [
						{ name: "twitter:site", content: twitterHandle },
						{ name: "twitter:creator", content: twitterHandle },
					]
				: []),
			...(imageUrl ? [{ name: "twitter:image", content: imageUrl }] : []),
			...(seo.meta || []),
		].filter(
			(tag) =>
				"title" in tag || (tag.content !== undefined && tag.content !== ""),
		),
		links: [
			...(canonicalUrl ? [{ rel: "canonical", href: canonicalUrl }] : []),
			...(seo.alternates
				? seo.alternates.map((alt) => ({
						rel: "alternate",
						hrefLang: alt.hrefLang,
						href: alt.href,
					}))
				: []),
		],
		scripts: seo.jsonLd
			? [
					{
						type: "application/ld+json",
						children: serializeJsonLd(seo.jsonLd),
					},
				]
			: [],
	};
}
