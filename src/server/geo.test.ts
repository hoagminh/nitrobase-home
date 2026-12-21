import { describe, expect, it } from "bun:test";
import {
	buildLlmsFullTxt,
	buildLlmsTxt,
	buildRssXml,
	buildSitemapXml,
	escapeXml,
	type GeoDocEntry,
	type GeoPostEntry,
} from "./geo";

const sampleDocs: GeoDocEntry[] = [
	{
		slug: "getting-started/introduction",
		locale: "en",
		title: "Introduction",
		description: "Overview of Nitrobase",
		content: "# Introduction\n\nNitrobase is a self-hosted PaaS.",
	},
	{
		slug: "getting-started/introduction",
		locale: "vi",
		title: "Giới thiệu",
		description: "Tổng quan Nitrobase",
		content: "# Giới thiệu",
	},
];

const samplePosts: GeoPostEntry[] = [
	{
		slug: "release-v0-3-0",
		locale: "en",
		title: "Nitrobase v0.3.0 & MCP",
		description: "MCP server & Restore Drills",
		publishedAt: "2026-12-10",
		updatedAt: "2026-12-12",
		category: "release",
		tags: ["mcp", "backups"],
		draft: false,
		content: "## Highlights\n\nShipped MCP server.",
	},
	{
		slug: "draft-post",
		locale: "en",
		title: "Internal Draft",
		description: "Should never appear",
		publishedAt: "2026-12-15",
		category: "engineering",
		tags: [],
		draft: true,
		content: "Secret draft",
	},
	{
		slug: "release-v0-3-0",
		locale: "vi",
		title: "Nitrobase v0.3.0 (VI)",
		description: "Bản tiếng Việt",
		publishedAt: "2026-12-10",
		category: "release",
		tags: ["mcp"],
		draft: false,
		content: "Nội dung tiếng Việt",
	},
];

describe("GEO feed generators", () => {
	it("escapes XML special characters", () => {
		expect(escapeXml(`A & B <C> "D" 'E'`)).toBe(
			"A &amp; B &lt;C&gt; &quot;D&quot; &apos;E&apos;",
		);
	});

	it("generates English-only sitemap excluding drafts and non-en locales", () => {
		const xml = buildSitemapXml({ docs: sampleDocs, posts: samplePosts });
		expect(xml).toContain("<loc>https://nitrobase.app/</loc>");
		expect(xml).not.toContain("<loc>https://nitrobase.app/docs</loc>");
		expect(xml).toContain(
			"<loc>https://nitrobase.app/docs/getting-started/introduction</loc>",
		);
		expect(xml).toContain(
			"<loc>https://nitrobase.app/blog/release-v0-3-0</loc>",
		);
		expect(xml).toContain("<lastmod>2026-12-12</lastmod>");
		expect(xml).not.toContain("draft-post");
		expect(xml).not.toContain("/vi/");
	});

	it("generates valid RSS 2.0 feed with escaped titles and no drafts", () => {
		const xml = buildRssXml({ posts: samplePosts });
		expect(xml).toContain("<title>Nitrobase v0.3.0 &amp; MCP</title>");
		expect(xml).toContain(
			'<atom:link href="https://nitrobase.app/rss.xml" rel="self" type="application/rss+xml" />',
		);
		expect(xml).not.toContain("Internal Draft");
	});

	it("generates llms.txt index with docs, blog, and FAQ sections", () => {
		const text = buildLlmsTxt({
			docs: sampleDocs,
			posts: samplePosts,
			faqItems: [{ question: "What is Nitrobase?", answer: "A PaaS." }],
		});
		expect(text).toContain("# Nitrobase");
		expect(text).toContain("https://nitrobase.app/llms-full.txt");
		expect(text).toContain(
			"- [Introduction](https://nitrobase.app/docs/getting-started/introduction): Overview of Nitrobase",
		);
		expect(text).toContain(
			"- [Nitrobase v0.3.0 & MCP](https://nitrobase.app/blog/release-v0-3-0)",
		);
		expect(text).toContain("### What is Nitrobase?");
		expect(text).not.toContain("Internal Draft");
	});

	it("generates llms-full.txt with full English Markdown content", () => {
		const text = buildLlmsFullTxt({
			docs: sampleDocs,
			posts: samplePosts,
			faqItems: [{ question: "What is Nitrobase?", answer: "A PaaS." }],
		});
		expect(text).toContain("Nitrobase is a self-hosted PaaS.");
		expect(text).toContain("Shipped MCP server.");
		expect(text).not.toContain("Secret draft");
		expect(text).not.toContain("Nội dung tiếng Việt");
	});
});
