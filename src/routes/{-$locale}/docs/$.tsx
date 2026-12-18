import { createFileRoute, notFound } from "@tanstack/react-router";
import { allDocs } from "content-collections";
import { DocsView } from "#/components/docs/DocsView";
import { PageShell } from "#/components/shared/PageShell";
import { resolveLocale } from "#/libs/i18n";
import {
	generatePageHead,
	getLocalizedSeoUrls,
	type PageSeo,
	SITE_ORIGIN,
} from "#/libs/seo";

export const Route = createFileRoute("/{-$locale}/docs/$")({
	loader: ({ context, params }) => {
		const locale = resolveLocale(context.i18n.locale);
		const globalSeoData = context.globalSeoData;
		const splat = params._splat || "getting-started/introduction";

		// Find localized document or fallback to English
		const doc =
			allDocs.find((d) => d.slug === splat && d.locale === locale) ||
			allDocs.find((d) => d.slug === splat && d.locale === "en");

		if (!doc) {
			throw notFound();
		}

		const { canonicalUrl, alternates } = getLocalizedSeoUrls(
			SITE_ORIGIN,
			`/docs/${doc.slug}`,
			locale,
		);

		const pageSeo: PageSeo = {
			title: `${doc.title}`,
			description:
				doc.description || context.i18n._("Nitrobase Technical Documentation"),
			type: "article",
			canonicalUrl,
			locale,
			siteName: globalSeoData?.site_name || "Nitrobase",
			twitterHandle: globalSeoData?.twitter_handle || "@nitrobase",
			imageUrl: globalSeoData?.image || "/uploads/hero-preview.png",
			alternates,
		};

		return { pageSeo, doc, splat };
	},
	head: ({ loaderData }) => generatePageHead(loaderData?.pageSeo),
	component: DocDetailPage,
});

function DocDetailPage() {
	const { doc, splat } = Route.useLoaderData();

	return (
		<PageShell>
			<DocsView doc={doc} currentSlug={splat} />
		</PageShell>
	);
}
