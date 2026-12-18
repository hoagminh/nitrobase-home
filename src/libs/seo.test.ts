import { describe, expect, it } from "bun:test";
import { generatePageHead, getLocalizedSeoUrls, serializeJsonLd } from "./seo";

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
		expect(alternates.find((a) => a.hrefLang === "x-default")?.href).toBe(
			"https://nitrobase.app/blog/test",
		);
	});

	it("generates safe ld+json script tag in head output", () => {
		const head = generatePageHead({
			title: "Test",
			locale: "en",
			jsonLd: { "@type": "Article", name: "</script>" },
		});
		expect(head.scripts).toHaveLength(1);
		expect(head.scripts[0].children).not.toContain("</script>");
	});
});
