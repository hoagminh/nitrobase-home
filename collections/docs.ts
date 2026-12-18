import { defineCollection } from "@content-collections/core";
import { z } from "zod";
import { compileRichMarkdown } from "./markdown";

/**
 * Multilingual technical documentation collection under `contents/docs/<locale>/`.
 */
export const docs = defineCollection({
	name: "docs",
	directory: "contents/docs",
	include: "**/*.md",
	schema: z.object({
		title: z.string(),
		description: z.string().nullable().optional(),
		order: z.number().nullable().optional(),
		content: z.string(),
	}),
	transform: async (doc, context) => {
		const html = await compileRichMarkdown(context, doc);
		const normalized = doc._meta.path.replace(/\\/g, "/");
		const pathParts = normalized.split("/");
		const locale = pathParts[0] || "en";
		const section = pathParts.length > 2 ? pathParts[1] : "getting-started";
		const slug = pathParts.slice(1).join("/").replace(/\.md$/, "");

		return {
			...doc,
			slug,
			locale,
			section,
			html,
		};
	},
});
