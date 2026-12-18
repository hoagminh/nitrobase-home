import { createFileRoute, notFound } from "@tanstack/react-router";
import { allLegals } from "content-collections";
import { LegalDocumentView } from "#/components/legal/LegalDocumentView";
import { PageShell } from "#/components/shared/PageShell";
import { resolveLocale } from "#/libs/i18n";
import {
	generatePageHead,
	getLocalizedSeoUrls,
	type PageSeo,
	SITE_ORIGIN,
} from "#/libs/seo";

export const Route = createFileRoute("/{-$locale}/policy")({
	loader: ({ context }) => {
		const locale = resolveLocale(context.i18n.locale);
		const globalSeoData = context.globalSeoData;
		const doc =
			allLegals.find((l) => l.slug === "policy" && l.locale === locale) ||
			allLegals.find((l) => l.slug === "policy" && l.locale === "en");

		if (!doc) {
			throw notFound();
		}

		const { canonicalUrl, alternates } = getLocalizedSeoUrls(
			SITE_ORIGIN,
			"/policy",
			locale,
		);

		const pageSeo: PageSeo = {
			title: `Nitrobase · ${doc.title}`,
			description: doc.description,
			type: "article",
			canonicalUrl,
			locale,
			siteName: globalSeoData?.site_name || "Nitrobase",
			twitterHandle: globalSeoData?.twitter_handle || "@nitrobase",
			imageUrl: globalSeoData?.image || "/uploads/hero-preview.png",
			alternates,
		};

		return { pageSeo, doc };
	},
	head: ({ loaderData }) => generatePageHead(loaderData?.pageSeo),
	component: PolicyPage,
});

function PolicyPage() {
	const { doc } = Route.useLoaderData();

	return (
		<PageShell>
			<LegalDocumentView doc={doc} activeSlug="policy" />
		</PageShell>
	);
}
