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
 * Canonical public site origin used across SEO metadata, sitemaps, and structured data.
 */
export const SITE_ORIGIN = "https://nitrobase.app";

/**
 * Canonical brand and software identity used across JSON-LD schemas and GEO feeds.
 */
export const SITE_IDENTITY = {
	name: "Nitrobase",
	alternateName: "Nitrobase PaaS",
	origin: SITE_ORIGIN,
	softwareVersion: "0.3.0",
	githubUrl: "https://github.com/AydenGroup/nitrobase",
	discordUrl: "https://discord.gg/C6vPwEpNV7",
	supportEmail: "support@nitrobase.app",
	licenseUrl: "https://github.com/AydenGroup/nitrobase/blob/main/LICENSE",
	downloadUrl: `${SITE_ORIGIN}/install.sh`,
	logoUrl: `${SITE_ORIGIN}/icon-512.png`,
	defaultImageUrl: `${SITE_ORIGIN}/uploads/hero-preview.png`,
	sameAs: [
		"https://github.com/AydenGroup/nitrobase",
		"https://discord.gg/C6vPwEpNV7",
	],
	featureList: [
		"Self-hosted Supabase, Appwrite, and PocketBase deployment",
		"Automated VPS bootstrap with Docker and Traefik v3 SSL",
		"Cloudflare Tunnel zero-port-forwarding support",
		"AES-256-GCM encrypted secrets vault",
		"Automated S3/R2/B2 backups with isolated Restore Drills",
		"Supabase Cloud Sync for zero-downtime migration",
		"Standalone PostgreSQL, MySQL, MariaDB, MongoDB, and Redis",
		"Git deployments and custom Docker Compose support",
		"Model Context Protocol (MCP) server for AI coding agents",
		"REST API with OpenAPI specification and real-time SSE job logs",
	],
} as const;

const OG_LOCALE_MAP: Record<Locale, string> = {
	en: "en_US",
	vi: "vi_VN",
	de: "de_DE",
	fr: "fr_FR",
	zh: "zh_CN",
};

/**
 * Resolves a relative path or absolute URL into a canonical absolute URL.
 */
export function toAbsoluteUrl(
	urlOrPath: string,
	origin: string = SITE_ORIGIN,
): string {
	const trimmed = urlOrPath.trim();
	if (/^https?:\/\//i.test(trimmed)) {
		return trimmed;
	}
	const normalizedOrigin = origin.replace(/\/+$/, "");
	const normalizedPath = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
	return `${normalizedOrigin}${normalizedPath}`;
}

/**
 * Wraps multiple Schema.org nodes in a single JSON-LD `@graph` document.
 */
export function buildJsonLdGraph(
	...nodes: Array<Record<string, unknown> | null | undefined>
): Record<string, unknown> {
	return {
		"@context": "https://schema.org",
		"@graph": nodes.filter(Boolean),
	};
}

/**
 * Builds the canonical `Organization` JSON-LD node for Nitrobase.
 */
export function buildOrganizationSchema(): Record<string, unknown> {
	return {
		"@type": "Organization",
		"@id": `${SITE_ORIGIN}/#organization`,
		name: SITE_IDENTITY.name,
		url: SITE_ORIGIN,
		logo: {
			"@type": "ImageObject",
			url: SITE_IDENTITY.logoUrl,
		},
		email: SITE_IDENTITY.supportEmail,
		sameAs: [...SITE_IDENTITY.sameAs],
	};
}

/**
 * Builds the canonical `WebSite` JSON-LD node for a given locale.
 */
export function buildWebSiteSchema(locale: Locale): Record<string, unknown> {
	return {
		"@type": "WebSite",
		"@id": `${SITE_ORIGIN}/#website`,
		url: SITE_ORIGIN,
		name: SITE_IDENTITY.name,
		inLanguage: locale,
		publisher: {
			"@id": `${SITE_ORIGIN}/#organization`,
		},
	};
}

/**
 * Builds the `SoftwareApplication` JSON-LD node for Nitrobase.
 */
export function buildSoftwareApplicationSchema(
	description: string,
): Record<string, unknown> {
	return {
		"@type": "SoftwareApplication",
		"@id": `${SITE_ORIGIN}/#software`,
		name: SITE_IDENTITY.name,
		alternateName: SITE_IDENTITY.alternateName,
		url: SITE_ORIGIN,
		image: SITE_IDENTITY.defaultImageUrl,
		description,
		applicationCategory: "DeveloperApplication",
		applicationSubCategory: "Self-Hosted PaaS & BaaS Control Panel",
		operatingSystem: "Linux (Ubuntu, Debian), Docker",
		softwareVersion: SITE_IDENTITY.softwareVersion,
		downloadUrl: SITE_IDENTITY.downloadUrl,
		installUrl: `${SITE_ORIGIN}/docs/getting-started/quickstart-vps`,
		codeRepository: SITE_IDENTITY.githubUrl,
		license: SITE_IDENTITY.licenseUrl,
		featureList: [...SITE_IDENTITY.featureList],
		publisher: {
			"@id": `${SITE_ORIGIN}/#organization`,
		},
		offers: {
			"@type": "Offer",
			price: "0",
			priceCurrency: "USD",
		},
	};
}

