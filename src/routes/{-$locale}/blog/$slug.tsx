import { createFileRoute, notFound } from "@tanstack/react-router";
import { BlogPostView } from "#/components/blog/BlogPostView";
import { PageShell } from "#/components/shared/PageShell";
import { getPostBySlug } from "#/libs/blog";
import { resolveLocale } from "#/libs/i18n";
import {
	buildBlogPostingSchema,
	buildBreadcrumbSchema,
	buildJsonLdGraph,
	generatePageHead,
	getLocalizedSeoUrls,
	type PageSeo,
	SITE_ORIGIN,
} from "#/libs/seo";

export const Route = createFileRoute("/{-$locale}/blog/$slug")({
	loader: ({ context, params }) => {
		const locale = resolveLocale(context.i18n.locale);
		const globalSeoData = context.globalSeoData;
		const result = getPostBySlug(params.slug, locale);

		if (!result) {
			throw notFound();
		}

		const { post, author, relatedPosts, prevPost, nextPost } = result;
		const { canonicalUrl, alternates } = getLocalizedSeoUrls(
			SITE_ORIGIN,
			`/blog/${post.slug}`,
			locale,
		);
		const { canonicalUrl: homeUrl } = getLocalizedSeoUrls(
			SITE_ORIGIN,
			"/",
			locale,
		);
		const { canonicalUrl: blogIndexUrl } = getLocalizedSeoUrls(
			SITE_ORIGIN,
			"/blog",
			locale,
		);

		const imageUrl =
			post.coverImage || globalSeoData?.image || "/uploads/hero-preview.png";

		const pageSeo: PageSeo = {
			title: `${post.title} — ${context.i18n._("Nitrobase Blog")}`,
			description: post.description,
			keywords: post.tags.join(", "),
			type: "article",
			canonicalUrl,
			locale,
			siteName: globalSeoData?.site_name || "Nitrobase",
			twitterHandle: globalSeoData?.twitter_handle || "@nitrobase",
			imageUrl,
			alternates,
			meta: [
				{ property: "article:published_time", content: post.publishedAt },
				...(post.updatedAt
					? [{ property: "article:modified_time", content: post.updatedAt }]
					: []),
				{ property: "article:section", content: post.category },
				...post.tags.map((tag) => ({ property: "article:tag", content: tag })),
			],
			jsonLd: buildJsonLdGraph(
				buildBlogPostingSchema({
					headline: post.title,
					description: post.description,
					url: canonicalUrl,
					locale,
					datePublished: post.publishedAt,
					dateModified: post.updatedAt,
					authorName: author?.name || "Nitrobase Team",
					imageUrl,
					category: post.category,
					tags: post.tags,
				}),
				buildBreadcrumbSchema([
					{ name: "Nitrobase", url: homeUrl },
					{ name: context.i18n._("Blog"), url: blogIndexUrl },
					{ name: post.title, url: canonicalUrl },
				]),
			),
		};

		return { pageSeo, post, author, relatedPosts, prevPost, nextPost };
	},
	head: ({ loaderData }) => generatePageHead(loaderData?.pageSeo),
	component: BlogPostPage,
});

function BlogPostPage() {
	const { post, author, relatedPosts, prevPost, nextPost } =
		Route.useLoaderData();

	return (
		<PageShell>
			<BlogPostView
				post={post}
				author={author}
				relatedPosts={relatedPosts}
				prevPost={prevPost}
				nextPost={nextPost}
			/>
		</PageShell>
	);
}
