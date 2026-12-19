import { describe, expect, it } from "bun:test";
import {
	buildTargetCanonicalUrl,
	type DevtoArticle,
	fetchAllPublishedDevtoArticles,
	isDevtoCanonical,
	parseCliArgs,
	planCanonicalUpdates,
	runDevtoCanonicalSync,
	type SyncLogger,
	updateDevtoArticleCanonical,
} from "./devto-canonical";

function createSilentLogger(): SyncLogger {
	return {
		info: () => {},
		warn: () => {},
		error: () => {},
	};
}

describe("buildTargetCanonicalUrl", () => {
	it("normalizes trailing slashes on baseUrl and leading/trailing slashes on slug", () => {
		expect(
			buildTargetCanonicalUrl("https://nitrobase.app/", "/my-post-slug/"),
		).toBe("https://nitrobase.app/blog/my-post-slug");
	});
});

describe("isDevtoCanonical", () => {
	it("returns true when canonical matches article url or dev.to host", () => {
		expect(
			isDevtoCanonical(
				"https://dev.to/nitrobase/post-1",
				"https://dev.to/nitrobase/post-1",
			),
		).toBe(true);
		expect(
			isDevtoCanonical(
				"https://www.dev.to/nitrobase/post-1",
				"https://dev.to/nitrobase/other",
			),
		).toBe(true);
	});

	it("returns false for external domains", () => {
		expect(
			isDevtoCanonical(
				"https://hashnode.dev/post-1",
				"https://dev.to/nitrobase/post-1",
			),
		).toBe(false);
	});
});

describe("planCanonicalUpdates", () => {
	const localSlugs = new Set([
		"matched-empty",
		"matched-devto",
		"matched-already-synced",
		"matched-external",
	]);

	const articles: DevtoArticle[] = [
		{
			id: 1,
			title: "Matched empty",
			slug: "matched-empty",
			url: "https://dev.to/user/matched-empty",
			canonical_url: null,
		},
		{
			id: 2,
			title: "Matched devto canonical",
			slug: "matched-devto",
			url: "https://dev.to/user/matched-devto",
			canonical_url: "https://dev.to/user/matched-devto",
		},
		{
			id: 3,
			title: "Already synced",
			slug: "matched-already-synced",
			url: "https://dev.to/user/matched-already-synced",
			canonical_url: "https://nitrobase.app/blog/matched-already-synced/",
		},
		{
			id: 4,
			title: "External canonical",
			slug: "matched-external",
			url: "https://dev.to/user/matched-external",
			canonical_url: "https://otherblog.dev/post",
		},
		{
			id: 5,
			title: "Unmatched article",
			slug: "not-in-local-blog",
			url: "https://dev.to/user/not-in-local-blog",
			canonical_url: null,
		},
	];

	it("classifies actions safely without --force", () => {
		const actions = planCanonicalUpdates({
			articles,
			localSlugs,
			siteBaseUrl: "https://nitrobase.app",
			force: false,
		});

		expect(actions.map((a) => [a.article.id, a.kind])).toEqual([
			[1, "update"],
			[2, "update"],
			[3, "skip_already_synced"],
			[4, "skip_external_canonical"],
			[5, "skip_unmatched"],
		]);
		expect(actions[0]?.targetCanonical).toBe(
			"https://nitrobase.app/blog/matched-empty",
		);
	});

	it("overwrites external canonical when force is true", () => {
		const actions = planCanonicalUpdates({
			articles,
			localSlugs,
			siteBaseUrl: "https://nitrobase.app",
			force: true,
		});

		const externalAction = actions.find((a) => a.article.id === 4);
		expect(externalAction?.kind).toBe("update");
		expect(externalAction?.targetCanonical).toBe(
			"https://nitrobase.app/blog/matched-external",
		);
	});
});

describe("parseCliArgs", () => {
	it("defaults to dry-run mode", () => {
		const opts = parseCliArgs([]);
		expect(opts.apply).toBe(false);
		expect(opts.force).toBe(false);
		expect(opts.limit).toBeNull();
		expect(opts.siteBaseUrl).toBe("https://nitrobase.app");
	});

	it("parses apply, force, limit, delay-ms, and base-url flags", () => {
		const opts = parseCliArgs([
			"--apply",
			"--force",
			"--limit=5",
			"--delay-ms=250",
			"--base-url=https://nitrobase.app/",
		]);
		expect(opts.apply).toBe(true);
		expect(opts.force).toBe(true);
		expect(opts.limit).toBe(5);
		expect(opts.delayMs).toBe(250);
		expect(opts.siteBaseUrl).toBe("https://nitrobase.app");
	});

	it("throws on invalid limit or unknown argument", () => {
		expect(() => parseCliArgs(["--limit=0"])).toThrow();
		expect(() => parseCliArgs(["--unknown-flag"])).toThrow();
	});
});

