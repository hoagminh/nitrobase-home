import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import {
	type Author,
	allAuthors,
	allPosts,
	type Post,
} from "content-collections";
import type { Locale } from "#/libs/i18n";

export type BlogCategory = Post["category"];
export type BlogCategoryFilter = "all" | BlogCategory;

export const BLOG_CATEGORY_LABELS = {
	all: msg({ id: "All Posts" }),
	release: msg({ id: "Releases" }),
	engineering: msg({ id: "Engineering" }),
	tutorial: msg({ id: "Tutorials" }),
	announcement: msg({ id: "Announcements" }),
} satisfies Record<BlogCategoryFilter, MessageDescriptor>;

export const BLOG_CATEGORIES: readonly BlogCategoryFilter[] = [
	"all",
	"release",
	"engineering",
	"tutorial",
	"announcement",
];

/**
 * Returns published posts for the given locale (falling back to English per slug
 * when a localized translation is not yet available), sorted newest first.
 */
export function getLocalizedPosts(locale: Locale): Post[] {
	const published = allPosts.filter((post) => !post.draft);
	const bySlug = new Map<string, Post>();

	for (const post of published) {
		if (post.locale === "en" && !bySlug.has(post.slug)) {
			bySlug.set(post.slug, post);
		}
	}

	for (const post of published) {
		if (post.locale === locale) {
			bySlug.set(post.slug, post);
		}
	}

	return Array.from(bySlug.values()).sort((a, b) => {
		const dateDiff =
			new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
		if (!Number.isNaN(dateDiff) && dateDiff !== 0) {
			return dateDiff;
		}
		return b.publishedAt.localeCompare(a.publishedAt);
	});
}

/**
 * Resolves an author record by slug, falling back to the default `"nitrobase"` author.
 */
export function resolveAuthor(authorSlug?: string): Author | undefined {
	const target = authorSlug || "nitrobase";
	const direct = allAuthors.find((a) => a.slug === target);
	if (direct) return direct;
	if (target !== "nitrobase") {
		const fallback = allAuthors.find((a) => a.slug === "nitrobase");
		if (fallback) return fallback;
	}
	return allAuthors[0];
}

export function getPostBySlug(
	slug: string,
	locale: Locale,
): {
	post: Post;
	author: Author | undefined;
	relatedPosts: Post[];
	prevPost: Post | null;
	nextPost: Post | null;
} | null {
	const posts = getLocalizedPosts(locale);
	const index = posts.findIndex((p) => p.slug === slug);
	if (index === -1) return null;

	const post = posts[index];
	const prevPost = index > 0 ? posts[index - 1] : null;
	const nextPost = index < posts.length - 1 ? posts[index + 1] : null;
	const author = resolveAuthor(post.author);
	const relatedPosts = posts
		.filter((p) => p.slug !== post.slug)
		.sort((a, b) => {
			const aSame = a.category === post.category ? 1 : 0;
			const bSame = b.category === post.category ? 1 : 0;
			return bSame - aSame;
		})
		.slice(0, 3);

	return { post, author, relatedPosts, prevPost, nextPost };
}

/**
 * Formats an ISO/date string in UTC so SSR and browser renders match across time zones.
 */
export function formatBlogDate(
	dateStr: string,
	locale: Locale | string,
): string {
	const parsed = new Date(dateStr);
	if (Number.isNaN(parsed.getTime())) {
		return dateStr;
	}
	return new Intl.DateTimeFormat(locale, {
		year: "numeric",
		month: "short",
		day: "numeric",
		timeZone: "UTC",
	}).format(parsed);
}
