import { createFileRoute } from "@tanstack/react-router";
import { BlogListView } from "#/components/blog/BlogListView";
import { PageShell } from "#/components/shared/PageShell";
import { getLocalizedPosts } from "#/libs/blog";
import { resolveLocale } from "#/libs/i18n";
import {
	generatePageHead,
	getLocalizedSeoUrls,
	type PageSeo,
	SITE_ORIGIN,
} from "#/libs/seo";

export const Route = createFileRoute("/{-$locale}/blog/")({
	loader: ({ context }) => {
		const locale = resolveLocale(context.i18n.locale);
		const globalSeoData = context.globalSeoData;
		const posts = getLocalizedPosts(locale);

		const { canonicalUrl, alternates } = getLocalizedSeoUrls(
			SITE_ORIGIN,
			"/blog",
			locale,
		);

		const pageSeo: PageSeo = {
			title: `Nitrobase - ${context.i18n._("Blog")}`,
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
		<PageShell>
			<BlogListView posts={posts} />
		</PageShell>
	);
}