describe("Dev.to API helpers", () => {
	it("fetchAllPublishedDevtoArticles paginates until short page", async () => {
		const calls: string[] = [];
		const page1: DevtoArticle[] = Array.from({ length: 100 }, (_, index) => ({
			id: index + 1,
			title: `Post ${index + 1}`,
			slug: `post-${index + 1}`,
			url: `https://dev.to/u/post-${index + 1}`,
		}));
		const page2: DevtoArticle[] = [
			{
				id: 101,
				title: "Post 101",
				slug: "post-101",
				url: "https://dev.to/u/post-101",
			},
		];

		const result = await fetchAllPublishedDevtoArticles({
			apiKey: "test-key",
			fetchFn: async (input) => {
				calls.push(input);
				const page = new URL(input).searchParams.get("page");
				const body = page === "1" ? page1 : page2;
				return new Response(JSON.stringify(body), { status: 200 });
			},
		});

		expect(calls.length).toBe(2);
		expect(result.length).toBe(101);
	});

	it("updateDevtoArticleCanonical sends only canonical_url and retries on 429", async () => {
		const payloads: string[] = [];
		const sleeps: number[] = [];
		let attempts = 0;

		await updateDevtoArticleCanonical({
			apiKey: "secret-key",
			articleId: 42,
			canonicalUrl: "https://nitrobase.app/blog/post-42",
			sleepFn: async (ms) => {
				sleeps.push(ms);
			},
			fetchFn: async (_input, init) => {
				attempts += 1;
				payloads.push(String(init?.body ?? ""));
				if (attempts === 1) {
					return new Response("rate limited", {
						status: 429,
						headers: { "Retry-After": "2" },
					});
				}
				return new Response(JSON.stringify({ id: 42 }), { status: 200 });
			},
		});

		expect(attempts).toBe(2);
		expect(sleeps).toEqual([2000]);
		expect(JSON.parse(payloads[0] ?? "{}")).toEqual({
			article: {
				canonical_url: "https://nitrobase.app/blog/post-42",
			},
		});
	});
});

describe("runDevtoCanonicalSync", () => {
	it("dry-run never sends PUT requests", async () => {
		const methods: string[] = [];
		const summary = await runDevtoCanonicalSync({
			apiKey: "test-key",
			options: parseCliArgs(["--dry-run"]),
			localSlugs: new Set(["post-a"]),
			logger: createSilentLogger(),
			fetchFn: async (_input, init) => {
				methods.push(init?.method ?? "GET");
				return new Response(
					JSON.stringify([
						{
							id: 10,
							title: "Post A",
							slug: "post-a",
							url: "https://dev.to/u/post-a",
							canonical_url: "https://dev.to/u/post-a",
						},
					]),
					{ status: 200 },
				);
			},
		});

		expect(methods).toEqual(["GET"]);
		expect(summary.plannedUpdates).toBe(1);
		expect(summary.appliedUpdates).toBe(0);
	});

	it("apply mode updates eligible articles respecting --limit", async () => {
		const putIds: string[] = [];
		const summary = await runDevtoCanonicalSync({
			apiKey: "test-key",
			options: parseCliArgs(["--apply", "--limit=1", "--delay-ms=0"]),
			localSlugs: new Set(["post-a", "post-b"]),
			logger: createSilentLogger(),
			sleepFn: async () => {},
			fetchFn: async (input, init) => {
				if (init?.method === "PUT") {
					putIds.push(input);
					return new Response(JSON.stringify({ ok: true }), { status: 200 });
				}
				return new Response(
					JSON.stringify([
						{
							id: 10,
							title: "Post A",
							slug: "post-a",
							url: "https://dev.to/u/post-a",
							canonical_url: null,
						},
						{
							id: 11,
							title: "Post B",
							slug: "post-b",
							url: "https://dev.to/u/post-b",
							canonical_url: null,
						},
					]),
					{ status: 200 },
				);
			},
		});

		expect(putIds).toEqual(["https://dev.to/api/articles/10"]);
		expect(summary.plannedUpdates).toBe(1);
		expect(summary.appliedUpdates).toBe(1);
		expect(summary.failedUpdates).toBe(0);
	});
});
