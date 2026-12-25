import { describe, expect, it } from "bun:test";
import {
	buildFaqPageSchema,
	buildJsonLdGraph,
	buildOrganizationSchema,
	buildSoftwareApplicationSchema,
	generatePageHead,
	getLocalizedSeoUrls,
	serializeJsonLd,
	toAbsoluteUrl,
} from "./seo";

describe("SEO utilities", () => {
	it("escapes < in JSON-LD to prevent </script> breakout", () => {
		const serialized = serializeJsonLd({
			headline: "Hello </script><script>alert(1)</script>",
		});
		expect(serialized).not.toContain("</script>");
		expect(serialized).toContain("\\u003c/script>");
	});

	it("normalizes trailing slashes on origin and builds localized alternates", () => {
		const { canonicalUrl, alternates } = getLocalizedSeoUrls(
			"https://nitrobase.app///",
			"/blog/test",
			"vi",
		);
		expect(canonicalUrl).toBe("https://nitrobase.app/vi/blog/test");
		expect(alternates.find((a) => a.hrefLang === "en")?.href).toBe(
			"https://nitrobase.app/blog/test",
		);
		expect(alternates.find((a) => a.hrefLang === "zh")?.href).toBe(
			"https://nitrobase.app/zh/blog/test",
		);
		expect(alternates.find((a) => a.hrefLang === "x-default")?.href).toBe(
			"https://nitrobase.app/blog/test",
		);
	});

	it("emits zh_CN og:locale for Chinese pages", () => {
		const head = generatePageHead({
			title: "测试",
			locale: "zh",
		});
		expect(
			head.meta.find((m) => "property" in m && m.property === "og:locale"),
		).toEqual({
			property: "og:locale",
			content: "zh_CN",
		});
	});

	it("resolves relative image paths to absolute URLs and emits og:locale tags", () => {
		const head = generatePageHead({
			title: "Test",
			locale: "en",
			imageUrl: "/uploads/hero-preview.png",
			jsonLd: { "@type": "Article", name: "</script>" },
		});
		expect(head.scripts).toHaveLength(1);
		expect(head.scripts[0].children).not.toContain("</script>");
		expect(
			head.meta.find((m) => "property" in m && m.property === "og:image"),
		).toEqual({
			property: "og:image",
			content: "https://nitrobase.app/uploads/hero-preview.png",
		});
		expect(
			head.meta.find((m) => "property" in m && m.property === "og:locale"),
		).toEqual({
			property: "og:locale",
			content: "en_US",
		});
	});

	it("preserves already-absolute URLs in toAbsoluteUrl", () => {
		expect(toAbsoluteUrl("https://cdn.example.com/img.png")).toBe(
			"https://cdn.example.com/img.png",
		);
		expect(toAbsoluteUrl("uploads/a.png", "https://nitrobase.app/")).toBe(
			"https://nitrobase.app/uploads/a.png",
		);
	});

	it("builds @graph JSON-LD with Organization, SoftwareApplication, and FAQPage", () => {
		const graph = buildJsonLdGraph(
			buildOrganizationSchema(),
			buildSoftwareApplicationSchema("Self-hosted PaaS"),
			buildFaqPageSchema([{ question: "Q1?", answer: "A1." }]),
			null,
		);
		const nodes = graph["@graph"] as Array<Record<string, unknown>>;
		expect(graph["@context"]).toBe("https://schema.org");
		expect(nodes).toHaveLength(3);
		expect(nodes[0]["@type"]).toBe("Organization");
		expect(nodes[1]["@type"]).toBe("SoftwareApplication");
		expect(nodes[1].softwareVersion).toBe("0.3.0");
		expect(nodes[2]["@type"]).toBe("FAQPage");
	});
});
