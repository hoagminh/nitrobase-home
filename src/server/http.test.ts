import { describe, expect, it } from "bun:test";
import { escapeHtml, parseEmailList, readBoundedText } from "./http";

describe("Server HTTP helpers", () => {
	it("escapes all critical HTML characters", () => {
		expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
			"&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
		);
	});

	it("rejects request bodies exceeding maxBytes via Content-Length", async () => {
		const req = new Request("https://nitrobase.app/api/test", {
			method: "POST",
			headers: { "content-length": "999999" },
			body: "small",
		});
		const result = await readBoundedText(req, 100);
		expect(result).toEqual({ ok: false, reason: "too_large" });
	});

	it("rejects streamed request bodies exceeding maxBytes", async () => {
		const bigPayload = "a".repeat(250);
		const req = new Request("https://nitrobase.app/api/test", {
			method: "POST",
			body: bigPayload,
		});
		const result = await readBoundedText(req, 100);
		expect(result).toEqual({ ok: false, reason: "too_large" });
	});

	it("reads valid request bodies within limit", async () => {
		const req = new Request("https://nitrobase.app/api/test", {
			method: "POST",
			body: '{"ok":true}',
		});
		const result = await readBoundedText(req, 1024);
		expect(result).toEqual({ ok: true, text: '{"ok":true}' });
	});

	it("parses comma-separated email lists with fallback", () => {
		expect(parseEmailList(" a@b.com , c@d.com , ", "fallback@x.com")).toEqual([
			"a@b.com",
			"c@d.com",
		]);
		expect(parseEmailList(undefined, "support@nitrobase.app")).toEqual([
			"support@nitrobase.app",
		]);
	});
});
