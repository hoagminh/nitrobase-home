import type { MessageDescriptor } from "@lingui/core";
import { useLingui } from "@lingui/react";
import {
	landingFaq,
	landingFeature,
	landingTechPartner,
	landingTestimonial,
	landingWorkflowStep,
} from "content-collections";
import { type Locale, resolveLocale } from "#/libs/i18n";
import type { LandingContentData } from "../../collections/landing";

/**
 * Returns localized landing page sections with English fallbacks.
 */
export function getLandingContent(locale: Locale = "en"): LandingContentData {
	return {
		techPartners:
			(landingTechPartner[locale] || landingTechPartner.en)?.techPartners || [],
		workflowSteps:
			(landingWorkflowStep[locale] || landingWorkflowStep.en)?.workflowSteps ||
			[],
		benefitItems:
			(landingFeature[locale] || landingFeature.en)?.benefitItems || [],
		testimonials:
			(landingTestimonial[locale] || landingTestimonial.en)?.testimonials || [],
		faqItems: (landingFaq[locale] || landingFaq.en)?.faqItems || [],
	};
}

/**
 * React hook returning localized landing page content for the active Lingui locale.
 */
export function useLandingContent(): LandingContentData {
	const { i18n } = useLingui();
	const locale = resolveLocale(i18n.locale);
	return getLandingContent(locale);
}

export function resolveLandingText(
	text: string | MessageDescriptor | undefined,
	i18nTranslate: (descriptor: MessageDescriptor | string) => string,
): string {
	if (!text) return "";
	if (typeof text === "string") return text;
	return i18nTranslate(text);
}
