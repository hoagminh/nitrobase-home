import { createFileRoute } from "@tanstack/react-router";
import { allDocs, allPosts } from "content-collections";
import { getGeoDocSections } from "#/libs/geo-sections";
import { buildSitemapXml, GEO_CACHE_CONTROL } from "#/server/geo";

export const Route = createFileRoute("/sitemap.xml")({
	server: {
		handlers: {
			GET: () => {
				const xml = buildSitemapXml({
					docs: allDocs,
					posts: allPosts,
					sections: getGeoDocSections(),
				});
				return new Response(xml, {
					status: 200,
					headers: {
						"Content-Type": "application/xml; charset=utf-8",
						"Cache-Control": GEO_CACHE_CONTROL,
					},
				});
			},
		},
	},
});
