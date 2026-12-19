import { readdirSync } from "node:fs";
import { basename, extname, resolve } from "node:path";

const DEFAULT_API_BASE_URL = "https://dev.to/api";
const DEFAULT_SITE_BASE_URL = "https://nitrobase.app";
const DEFAULT_BLOG_DIR = resolve(process.cwd(), "contents/blog/en");
const DEFAULT_PER_PAGE = 100;
const MAX_PAGES = 20;
const DEFAULT_REQUEST_DELAY_MS = 1500;
const DEFAULT_REQUEST_TIMEOUT_MS = 15000;
const MAX_RATE_LIMIT_RETRIES = 3;

export interface DevtoArticle {
	readonly id: number;
	readonly title: string;
	readonly slug: string;
	readonly url: string;
	readonly canonical_url?: string | null;
}

export type PlannedActionKind =
	| "update"
	| "skip_already_synced"
	| "skip_external_canonical"
	| "skip_unmatched";

export interface PlannedCanonicalAction {
	readonly kind: PlannedActionKind;
	readonly article: DevtoArticle;
	readonly currentCanonical: string | null;
	readonly targetCanonical: string | null;
}

export interface CliOptions {
	readonly apply: boolean;
	readonly force: boolean;
	readonly help: boolean;
	readonly limit: number | null;
	readonly siteBaseUrl: string;
	readonly blogDir: string;
	readonly delayMs: number;
}

export interface FetchLike {
	(input: string, init?: RequestInit): Promise<Response>;
}

export interface SyncLogger {
	info(message: string): void;
	warn(message: string): void;
	error(message: string): void;
}

export interface SyncSummary {
	readonly totalDevtoArticles: number;
	readonly totalLocalPosts: number;
	readonly plannedUpdates: number;
	readonly appliedUpdates: number;
	readonly failedUpdates: number;
	readonly skippedAlreadySynced: number;
	readonly skippedExternalCanonical: number;
	readonly skippedUnmatched: number;
}

export function normalizeBaseUrl(rawUrl: string): string {
	return rawUrl.trim().replace(/\/+$/, "");
}

export function buildTargetCanonicalUrl(
	siteBaseUrl: string,
	slug: string,
): string {
	const base = normalizeBaseUrl(siteBaseUrl);
	const cleanSlug = slug.trim().replace(/^\/+|\/+$/g, "");
	return `${base}/blog/${cleanSlug}`;
}

export function isDevtoCanonical(
	canonicalUrl: string,
	articleUrl: string,
): boolean {
	const normalizedCanonical = normalizeBaseUrl(canonicalUrl);
	const normalizedArticleUrl = normalizeBaseUrl(articleUrl);
	if (normalizedCanonical === normalizedArticleUrl) {
		return true;
	}
	try {
		const parsed = new URL(normalizedCanonical);
		return parsed.hostname === "dev.to" || parsed.hostname === "www.dev.to";
	} catch {
		return false;
	}
}

export function loadLocalBlogSlugs(blogDir: string): Set<string> {
	const entries = readdirSync(blogDir, { withFileTypes: true });
	const slugs = new Set<string>();
	for (const entry of entries) {
		if (!entry.isFile() || extname(entry.name) !== ".md") {
			continue;
		}
		slugs.add(basename(entry.name, ".md"));
	}
	return slugs;
}

export function planCanonicalUpdates(params: {
	readonly articles: readonly DevtoArticle[];
	readonly localSlugs: ReadonlySet<string>;
	readonly siteBaseUrl: string;
	readonly force: boolean;
}): PlannedCanonicalAction[] {
	const { articles, localSlugs, siteBaseUrl, force } = params;
	const actions: PlannedCanonicalAction[] = [];

	for (const article of articles) {
		const currentCanonical = article.canonical_url?.trim() || null;

		if (!localSlugs.has(article.slug)) {
			actions.push({
				kind: "skip_unmatched",
				article,
				currentCanonical,
				targetCanonical: null,
			});
			continue;
		}

		const targetCanonical = buildTargetCanonicalUrl(siteBaseUrl, article.slug);

		if (
			currentCanonical &&
			normalizeBaseUrl(currentCanonical) === normalizeBaseUrl(targetCanonical)
		) {
			actions.push({
				kind: "skip_already_synced",
				article,
				currentCanonical,
				targetCanonical,
			});
			continue;
		}

		const hasExternalCanonical =
			currentCanonical !== null &&
			!isDevtoCanonical(currentCanonical, article.url);

		if (hasExternalCanonical && !force) {
			actions.push({
				kind: "skip_external_canonical",
				article,
				currentCanonical,
				targetCanonical,
			});
			continue;
		}

		actions.push({
			kind: "update",
			article,
			currentCanonical,
			targetCanonical,
		});
	}

	return actions;
}

