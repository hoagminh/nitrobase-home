import { createFileRoute } from "@tanstack/react-router";
import { allLegals } from "content-collections";
import { Footer } from "#/components/landing/Footer/Footer";
import { Navbar } from "#/components/landing/Navbar/Navbar";
import { LegalDocumentView } from "#/components/legal/LegalDocumentView";
import type { Locale } from "#/libs/i18n";
import {
	generatePageHead,
	getLocalizedSeoUrls,
	type PageSeo,
} from "#/libs/seo";

export const Route = createFileRoute("/{-$locale}/terms-of-service")({
	loader: ({ context }) => {
		const locale = (context.i18n.locale as Locale) || "en";
		const globalSeoData = context.globalSeoData;
		const doc =
			allLegals.find((l) => l.slug === "terms" && l.locale === locale) ||
			allLegals.find((l) => l.slug === "terms" && l.locale === "en") ||
			allLegals[0];

		const { canonicalUrl, alternates } = getLocalizedSeoUrls(
			"https://nitrobase.app",
			"/terms-of-service",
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
	component: TermsOfServicePage,
});

function TermsOfServicePage() {
	const { doc } = Route.useLoaderData();

	return (
		<div
			style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}
		>
			<Navbar />
			<main style={{ flex: 1 }}>
				<LegalDocumentView doc={doc} activeSlug="terms" />
			</main>
			<Footer />
		</div>
	);
}
