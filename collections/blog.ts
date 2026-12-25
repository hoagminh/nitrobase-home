import { defineCollection } from "@content-collections/core";
import { z } from "zod";
import { compileRichMarkdown } from "./markdown";

/**
 * Table-of-contents heading extracted from a blog post's Markdown source.
 */
export type BlogHeading = {
	id: string;
	text: string;
	level: 2 | 3;
};

/**
 * Converts a heading string into a URL-safe anchor slug.
 */
export function slugifyHeading(text: string): string {
	return text
		.toLowerCase()
		.replace(/<[^>]+>/g, "")
		.replace(/[^\p{L}\p{N}\s-]/gu, "")
		.trim()
		.replace(/\s+/g, "-");
}

/**
 * Extracts level-2 and level-3 headings from Markdown while ignoring fenced code blocks.
 */
export function extractHeadings(markdown: string): BlogHeading[] {
	const headings: BlogHeading[] = [];
	const lines = markdown.split(/\r?\n/);
	let inCodeBlock = false;

	for (const line of lines) {
		if (/^```/.test(line.trim())) {
			inCodeBlock = !inCodeBlock;
			continue;
		}
		if (inCodeBlock) continue;

		const match = line.match(/^(#{2,3})\s+(.+)$/);
		if (!match) continue;

		const level: 2 | 3 = match[1].length === 2 ? 2 : 3;
		const rawText = match[2].replace(/\s+#*$/, "").trim();
		const id = slugifyHeading(rawText);
		if (id) {
			headings.push({ id, text: rawText, level });
		}
	}

	return headings;
}

const CJK_CHAR_REGEX =
	/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;

/**
 * Estimates reading time in minutes using ~450 CJK characters/min and ~200 Latin words/min (minimum 1 minute).
 */
export function estimateReadingTimeMinutes(markdown: string): number {
	const plainText = markdown
		.replace(/```[\s\S]*?```/g, " ")
		.replace(/`[^`]*`/g, " ")
		.replace(/!\[.*?\]\(.*?\)/g, " ")
		.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
		.replace(/[#>*_~\-|]/g, " ")
		.trim();
	if (!plainText) return 1;

	const cjkMatches = plainText.match(CJK_CHAR_REGEX);
	const cjkCount = cjkMatches ? cjkMatches.length : 0;
	const nonCjkText = plainText.replace(CJK_CHAR_REGEX, " ").trim();
	const wordCount = nonCjkText ? nonCjkText.split(/\s+/).length : 0;

	return Math.max(1, Math.ceil(cjkCount / 450 + wordCount / 200));
}

/**
 * Multilingual blog posts content collection (`contents/blog/<locale>/*.md`).
 */
export const posts = defineCollection({
	name: "posts",
	directory: "contents/blog",
	include: "**/*.md",
	schema: z.object({
		title: z.string(),
		description: z.string(),
		publishedAt: z.string(),
		updatedAt: z.string().nullable().optional(),
		author: z.string().default("nitrobase"),
		category: z
			.enum(["release", "engineering", "tutorial", "announcement"])
			.default("engineering"),
		tags: z.array(z.string()).default([]),
		coverImage: z.string().nullable().optional(),
		featured: z.boolean().optional().default(false),
		draft: z.boolean().optional().default(false),
		content: z.string(),
	}),
	transform: async (doc, context) => {
		const html = await compileRichMarkdown(context, doc);
		const normalized = doc._meta.path.replace(/\\/g, "/");
		const pathParts = normalized.split("/");
		const locale = pathParts[0] || "en";
		const slug = pathParts.slice(1).join("/").replace(/\.md$/, "");
		const readingTimeMinutes = estimateReadingTimeMinutes(doc.content);
		const headings = extractHeadings(doc.content);

		return {
			...doc,
			slug,
			locale,
			html,
			readingTimeMinutes,
			headings,
		};
	},
});
