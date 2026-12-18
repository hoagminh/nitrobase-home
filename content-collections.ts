import { defineConfig } from "@content-collections/core";
import { authors } from "./collections/author";
import { posts } from "./collections/blog";
import { docs } from "./collections/docs";
import {
	landingFaq,
	landingFeatures,
	landingTechPartners,
	landingTestimonials,
	landingWorkflowSteps,
} from "./collections/landing";
import { legals } from "./collections/legal";
import { globalSeo } from "./collections/settings";

export default defineConfig({
	content: [
		authors,
		posts,
		docs,
		legals,
		globalSeo,
		landingTechPartners,
		landingWorkflowSteps,
		landingFeatures,
		landingTestimonials,
		landingFaq,
	],
});
