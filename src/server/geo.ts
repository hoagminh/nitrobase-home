import { SITE_IDENTITY, SITE_ORIGIN } from "#/libs/seo";

/**
 * Shared edge cache header for generated XML/text discovery feeds.
 */
export const GEO_CACHE_CONTROL = "public, max-age=3600, s-maxage=86400";

/**
 * Plain documentation section grouping used to order docs in sitemaps and `llms.txt`.
 */
export interface GeoDocSection {
	id: string;
	title: string;
	slugs: readonly string[];
}

/**
 * Minimal documentation shape required by GEO/sitemap generators.
 */
export interface GeoDocEntry {
	slug: string;
	locale: string;
	title: string;
	description?: string | null;
	content: string;
}

/**
 * Minimal blog post shape required by GEO/sitemap/RSS generators.
 */
export interface GeoPostEntry {
	slug: string;
	locale: string;
	title: string;
	description: string;
	publishedAt: string;
	updatedAt?: string | null;
	category: string;
	tags: readonly string[];
	draft?: boolean;
	content: string;
}

/**
 * Minimal FAQ item shape required by `llms.txt` / `llms-full.txt`.
 */
export interface GeoFaqEntry {
	question: string;
	answer: string;
}

/**
 * Escapes XML special characters for safe inclusion in sitemap and RSS feeds.
 */
export function escapeXml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&apos;");
}

function normalizeIsoDate(dateStr?: string | null): string | null {
	if (!dateStr) return null;
	const parsed = new Date(dateStr);
	if (Number.isNaN(parsed.getTime())) return null;
	return parsed.toISOString().slice(0, 10);
}

function getEnglishDocsInOrder(
	docs: readonly GeoDocEntry[],
	sections?: readonly GeoDocSection[],
): readonly GeoDocEntry[] {
	const enDocs = docs.filter((doc) => doc.locale === "en");
	if (!sections || sections.length === 0) {
		return enDocs;
	}
	const bySlug = new Map(enDocs.map((doc) => [doc.slug, doc]));
	const ordered: GeoDocEntry[] = [];
	const seen = new Set<string>();

	for (const section of sections) {
		for (const slug of section.slugs) {
			const doc = bySlug.get(slug);
			if (doc && !seen.has(doc.slug)) {
				ordered.push(doc);
				seen.add(doc.slug);
			}
		}
	}

	for (const doc of enDocs) {
		if (!seen.has(doc.slug)) {
			ordered.push(doc);
		}
	}

	return ordered;
}

function getPublishedEnglishPosts(
	posts: readonly GeoPostEntry[],
): readonly GeoPostEntry[] {
	return posts
		.filter((post) => post.locale === "en" && !post.draft)
		.sort(
			(a, b) =>
				new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime(),
		);
}

/**
 * Generates an English-only XML sitemap covering landing, docs, blog, and legal pages.
 */
export function buildSitemapXml(params: {
	docs: readonly GeoDocEntry[];
	posts: readonly GeoPostEntry[];
	sections?: readonly GeoDocSection[];
	origin?: string;
}): string {
	const origin = (params.origin || SITE_ORIGIN).replace(/\/+$/, "");
	const orderedDocs = getEnglishDocsInOrder(params.docs, params.sections);
	const publishedPosts = getPublishedEnglishPosts(params.posts);
	const latestPostDate = publishedPosts[0]
		? normalizeIsoDate(
				publishedPosts[0].updatedAt || publishedPosts[0].publishedAt,
			)
		: null;

	const urls: Array<{
		loc: string;
		lastmod?: string | null;
		changefreq: string;
		priority: string;
	}> = [
		{
			loc: `${origin}/`,
			lastmod: latestPostDate,
			changefreq: "weekly",
			priority: "1.0",
		},
		{
			loc: `${origin}/docs`,
			changefreq: "weekly",
			priority: "0.9",
		},
		{
			loc: `${origin}/blog`,
			lastmod: latestPostDate,
			changefreq: "weekly",
			priority: "0.8",
		},
		...publishedPosts.map((post) => ({
			loc: `${origin}/blog/${post.slug}`,
			lastmod: normalizeIsoDate(post.updatedAt || post.publishedAt),
			changefreq: "monthly",
			priority: "0.8",
		})),
		...orderedDocs.map((doc) => ({
			loc: `${origin}/docs/${doc.slug}`,
			changefreq: "weekly",
			priority: "0.7",
		})),
		{
			loc: `${origin}/policy`,
			changefreq: "yearly",
			priority: "0.3",
		},
		{
			loc: `${origin}/terms-of-service`,
			changefreq: "yearly",
			priority: "0.3",
		},
	];

	const entries = urls
		.map((entry) => {
			const lines = [
				"  <url>",
				`    <loc>${escapeXml(entry.loc)}</loc>`,
				...(entry.lastmod
					? [`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`]
					: []),
				`    <changefreq>${entry.changefreq}</changefreq>`,
				`    <priority>${entry.priority}</priority>`,
				"  </url>",
			];
			return lines.join("\n");
		})
		.join("\n");

	return [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
		entries,
		"</urlset>",
		"",
	].join("\n");
}