export function parseCliArgs(argv: readonly string[]): CliOptions {
	let apply = false;
	let force = false;
	let help = false;
	let limit: number | null = null;
	let siteBaseUrl = DEFAULT_SITE_BASE_URL;
	let blogDir = DEFAULT_BLOG_DIR;
	let delayMs = DEFAULT_REQUEST_DELAY_MS;

	for (const arg of argv) {
		if (arg === "--apply") {
			apply = true;
		} else if (arg === "--dry-run") {
			apply = false;
		} else if (arg === "--force") {
			force = true;
		} else if (arg === "--help" || arg === "-h") {
			help = true;
		} else if (arg.startsWith("--limit=")) {
			const parsed = Number.parseInt(arg.slice("--limit=".length), 10);
			if (!Number.isInteger(parsed) || parsed <= 0) {
				throw new Error(`Invalid --limit value: "${arg}". Must be a positive integer.`);
			}
			limit = parsed;
		} else if (arg.startsWith("--base-url=")) {
			siteBaseUrl = normalizeBaseUrl(arg.slice("--base-url=".length));
		} else if (arg.startsWith("--blog-dir=")) {
			blogDir = resolve(arg.slice("--blog-dir=".length));
		} else if (arg.startsWith("--delay-ms=")) {
			const parsed = Number.parseInt(arg.slice("--delay-ms=".length), 10);
			if (!Number.isInteger(parsed) || parsed < 0) {
				throw new Error(`Invalid --delay-ms value: "${arg}". Must be >= 0.`);
			}
			delayMs = parsed;
		} else {
			throw new Error(`Unknown CLI argument: "${arg}". Run with --help for usage.`);
		}
	}

	return { apply, force, help, limit, siteBaseUrl, blogDir, delayMs };
}

function defaultSleep(ms: number): Promise<void> {
	return new Promise((resolvePromise) => {
		setTimeout(resolvePromise, ms);
	});
}

function parseRetryAfterMs(headerValue: string | null, attempt: number): number {
	if (headerValue) {
		const seconds = Number.parseFloat(headerValue);
		if (Number.isFinite(seconds) && seconds > 0) {
			return Math.min(Math.ceil(seconds * 1000), 60_000);
		}
	}
	return Math.min(2000 * 2 ** attempt, 30_000);
}

export async function fetchAllPublishedDevtoArticles(params: {
	readonly apiKey: string;
	readonly apiBaseUrl?: string;
	readonly fetchFn?: FetchLike;
	readonly timeoutMs?: number;
}): Promise<DevtoArticle[]> {
	const apiBaseUrl = normalizeBaseUrl(params.apiBaseUrl ?? DEFAULT_API_BASE_URL);
	const fetchFn = params.fetchFn ?? fetch;
	const timeoutMs = params.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
	const allArticles: DevtoArticle[] = [];

	for (let page = 1; page <= MAX_PAGES; page += 1) {
		const url = `${apiBaseUrl}/articles/me/published?per_page=${DEFAULT_PER_PAGE}&page=${page}`;
		const response = await fetchFn(url, {
			method: "GET",
			headers: {
				"api-key": params.apiKey,
				Accept: "application/vnd.forem.api-v1+json",
			},
			signal: AbortSignal.timeout(timeoutMs),
		});

		if (!response.ok) {
			const errorBody = await response.text().catch(() => "");
			throw new Error(
				`Dev.to GET ${url} failed with HTTP ${response.status}: ${errorBody.slice(0, 200)}`,
			);
		}

		const batch = (await response.json()) as DevtoArticle[];
		if (!Array.isArray(batch)) {
			throw new Error(`Unexpected Dev.to API response on page ${page}: expected array.`);
		}

		allArticles.push(...batch);
		if (batch.length < DEFAULT_PER_PAGE) {
			break;
		}
	}

	return allArticles;
}

