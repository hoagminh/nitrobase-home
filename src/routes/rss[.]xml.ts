import { createFileRoute } from "@tanstack/react-router";
import { allPosts } from "content-collections";
import { buildRssXml, GEO_CACHE_CONTROL } from "#/server/geo";

export const Route = createFileRoute("/rss.xml")({
	server: {
		handlers: {
			GET: () => {
				const xml = buildRssXml({ posts: allPosts });
				return new Response(xml, {
					status: 200,
					headers: {
						"Content-Type": "application/rss+xml; charset=utf-8",
						"Cache-Control": GEO_CACHE_CONTROL,
					},
				});
			},
		},
	},
});
