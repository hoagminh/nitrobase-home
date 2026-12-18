import { compileMarkdown } from "@content-collections/markdown";
import rehypeShiki from "@shikijs/rehype";
import remarkGfm from "remark-gfm";

const CALLOUT_REGEX =
	/:::(note|tip|caution|warning|info|danger)(?:\[(.*?)\])?\r?\n([\s\S]*?):::/g;

/**
 * Escapes HTML special characters in untrusted callout titles.
 */
export function escapeCalloutTitle(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

/**
 * Converts `:::type[Title] ... :::` admonition blocks into styled callout HTML.
 */
export function transformCallouts(markdown: string): string {
	return markdown.replace(
		CALLOUT_REGEX,
		(_, rawType: string, rawTitle: string | undefined, body: string) => {
			const type = rawType.toLowerCase();
			const title = escapeCalloutTitle(rawTitle?.trim() || type.toUpperCase());
			return `<div class="docCallout docCallout-${type}"><div class="docCalloutHeader"><span class="docCalloutBadge">${type.toUpperCase()}</span><span class="docCalloutTitle">${title}</span></div><div class="docCalloutContent">\n\n${body.trim()}\n\n</div></div>`;
		},
	);
}

type CompileContext = Parameters<typeof compileMarkdown>[0];
type CompileDocument = Parameters<typeof compileMarkdown>[1];

/**
 * Compiles Markdown with callout expansion, GFM tables, and dual-theme Shiki syntax highlighting.
 */
export async function compileRichMarkdown(
	context: CompileContext,
	doc: CompileDocument,
): Promise<string> {
	const contentWithCallouts = transformCallouts(doc.content);
	return compileMarkdown(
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
}