export async function updateDevtoArticleCanonical(params: {
	readonly apiKey: string;
	readonly articleId: number;
	readonly canonicalUrl: string;
	readonly apiBaseUrl?: string;
	readonly fetchFn?: FetchLike;
	readonly sleepFn?: (ms: number) => Promise<void>;
	readonly timeoutMs?: number;
}): Promise<void> {
	const apiBaseUrl = normalizeBaseUrl(params.apiBaseUrl ?? DEFAULT_API_BASE_URL);
	const fetchFn = params.fetchFn ?? fetch;
	const sleepFn = params.sleepFn ?? defaultSleep;
	const timeoutMs = params.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
	const url = `${apiBaseUrl}/articles/${params.articleId}`;

	for (let attempt = 0; attempt <= MAX_RATE_LIMIT_RETRIES; attempt += 1) {
		const response = await fetchFn(url, {
			method: "PUT",
			headers: {
				"api-key": params.apiKey,
				"Content-Type": "application/json",
				Accept: "application/vnd.forem.api-v1+json",
			},
			body: JSON.stringify({
				article: {
					canonical_url: params.canonicalUrl,
				},
			}),
			signal: AbortSignal.timeout(timeoutMs),
		});

		if (response.ok) {
			return;
		}

		if (response.status === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
			const retryMs = parseRetryAfterMs(response.headers.get("Retry-After"), attempt);
			await sleepFn(retryMs);
			continue;
		}

		const errorBody = await response.text().catch(() => "");
		throw new Error(
			`Dev.to PUT ${url} failed with HTTP ${response.status}: ${errorBody.slice(0, 200)}`,
		);
	}
}