/**
 * Generates an RSS 2.0 feed for published English blog posts.
 */
export function buildRssXml(params: {
	posts: readonly GeoPostEntry[];
	origin?: string;
}): string {
	const origin = (params.origin || SITE_ORIGIN).replace(/\/+$/, "");
	const publishedPosts = getPublishedEnglishPosts(params.posts);
	const lastBuildDate = publishedPosts[0]
		? new Date(publishedPosts[0].publishedAt).toUTCString()
		: new Date().toUTCString();

	const items = publishedPosts
		.map((post) => {
			const link = `${origin}/blog/${post.slug}`;
			const pubDate = new Date(post.publishedAt).toUTCString();
			const categories = [post.category, ...post.tags]
				.map((tag) => `      <category>${escapeXml(tag)}</category>`)
				.join("\n");
			return [
				"    <item>",
				`      <title>${escapeXml(post.title)}</title>`,
				`      <link>${escapeXml(link)}</link>`,
				`      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
				`      <pubDate>${escapeXml(pubDate)}</pubDate>`,
				`      <description>${escapeXml(post.description)}</description>`,
				...(categories ? [categories] : []),
				"    </item>",
			].join("\n");
		})
		.join("\n");

	return [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
		"  <channel>",
		`    <title>${escapeXml(`${SITE_IDENTITY.name} Blog`)}</title>`,
		`    <link>${escapeXml(`${origin}/blog`)}</link>`,
		`    <description>${escapeXml("Release notes, engineering deep dives, and self-hosting guides from the Nitrobase team.")}</description>`,
		"    <language>en</language>",
		`    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>`,
		`    <atom:link href="${escapeXml(`${origin}/rss.xml`)}" rel="self" type="application/rss+xml" />`,
		items,
		"  </channel>",
		"</rss>",
		"",
	].join("\n");
}

function buildProductOverviewLines(origin: string): string[] {
	return [
		`# ${SITE_IDENTITY.name}`,
		"",
		"> Nitrobase is a fair-source, self-hosted PaaS & BaaS control panel. Connect any Linux VPS over SSH, bootstrap Docker and Traefik v3 SSL automatically, and deploy Supabase, Appwrite, PocketBase, standalone databases, or Git apps with AES-256-GCM encrypted secrets, verified backups with Restore Drills, Supabase Cloud Sync, and a built-in MCP server for AI coding agents.",
		"",
		"## Key Facts",
		`- Website: ${origin}`,
		`- Current Version: v${SITE_IDENTITY.softwareVersion}`,
		`- Quick Install: \`curl -fsSL ${origin}/install.sh | bash\``,
		"- Supported Targets: Ubuntu / Debian Linux VPS (Docker + Traefik v3 or Cloudflare Tunnel)",
		"- Supported Stacks: Supabase, Appwrite, PocketBase, PostgreSQL, MySQL, MariaDB, MongoDB, Redis, Git apps, custom Docker Compose",
		"- Security: AES-256-GCM secrets encryption, isolated Docker networks, RBAC & team management",
		"- Backups & Migration: Scheduled S3/R2/B2 backups, automated isolated Restore Drills, Supabase Cloud Sync",
		"- Automation & AI: REST API (OpenAPI), real-time SSE job logs, Model Context Protocol (MCP) server",
		`- GitHub: ${SITE_IDENTITY.githubUrl}`,
		`- Discord Community: ${SITE_IDENTITY.discordUrl}`,
		`- Support: ${SITE_IDENTITY.supportEmail}`,
		`- Full Documentation & Blog Bundle: ${origin}/llms-full.txt`,
		`- RSS Feed: ${origin}/rss.xml`,
		`- Sitemap: ${origin}/sitemap.xml`,
	];
}

/**
 * Generates a concise `llms.txt` index following the llmstxt.org specification.
 */
export function buildLlmsTxt(params: {
	docs: readonly GeoDocEntry[];
	posts: readonly GeoPostEntry[];
	faqItems: readonly GeoFaqEntry[];
	sections?: readonly GeoDocSection[];
	origin?: string;
}): string {
	const origin = (params.origin || SITE_ORIGIN).replace(/\/+$/, "");
	const enDocs = params.docs.filter((doc) => doc.locale === "en");
	const enDocsBySlug = new Map(enDocs.map((doc) => [doc.slug, doc]));
	const publishedPosts = getPublishedEnglishPosts(params.posts);

	const lines: string[] = [...buildProductOverviewLines(origin), ""];

	lines.push("## Documentation");
	if (params.sections && params.sections.length > 0) {
		const seen = new Set<string>();
		for (const section of params.sections) {
			const sectionDocs = section.slugs
				.map((slug) => enDocsBySlug.get(slug))
				.filter((doc): doc is GeoDocEntry => Boolean(doc));

			if (sectionDocs.length === 0) continue;

			lines.push("", `### ${section.title}`);
			for (const doc of sectionDocs) {
				seen.add(doc.slug);
				const desc = doc.description?.trim();
				lines.push(
					desc
						? `- [${doc.title}](${origin}/docs/${doc.slug}): ${desc}`
						: `- [${doc.title}](${origin}/docs/${doc.slug})`,
				);
			}
		}
		const remaining = enDocs.filter((doc) => !seen.has(doc.slug));
		if (remaining.length > 0) {
			lines.push("", "### Other Documentation");
			for (const doc of remaining) {
				const desc = doc.description?.trim();
				lines.push(
					desc
						? `- [${doc.title}](${origin}/docs/${doc.slug}): ${desc}`
						: `- [${doc.title}](${origin}/docs/${doc.slug})`,
				);
			}
		}
	} else {
		for (const doc of enDocs) {
			const desc = doc.description?.trim();
			lines.push(
				desc
					? `- [${doc.title}](${origin}/docs/${doc.slug}): ${desc}`
					: `- [${doc.title}](${origin}/docs/${doc.slug})`,
			);
		}
	}

	if (publishedPosts.length > 0) {
		lines.push("", "## Blog & Release Notes");
		for (const post of publishedPosts) {
			lines.push(
				`- [${post.title}](${origin}/blog/${post.slug}) (${post.publishedAt}): ${post.description}`,
			);
		}
	}

	if (params.faqItems.length > 0) {
		lines.push("", "## Frequently Asked Questions");
		for (const faq of params.faqItems) {
			lines.push("", `### ${faq.question}`, faq.answer);
		}
	}

	lines.push(
		"",
		"## Legal",
		`- [Privacy Policy](${origin}/policy)`,
		`- [Terms of Service](${origin}/terms-of-service)`,
		"",
	);

	return lines.join("\n");
}

/**
 * Generates `llms-full.txt` containing the product overview, FAQ, and full English Markdown
 * of all documentation pages and published blog posts.
 */
export function buildLlmsFullTxt(params: {
	docs: readonly GeoDocEntry[];
	posts: readonly GeoPostEntry[];
	faqItems: readonly GeoFaqEntry[];
	sections?: readonly GeoDocSection[];
	origin?: string;
}): string {
	const origin = (params.origin || SITE_ORIGIN).replace(/\/+$/, "");
	const orderedDocs = getEnglishDocsInOrder(params.docs, params.sections);
	const publishedPosts = getPublishedEnglishPosts(params.posts);

	const sections: string[] = [buildProductOverviewLines(origin).join("\n")];

	if (params.faqItems.length > 0) {
		const faqLines = ["## Frequently Asked Questions"];
		for (const faq of params.faqItems) {
			faqLines.push("", `### ${faq.question}`, "", faq.answer);
		}
		sections.push(faqLines.join("\n"));
	}

	if (orderedDocs.length > 0) {
		const docBlocks = ["## Documentation (Full Content)"];
		for (const doc of orderedDocs) {
			docBlocks.push(
				"",
				"---",
				`### ${doc.title}`,
				`Source: ${origin}/docs/${doc.slug}`,
				...(doc.description ? [`Summary: ${doc.description}`] : []),
				"",
				doc.content.trim(),
			);
		}
		sections.push(docBlocks.join("\n"));
	}

	if (publishedPosts.length > 0) {
		const postBlocks = ["## Blog & Release Notes (Full Content)"];
		for (const post of publishedPosts) {
			postBlocks.push(
				"",
				"---",
				`### ${post.title}`,
				`Source: ${origin}/blog/${post.slug}`,
				`Published: ${post.publishedAt} | Category: ${post.category}`,
				`Summary: ${post.description}`,
				"",
				post.content.trim(),
			);
		}
		sections.push(postBlocks.join("\n"));
	}

	return `${sections.join("\n\n")}\n`;
}
