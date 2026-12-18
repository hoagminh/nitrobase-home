import { createFileRoute, notFound } from "@tanstack/react-router";
import { BlogPostView } from "#/components/blog/BlogPostView";
import { Footer } from "#/components/landing/Footer/Footer";
import { Navbar } from "#/components/landing/Navbar/Navbar";
import { getPostBySlug } from "#/libs/blog";
import type { Locale } from "#/libs/i18n";
import {
	generatePageHead,
	getLocalizedSeoUrls,
	type PageSeo,
} from "#/libs/seo";

export const Route = createFileRoute("/{-$locale}/blog/$slug")({
	loader: ({ context, params }) => {
		const locale = (context.i18n.locale as Locale) || "en";
		const globalSeoData = context.globalSeoData;
		const result = getPostBySlug(params.slug, locale);

		if (!result) {
			throw notFound();
		}

		const { post, author, relatedPosts, prevPost, nextPost } = result;
		const { canonicalUrl, alternates } = getLocalizedSeoUrls(
			"https://nitrobase.app",
			`/blog/${post.slug}`,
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
			jsonLd: {
				"@context": "https://schema.org",
				"@type": "BlogPosting",
				headline: post.title,
				description: post.description,
				datePublished: post.publishedAt,
				...(post.updatedAt ? { dateModified: post.updatedAt } : {}),
				author: {
					"@type": "Person",
					name: author?.name || "Nitrobase Team",
				},
				publisher: {
					"@type": "Organization",
					name: "Nitrobase",
					url: "https://nitrobase.app",
				},
				mainEntityOfPage: {
					"@type": "WebPage",
					"@id": canonicalUrl,
				},
			},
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
		<div
			style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}
		>
			<Navbar />
			<main style={{ flex: 1 }}>
				<BlogPostView
					post={post}
					author={author}
					relatedPosts={relatedPosts}
					prevPost={prevPost}
					nextPost={nextPost}
				/>
			</main>
			<Footer />
		</div>
	);
}