export async function runDevtoCanonicalSync(params: {
	readonly apiKey: string;
	readonly options: CliOptions;
	readonly localSlugs?: ReadonlySet<string>;
	readonly fetchFn?: FetchLike;
	readonly sleepFn?: (ms: number) => Promise<void>;
	readonly logger?: SyncLogger;
}): Promise<SyncSummary> {
	const logger: SyncLogger = params.logger ?? console;
	const sleepFn = params.sleepFn ?? defaultSleep;
	const localSlugs =
		params.localSlugs ?? loadLocalBlogSlugs(params.options.blogDir);

	logger.info(
		`Loaded ${localSlugs.size} local English blog slugs from ${params.options.blogDir}`,
	);

	const articles = await fetchAllPublishedDevtoArticles({
		apiKey: params.apiKey,
		fetchFn: params.fetchFn,
	});
	logger.info(`Fetched ${articles.length} published articles from Dev.to`);

	const actions = planCanonicalUpdates({
		articles,
		localSlugs,
		siteBaseUrl: params.options.siteBaseUrl,
		force: params.options.force,
	});

	const updateActions = actions.filter((action) => action.kind === "update");
	const alreadySynced = actions.filter(
		(action) => action.kind === "skip_already_synced",
	);
	const externalCanonical = actions.filter(
		(action) => action.kind === "skip_external_canonical",
	);
	const unmatched = actions.filter((action) => action.kind === "skip_unmatched");

	const cappedUpdates =
		params.options.limit !== null
			? updateActions.slice(0, params.options.limit)
			: updateActions;

	for (const action of externalCanonical) {
		logger.warn(
			`[SKIP external canonical] #${action.article.id} "${action.article.slug}" -> current=${action.currentCanonical} (use --force to overwrite)`,
		);
	}

	for (const action of unmatched) {
		logger.warn(
			`[SKIP unmatched] #${action.article.id} "${action.article.slug}" (not found in local contents/blog/en/)`,
		);
	}

	let appliedUpdates = 0;
	let failedUpdates = 0;

	if (!params.options.apply) {
		logger.info(
			`\n[DRY RUN] Would update ${cappedUpdates.length} article(s) (of ${updateActions.length} eligible):`,
		);
		for (const action of cappedUpdates) {
			logger.info(
				`  - #${action.article.id} "${action.article.slug}"\n    from: ${action.currentCanonical ?? "(none)"}\n    to:   ${action.targetCanonical}`,
			);
		}
		logger.info(
			`\nSummary (dry-run): ${cappedUpdates.length} to update, ${alreadySynced.length} already synced, ${externalCanonical.length} external canonical skipped, ${unmatched.length} unmatched.`,
		);
		logger.info("Re-run with --apply to execute updates on Dev.to.");
	} else {
		logger.info(
			`\n[APPLY] Updating canonical_url for ${cappedUpdates.length} article(s)...`,
		);
		for (let i = 0; i < cappedUpdates.length; i += 1) {
			const action = cappedUpdates[i];
			const targetCanonical = action.targetCanonical;
			if (!targetCanonical) {
				continue;
			}
			try {
				await updateDevtoArticleCanonical({
					apiKey: params.apiKey,
					articleId: action.article.id,
					canonicalUrl: targetCanonical,
					fetchFn: params.fetchFn,
					sleepFn,
				});
				appliedUpdates += 1;
				logger.info(
					`  [${i + 1}/${cappedUpdates.length}] OK #${action.article.id} -> ${targetCanonical}`,
				);
			} catch (error) {
				failedUpdates += 1;
				const message = error instanceof Error ? error.message : String(error);
				logger.error(
					`  [${i + 1}/${cappedUpdates.length}] FAILED #${action.article.id} "${action.article.slug}": ${message}`,
				);
			}

			if (i < cappedUpdates.length - 1 && params.options.delayMs > 0) {
				await sleepFn(params.options.delayMs);
			}
		}

		logger.info(
			`\nSummary (apply): ${appliedUpdates} updated, ${failedUpdates} failed, ${alreadySynced.length} already synced, ${externalCanonical.length} external canonical skipped, ${unmatched.length} unmatched.`,
		);
	}

	return {
		totalDevtoArticles: articles.length,
		totalLocalPosts: localSlugs.size,
		plannedUpdates: cappedUpdates.length,
		appliedUpdates,
		failedUpdates,
		skippedAlreadySynced: alreadySynced.length,
		skippedExternalCanonical: externalCanonical.length,
		skippedUnmatched: unmatched.length,
	};
}

function printHelp(): void {
	console.log(`Usage: bun run seo:devto-canonical [-- [options]]

Syncs Dev.to published articles' canonical_url to https://nitrobase.app/blog/<slug>.
Requires DEVTO_API_KEY in environment or .env file.

Options:
  --dry-run             Preview changes without calling Dev.to PUT API (default)
  --apply               Execute canonical_url updates on Dev.to
  --limit=<N>           Cap the number of articles updated in this run (e.g. --limit=1)
  --force               Also overwrite non-dev.to external canonical URLs
  --base-url=<URL>      Target site base URL (default: ${DEFAULT_SITE_BASE_URL})
  --blog-dir=<PATH>     Local English blog directory (default: contents/blog/en)
  --delay-ms=<MS>       Delay between PUT requests in ms (default: ${DEFAULT_REQUEST_DELAY_MS})
  -h, --help            Show this help message
`);
}

if (import.meta.main) {
	try {
		const options = parseCliArgs(process.argv.slice(2));
		if (options.help) {
			printHelp();
			process.exit(0);
		}

		const apiKey = process.env.DEVTO_API_KEY?.trim();
		if (!apiKey) {
			console.error(
				"Error: DEVTO_API_KEY is not set. Add DEVTO_API_KEY=<your-key> to .env or pass it in your shell environment.",
			);
			process.exit(1);
		}

		const summary = await runDevtoCanonicalSync({ apiKey, options });
		if (summary.failedUpdates > 0) {
			process.exit(1);
		}
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		console.error(`Error: ${message}`);
		process.exit(1);
	}
}
