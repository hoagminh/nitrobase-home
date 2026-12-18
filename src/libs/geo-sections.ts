import { DOC_SECTIONS } from "#/constants/docs-navigation";
import type { GeoDocSection } from "#/server/geo";

/**
 * Converts `DOC_SECTIONS` into plain English section descriptors for GEO/sitemap feeds.
 */
export function getGeoDocSections(): readonly GeoDocSection[] {
	return DOC_SECTIONS.map((section) => ({
		id: section.id,
		title: section.title.id || section.id,
		slugs: section.items.map((item) => item.slug),
	}));
}
