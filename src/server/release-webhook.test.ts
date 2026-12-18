import { describe, expect, it } from "bun:test";
import {
	renderReleaseNotesHtml,
	verifyGitHubSignature,
} from "#/routes/api/webhooks/release";

async function signPayload(payload: string, secret: string): Promise<string> {
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
	const hex = Array.from(new Uint8Array(mac))
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
	return `sha256=${hex}`;
}

describe("GitHub release webhook helpers", () => {
	it("verifies valid HMAC-SHA256 signatures and rejects tampered payloads", async () => {
		const secret = "whsec_test_secret_123";
		const payload = JSON.stringify({ action: "published" });
		const sig = await signPayload(payload, secret);

		expect(await verifyGitHubSignature(payload, sig, secret)).toBe(true);
		expect(await verifyGitHubSignature(`${payload} `, sig, secret)).toBe(false);
		expect(await verifyGitHubSignature(payload, sig, "wrong_secret")).toBe(
			false,
		);
		expect(await verifyGitHubSignature(payload, "md5=abc", secret)).toBe(false);
		expect(await verifyGitHubSignature(payload, null, secret)).toBe(false);
	});

	it("renders Markdown release notes safely while escaping raw HTML", () => {
		const md = [
			"## Highlights",
			"- Added **Cloud Sync** with `AES-256-GCM`",
			"- Check [Docs](https://nitrobase.app/docs)",
			"<script>alert(1)</script>",
		].join("\n");

		const html = renderReleaseNotesHtml(md);
		expect(html).toContain("<h3");
		expect(html).toContain("<strong>Cloud Sync</strong>");
		expect(html).toContain("<code");
		expect(html).toContain('href="https://nitrobase.app/docs"');
		expect(html).not.toContain("<script>");
		expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
	});
});
