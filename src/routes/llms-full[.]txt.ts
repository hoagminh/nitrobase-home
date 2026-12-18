import { createFileRoute } from "@tanstack/react-router";
import { allDocs, allPosts } from "content-collections";
import { getGeoDocSections } from "#/libs/geo-sections";
import { getLandingContent } from "#/libs/landing";
import { buildLlmsFullTxt, GEO_CACHE_CONTROL } from "#/server/geo";

export const Route = createFileRoute("/llms-full.txt")({
	server: {
		handlers: {
			GET: () => {
				const { faqItems } = getLandingContent("en");
				const body = buildLlmsFullTxt({
					docs: allDocs,
					posts: allPosts,
					faqItems,
					sections: getGeoDocSections(),
				});
				return new Response(body, {
					status: 200,
					headers: {
						"Content-Type": "text/plain; charset=utf-8",
						"Cache-Control": GEO_CACHE_CONTROL,
					},
				});
			},
		},
	},
});