/**
 * Builds a `FAQPage` JSON-LD node from structured FAQ items.
 */
export function buildFaqPageSchema(
	faqItems: ReadonlyArray<{ question: string; answer: string }>,
): Record<string, unknown> | null {
	if (faqItems.length === 0) return null;
	return {
		"@type": "FAQPage",
		mainEntity: faqItems.map((item) => ({
			"@type": "Question",
			name: item.question,
			acceptedAnswer: {
				"@type": "Answer",
				text: item.answer,
			},
		})),
	};
}

/**
 * Builds a `BreadcrumbList` JSON-LD node.
 */
export function buildBreadcrumbSchema(
	items: ReadonlyArray<{ name: string; url: string }>,
): Record<string, unknown> {
	return {
		"@type": "BreadcrumbList",
		itemListElement: items.map((item, index) => ({
			"@type": "ListItem",
			position: index + 1,
			name: item.name,
			item: toAbsoluteUrl(item.url),
		})),
	};
}

/**
 * Builds a `TechArticle` JSON-LD node for documentation pages.
 */
export function buildTechArticleSchema(params: {
	headline: string;
	description: string;
	url: string;
	locale: Locale;
	section?: string;
	imageUrl?: string;
}): Record<string, unknown> {
	return {
		"@type": "TechArticle",
		headline: params.headline,
		description: params.description,
		url: toAbsoluteUrl(params.url),
		inLanguage: params.locale,
		...(params.section ? { articleSection: params.section } : {}),
		image: toAbsoluteUrl(params.imageUrl || SITE_IDENTITY.defaultImageUrl),
		author: {
			"@id": `${SITE_ORIGIN}/#organization`,
		},
		publisher: buildOrganizationSchema(),
		mainEntityOfPage: {
			"@type": "WebPage",
			"@id": toAbsoluteUrl(params.url),
		},
	};
}

/**
 * Builds a `Blog` JSON-LD node for the blog index page.
 */
export function buildBlogSchema(params: {
	name: string;
	description: string;
	url: string;
	locale: Locale;
}): Record<string, unknown> {
	return {
		"@type": "Blog",
		name: params.name,
		description: params.description,
		url: toAbsoluteUrl(params.url),
		inLanguage: params.locale,
		publisher: buildOrganizationSchema(),
	};
}

/**
 * Builds a `BlogPosting` JSON-LD node for individual blog articles.
 */
export function buildBlogPostingSchema(params: {
	headline: string;
	description: string;
	url: string;
	locale: Locale;
	datePublished: string;
	dateModified?: string | null;
	authorName: string;
	imageUrl?: string;
	category?: string;
	tags?: readonly string[];
}): Record<string, unknown> {
	return {
		"@type": "BlogPosting",
		headline: params.headline,
		description: params.description,
		url: toAbsoluteUrl(params.url),
		inLanguage: params.locale,
		datePublished: params.datePublished,
		...(params.dateModified ? { dateModified: params.dateModified } : {}),
		image: toAbsoluteUrl(params.imageUrl || SITE_IDENTITY.defaultImageUrl),
		...(params.category ? { articleSection: params.category } : {}),
		...(params.tags && params.tags.length > 0
			? { keywords: params.tags.join(", ") }
			: {}),
		author: {
			"@type": "Person",
			name: params.authorName,
		},
		publisher: buildOrganizationSchema(),
		mainEntityOfPage: {
			"@type": "WebPage",
			"@id": toAbsoluteUrl(params.url),
		},
	};
}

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
	const imageUrl = seo.imageUrl ? toAbsoluteUrl(seo.imageUrl) : undefined;
	const imageAlt = seo.imageAlt || title;
	const twitterHandle = seo.twitterHandle;
	const siteName = seo.siteName;
	const ogLocale = OG_LOCALE_MAP[seo.locale];
	const ogLocaleAlternates = locales
		.filter((l) => l.code !== seo.locale)
		.map((l) => ({
			property: "og:locale:alternate",
			content: OG_LOCALE_MAP[l.code],
		}));

	return {
		meta: [
			{ title },
			...(description ? [{ name: "description", content: description }] : []),
			...(keywords ? [{ name: "keywords", content: keywords }] : []),
			{ property: "og:type", content: type },
			{ property: "og:locale", content: ogLocale },
			...ogLocaleAlternates,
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
