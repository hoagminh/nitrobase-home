import { createFileRoute, notFound } from "@tanstack/react-router";
import { allDocs } from "content-collections";
import { DocsView } from "#/components/docs/DocsView";
import { PageShell } from "#/components/shared/PageShell";
import { getDocNavigationContext } from "#/constants/docs-navigation";
import { resolveLocale } from "#/libs/i18n";
import {
	buildBreadcrumbSchema,
	buildJsonLdGraph,
	buildTechArticleSchema,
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
		const { canonicalUrl: homeUrl } = getLocalizedSeoUrls(
			SITE_ORIGIN,
			"/",
			locale,
		);
		const { canonicalUrl: docsIndexUrl } = getLocalizedSeoUrls(
			SITE_ORIGIN,
			"/docs",
			locale,
		);
		const { currentSection } = getDocNavigationContext(doc.slug);
		const sectionTitle = currentSection
			? context.i18n._(currentSection.title)
			: undefined;
		const description =
			doc.description || context.i18n._("Nitrobase Technical Documentation");
		const imageUrl = globalSeoData?.image || "/uploads/hero-preview.png";

		const pageSeo: PageSeo = {
			title: `${doc.title}`,
			description,
			type: "article",
			canonicalUrl,
			locale,
			siteName: globalSeoData?.site_name || "Nitrobase",
			twitterHandle: globalSeoData?.twitter_handle || "@nitrobase",
			imageUrl,
			alternates,
			jsonLd: buildJsonLdGraph(
				buildTechArticleSchema({
					headline: doc.title,
					description,
					url: canonicalUrl,
					locale,
					section: sectionTitle,
					imageUrl,
				}),
				buildBreadcrumbSchema([
					{ name: "Nitrobase", url: homeUrl },
					{ name: context.i18n._("Docs"), url: docsIndexUrl },
					{ name: doc.title, url: canonicalUrl },
				]),
			),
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
