import { createFileRoute, useLocation } from "@tanstack/react-router";
import { useEffect } from "react";
import { CtaBannerSection } from "#/components/landing/CtaBannerSection/CtaBannerSection";
import { FaqSection } from "#/components/landing/FaqSection/FaqSection";
import { FeaturesSection } from "#/components/landing/FeaturesSection/FeaturesSection";
import { Footer } from "#/components/landing/Footer/Footer";
import { HeroSection } from "#/components/landing/HeroSection/HeroSection";
import { HowItWorksSection } from "#/components/landing/HowItWorksSection/HowItWorksSection";
import layoutStyles from "#/components/landing/LandingLayout.module.css";
import { Navbar } from "#/components/landing/Navbar/Navbar";
import { SectionDivider } from "#/components/landing/SectionDivider/SectionDivider";
import { TechStackSection } from "#/components/landing/TechStackSection/TechStackSection";
import { resolveLocale } from "#/libs/i18n";
import { getLandingContent } from "#/libs/landing";
import {
	buildFaqPageSchema,
	buildJsonLdGraph,
	buildOrganizationSchema,
	buildSoftwareApplicationSchema,
	buildWebSiteSchema,
	generatePageHead,
	getLocalizedSeoUrls,
	type PageSeo,
	SITE_ORIGIN,
} from "#/libs/seo";

export const Route = createFileRoute("/{-$locale}/")({
	loader: ({ context }) => {
		const locale = resolveLocale(context.i18n.locale);
		const globalSeoData = context.globalSeoData;
		const { faqItems } = getLandingContent(locale);

		const title =
			globalSeoData?.title ||
			"Nitrobase - Self-Host Supabase, Databases & Modern Backends on Your Own Servers";
		const description =
			globalSeoData?.description ||
			"Self-hosted PaaS & BaaS control panel. Connect any VPS over SSH, bootstrap Docker & Traefik v3, and deploy Supabase, Appwrite, PocketBase, databases, or Git apps with AES-256-GCM secrets, verified backups, Cloud Sync, and MCP server.";

		const { canonicalUrl, alternates } = getLocalizedSeoUrls(
			SITE_ORIGIN,
			"/",
			locale,
		);

		const pageSeo: PageSeo = {
			title,
			description,
			keywords: globalSeoData?.keywords,
			imageUrl: globalSeoData?.image || "/uploads/hero-preview.png",
			siteName: globalSeoData?.site_name || "Nitrobase",
			twitterHandle: globalSeoData?.twitter_handle || "@nitrobase",
			canonicalUrl,
			locale,
			alternates,
			jsonLd: buildJsonLdGraph(
				buildOrganizationSchema(),
				buildWebSiteSchema(locale),
				buildSoftwareApplicationSchema(description),
				buildFaqPageSchema(faqItems),
			),
		};

		return { pageSeo };
	},
	head: ({ loaderData }) => generatePageHead(loaderData?.pageSeo),
	component: LandingPage,
});

function LandingPage() {
	const location = useLocation();

	useEffect(() => {
		const hash = location.hash || window.location.hash.replace(/^#/, "");
		if (!hash) return;
		document.getElementById(hash)?.scrollIntoView({ behavior: "smooth" });
	}, [location.hash]);

	return (
		<main className={layoutStyles.main}>
			<Navbar />
			<div className={layoutStyles.gridFrame} aria-hidden="true">
				<div className={layoutStyles.verticalGuideLeft} />
				<div className={layoutStyles.verticalGuideRight} />
			</div>
			<HeroSection />
			<SectionDivider />
			<TechStackSection />
			<SectionDivider />
			<HowItWorksSection />
			<SectionDivider />
			<FeaturesSection />
			{/* <SectionDivider />
			<TestimonialsSection /> */}
			<SectionDivider />
			<FaqSection />
			<SectionDivider />
			<CtaBannerSection />
			<SectionDivider />
			<Footer />
		</main>
	);
}
