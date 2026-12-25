import { describe, expect, it } from "bun:test";
import { isHomePath, localizeHtmlLinks } from "./navigation";

describe("Navigation helpers", () => {
	it("identifies root and localized home paths", () => {
		expect(isHomePath("/")).toBe(true);
		expect(isHomePath("/vi")).toBe(true);
		expect(isHomePath("/de/")).toBe(true);
		expect(isHomePath("/zh")).toBe(true);
		expect(isHomePath("/blog")).toBe(false);
		expect(isHomePath("/vi/docs")).toBe(false);
	});

	it("returns HTML unchanged for the default English locale", () => {
		const html =
			'<a href="/docs/getting-started/quickstart-vps">Quickstart</a>';
		expect(localizeHtmlLinks(html, "en")).toBe(html);
	});

	it("prefixes internal app links in compiled Markdown HTML for non-default locales", () => {
		const html = [
			'<a href="/docs/backup-recovery/restore-drills">Restore Drills</a>',
			'<a class="link" href="/docs/guides/supabase-cloud-sync#step-2">Sync</a>',
			'<a href="/blog/introducing-nitrobase-v0-3-0">Release</a>',
			'<a href="/policy">Privacy</a>',
			'<a href="/terms-of-service">Terms</a>',
			'<a href="/">Home</a>',
			'<a href="/#features">Features</a>',
		].join(" ");

		const result = localizeHtmlLinks(html, "zh");
		expect(result).toContain('href="/zh/docs/backup-recovery/restore-drills"');
		expect(result).toContain(
			'href="/zh/docs/guides/supabase-cloud-sync#step-2"',
		);
		expect(result).toContain('href="/zh/blog/introducing-nitrobase-v0-3-0"');
		expect(result).toContain('href="/zh/policy"');
		expect(result).toContain('href="/zh/terms-of-service"');
		expect(result).toContain('href="/zh"');
		expect(result).toContain('href="/zh/#features"');
	});

	it("leaves already-localized, external, anchor, API, and asset links untouched", () => {
		const html = [
			'<a href="/zh/docs/intro">Already zh</a>',
			'<a href="/vi/blog/post">Already vi</a>',
			'<a href="https://github.com/AydenGroup/nitrobase">GitHub</a>',
			'<a href="#section-1">Anchor</a>',
			'<a href="/install.sh">Install</a>',
			'<a href="/api/v1/health">API</a>',
			'<img src="/uploads/cover.jpg" alt="cover" />',
		].join(" ");

		expect(localizeHtmlLinks(html, "zh")).toBe(html);
	});
});
