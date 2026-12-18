import { describe, expect, it } from "bun:test";
import { extractHeadings, slugifyHeading } from "./blog";
import { escapeCalloutTitle, transformCallouts } from "./markdown";

describe("Markdown collection helpers", () => {
	it("escapes HTML in callout titles to prevent injection", () => {
		const md = ":::warning[<img src=x onerror=alert(1)>]\nBody text\n:::";
		const html = transformCallouts(md);
		expect(html).not.toContain("<img");
		expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
		expect(escapeCalloutTitle('A & "B"')).toBe("A &amp; &quot;B&quot;");
	});

	it("extracts h2/h3 headings while skipping fenced code blocks", () => {
		const md = [
			"## Architecture Overview",
			"```md",
			"## Not a heading inside code",
			"```",
			"### Security & Encryption",
		].join("\n");

		const headings = extractHeadings(md);
		expect(headings).toEqual([
			{
				id: "architecture-overview",
				text: "Architecture Overview",
				level: 2,
			},
			{
				id: "security-encryption",
				text: "Security & Encryption",
				level: 3,
			},
		]);
		expect(slugifyHeading("Tiếng Việt Heading")).toBe("tiếng-việt-heading");
	});
});
