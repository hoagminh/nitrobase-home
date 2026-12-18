import { createFileRoute } from "@tanstack/react-router";
import { BlogListView } from "#/components/blog/BlogListView";
import { Footer } from "#/components/landing/Footer/Footer";
import { Navbar } from "#/components/landing/Navbar/Navbar";
import { getLocalizedPosts } from "#/libs/blog";
import type { Locale } from "#/libs/i18n";
import {
	generatePageHead,
	getLocalizedSeoUrls,
	type PageSeo,
} from "#/libs/seo";

export const Route = createFileRoute("/{-$locale}/blog/")({
	loader: ({ context }) => {
		const locale = (context.i18n.locale as Locale) || "en";
		const globalSeoData = context.globalSeoData;
		const posts = getLocalizedPosts(locale);

		const { canonicalUrl, alternates } = getLocalizedSeoUrls(
			"https://nitrobase.app",
			"/blog",
			locale,
		);

		const pageSeo: PageSeo = {
			title: `${context.i18n._("Blog")} — Nitrobase`,
			description: context.i18n._(
				"Release notes, engineering deep dives, and self-hosting guides from the Nitrobase team.",
			),
			type: "website",
			canonicalUrl,
			locale,
			siteName: globalSeoData?.site_name || "Nitrobase",
			twitterHandle: globalSeoData?.twitter_handle || "@nitrobase",
			imageUrl: globalSeoData?.image || "/uploads/hero-preview.png",
			alternates,
		};

		return { pageSeo, posts };
	},
	head: ({ loaderData }) => generatePageHead(loaderData?.pageSeo),
	component: BlogListPage,
});

function BlogListPage() {
	const { posts } = Route.useLoaderData();

	return (
		<div
			style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}
		>
			<Navbar />
			<main style={{ flex: 1 }}>
				<BlogListView posts={posts} />
			</main>
			<Footer />
		</div>
	);
}
