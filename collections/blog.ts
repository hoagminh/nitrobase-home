import { defineCollection } from "@content-collections/core";
import { compileMarkdown } from "@content-collections/markdown";
import rehypeShiki from "@shikijs/rehype";
import remarkGfm from "remark-gfm";
import { z } from "zod";

export type BlogHeading = {
	id: string;
	text: string;
	level: 2 | 3;
};

function slugifyHeading(text: string): string {
	return text
		.toLowerCase()
		.replace(/<[^>]+>/g, "")
		.replace(/[^\p{L}\p{N}\s-]/gu, "")
		.trim()
		.replace(/\s+/g, "-");
}

function extractHeadings(markdown: string): BlogHeading[] {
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
		if (match) {
			const level = match[1].length as 2 | 3;
			const rawText = match[2].replace(/\s+#*$/, "").trim();
			const id = slugifyHeading(rawText);
			if (id) {
				headings.push({ id, text: rawText, level });
			}
		}
	}

	return headings;
}

function estimateReadingTimeMinutes(markdown: string): number {
	const plainText = markdown
		.replace(/```[\s\S]*?```/g, " ")
		.replace(/`[^`]*`/g, " ")
		.replace(/!\[.*?\]\(.*?\)/g, " ")
		.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
		.replace(/[#>*_~\-|]/g, " ")
		.trim();
	const words = plainText ? plainText.split(/\s+/).length : 0;
	return Math.max(1, Math.ceil(words / 200));
}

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
	}),
	transform: async (doc, context) => {
		const contentWithCallouts = doc.content.replace(
			/:::(note|tip|caution|warning|info|danger)(?:\[(.*?)\])?\r?\n([\s\S]*?):::/g,
			(_, rawType, rawTitle, body) => {
				const type = rawType.toLowerCase();
				const title = rawTitle?.trim() || type.toUpperCase();
				return `<div class="docCallout docCallout-${type}"><div class="docCalloutHeader"><span class="docCalloutBadge">${type.toUpperCase()}</span><span class="docCalloutTitle">${title}</span></div><div class="docCalloutContent">\n\n${body.trim()}\n\n</div></div>`;
			},
		);

		const html = await compileMarkdown(
			context,
			{ ...doc, content: contentWithCallouts },
			{
				allowDangerousHtml: true,
				remarkPlugins: [remarkGfm],
				rehypePlugins: [
					[
						rehypeShiki,
						{
							themes: {
								light: "github-light",
								dark: "github-dark",
							},
							defaultColor: false,
							addLanguageClass: true,
						},
					],
				],
			},
		);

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
