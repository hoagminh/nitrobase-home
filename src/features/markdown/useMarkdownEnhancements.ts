import { useEffect } from "react";

/**
 * Heading metadata used to assign anchor IDs for Table of Contents navigation.
 */
export type MarkdownHeading = {
	readonly id: string;
	readonly text: string;
	readonly level: 2 | 3;
};

/**
 * Options for enhancing server-rendered Markdown HTML inside a container ref.
 */
export type MarkdownEnhancementOptions = {
	readonly rootRef: React.RefObject<HTMLDivElement | null>;
	readonly html: string;
	readonly isDark: boolean;
	readonly tableScrollClass: string;
	readonly mermaidContainerClass?: string;
	readonly headings?: readonly MarkdownHeading[];
	readonly codeBlocks?: {
		readonly asciiDiagramClass: string;
		readonly diagramLabel: string;
		readonly copyLabel: string;
		readonly copiedLabel: string;
		readonly copyAriaLabel: string;
	};
};

const SVG_NS = "http://www.w3.org/2000/svg";
const ASCII_DIAGRAM_REGEX = /(\+[-=]{4,}\+|[┌├└][─┬┴]{4,}[┐┤┘])/;
const COPY_RESET_MS = 2_000;

function applyHeadingIds(
	root: HTMLElement,
	headings: readonly MarkdownHeading[],
): void {
	const elements = root.querySelectorAll("h2, h3");
	let idx = 0;
	for (const el of elements) {
		const matched = headings[idx];
		if (matched && !el.id) {
			el.id = matched.id;
		}
		idx += 1;
	}
}

function wrapResponsiveTables(root: HTMLElement, className: string): void {
	const tables = root.querySelectorAll("table");
	for (const table of tables) {
		if (table.parentElement?.classList.contains(className)) continue;
		const wrapper = document.createElement("div");
		wrapper.className = className;
		table.parentNode?.insertBefore(wrapper, table);
		wrapper.appendChild(table);
	}
}

function createSvgIcon(
	className: string,
	hidden: boolean,
	paths: ReadonlyArray<{
		tag: "rect" | "path";
		attrs: Record<string, string>;
	}>,
): SVGSVGElement {
	const svg = document.createElementNS(SVG_NS, "svg");
	svg.setAttribute("class", className);
	svg.setAttribute("width", "13");
	svg.setAttribute("height", "13");
	svg.setAttribute("viewBox", "0 0 24 24");
	svg.setAttribute("fill", "none");
	svg.setAttribute("stroke", "currentColor");
	svg.setAttribute("stroke-width", "2");
	svg.setAttribute("stroke-linecap", "round");
	svg.setAttribute("stroke-linejoin", "round");
	if (hidden) {
		svg.style.display = "none";
	}
	for (const item of paths) {
		const node = document.createElementNS(SVG_NS, item.tag);
		for (const [k, v] of Object.entries(item.attrs)) {
			node.setAttribute(k, v);
		}
		svg.appendChild(node);
	}
	return svg;
}

function createCopyButton(
	pre: HTMLPreElement,
	code: HTMLElement | null,
	labels: NonNullable<MarkdownEnhancementOptions["codeBlocks"]>,
	timers: Set<ReturnType<typeof setTimeout>>,
): { button: HTMLButtonElement; cleanup: () => void } {
	const btn = document.createElement("button");
	btn.className = "codeCopyButton";
	btn.type = "button";
	btn.setAttribute("aria-label", labels.copyAriaLabel);

	const copySvg = createSvgIcon("copySvg", false, [
		{
			tag: "rect",
			attrs: { width: "14", height: "14", x: "8", y: "8", rx: "2", ry: "2" },
		},
		{
			tag: "path",
			attrs: {
				d: "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2",
			},
		},
	]);
	const checkSvg = createSvgIcon("checkSvg", true, [
		{ tag: "path", attrs: { d: "M20 6 9 17l-5-5" } },
	]);
	const copyText = document.createElement("span");
	copyText.className = "copyText";
	copyText.textContent = labels.copyLabel;

	btn.append(copySvg, checkSvg, copyText);

	let activeTimer: ReturnType<typeof setTimeout> | null = null;

	const handleClick = async () => {
		const text = code?.innerText || pre.innerText;
		try {
			await navigator.clipboard.writeText(text);
		} catch {
			return;
		}

		copySvg.style.display = "none";
		checkSvg.style.display = "inline";
		copyText.textContent = labels.copiedLabel;

		if (activeTimer !== null) {
			clearTimeout(activeTimer);
			timers.delete(activeTimer);
		}

		activeTimer = setTimeout(() => {
			copySvg.style.display = "inline";
			checkSvg.style.display = "none";
			copyText.textContent = labels.copyLabel;
			if (activeTimer !== null) {
				timers.delete(activeTimer);
				activeTimer = null;
			}
		}, COPY_RESET_MS);
		timers.add(activeTimer);
	};

	btn.addEventListener("click", handleClick);
	return {
		button: btn,
		cleanup: () => {
			btn.removeEventListener("click", handleClick);
		},
	};
}

function enhanceCodeBlocks(
	root: HTMLElement,
	options: NonNullable<MarkdownEnhancementOptions["codeBlocks"]>,
): () => void {
	const timers = new Set<ReturnType<typeof setTimeout>>();
	const cleanups: Array<() => void> = [];
	const preNodes = root.querySelectorAll("pre");

	for (const pre of preNodes) {
		const isMermaid =
			pre.querySelector("code.language-mermaid") ||
			pre.classList.contains("language-mermaid");
		if (isMermaid || pre.querySelector(".codeCopyButton")) continue;

		pre.style.position = "relative";
		const code = pre.querySelector("code");
		const className = code?.className || pre.className || "";
		const langMatch = className.match(/language-([a-zA-Z0-9_-]+)/);
		let lang = langMatch ? langMatch[1].toUpperCase() : "";

		if (ASCII_DIAGRAM_REGEX.test(code?.textContent || "")) {
			pre.classList.add(options.asciiDiagramClass);
			lang = options.diagramLabel;
		}

		if (lang && !pre.querySelector(".codeLangBadge")) {
			const langBadge = document.createElement("span");
			langBadge.className = "codeLangBadge";
			langBadge.textContent = lang;
			pre.appendChild(langBadge);
			pre.style.paddingTop = "34px";
		}

		const { button, cleanup } = createCopyButton(pre, code, options, timers);
		pre.appendChild(button);
		cleanups.push(cleanup);
	}

	return () => {
		for (const fn of cleanups) fn();
		for (const t of timers) clearTimeout(t);
		timers.clear();
	};
}

function getMermaidThemeVariables(isDark: boolean): Record<string, string> {
	if (isDark) {
		return {
			fontFamily: "Inter, sans-serif",
			primaryColor: "#1e293b",
			primaryTextColor: "#f1f5f9",
			primaryBorderColor: "#334155",
			lineColor: "#94a3b8",
			secondaryColor: "#0f172a",
			tertiaryColor: "#1e293b",
		};
	}
	return {
		fontFamily: "Inter, sans-serif",
		primaryColor: "#f8fafc",
		primaryTextColor: "#0f172a",
		primaryBorderColor: "#cbd5e1",
		lineColor: "#64748b",
		secondaryColor: "#f1f5f9",
		tertiaryColor: "#ffffff",
	};
}

async function renderSingleMermaidTarget(
	mermaid: typeof import("mermaid")["default"],
	target: HTMLElement,
	idx: number,
	isDark: boolean,
	containerClass: string | undefined,
	signal: AbortSignal,
): Promise<void> {
	const existingCode = target.dataset.mermaidCode;
	const source = (
		existingCode ??
		target.querySelector("code")?.textContent ??
		target.textContent ??
		""
	).trim();
	if (!source || signal.aborted) return;

	const id = `mermaid-${isDark ? "dark" : "light"}-${idx}-${crypto.randomUUID().slice(0, 8)}`;
	try {
		const { svg } = await mermaid.render(id, source);
		if (signal.aborted) return;

		let container: HTMLElement = target;
		if (!existingCode) {
			const wrapper = document.createElement("div");
			if (containerClass) {
				wrapper.className = containerClass;
			}
			wrapper.dataset.mermaidCode = source;
			target.parentNode?.replaceChild(wrapper, target);
			container = wrapper;
		}
		container.innerHTML = svg;
	} catch {
		target.dataset.mermaidError = "true";
	}
}

async function renderMermaidDiagrams(
	root: HTMLElement,
	isDark: boolean,
	containerClass: string | undefined,
	signal: AbortSignal,
): Promise<void> {
	const targets = root.querySelectorAll<HTMLElement>(
		"pre:has(code.language-mermaid), pre.language-mermaid, div[data-mermaid-code]",
	);
	if (targets.length === 0) return;

	let mermaidModule: typeof import("mermaid");
	try {
		mermaidModule = await import("mermaid");
	} catch {
		return;
	}
	if (signal.aborted) return;

	const mermaid = mermaidModule.default;
	mermaid.initialize({
		startOnLoad: false,
		theme: isDark ? "dark" : "default",
		themeVariables: getMermaidThemeVariables(isDark),
		securityLevel: "strict",
	});

	let idx = 0;
	for (const target of targets) {
		if (signal.aborted) return;
		await renderSingleMermaidTarget(
			mermaid,
			target,
			idx,
			isDark,
			containerClass,
			signal,
		);
		idx += 1;
	}
}

/**
 * Enhances rendered Markdown HTML with heading anchors, responsive tables,
 * theme-aware Mermaid diagrams (`securityLevel: "strict"`), and accessible code copy buttons,
 * with full cancellation and timer/listener cleanup on unmount.
 */
export function useMarkdownEnhancements({
	rootRef,
	html,
	isDark,
	tableScrollClass,
	mermaidContainerClass,
	headings,
	codeBlocks,
}: MarkdownEnhancementOptions): void {
	const asciiDiagramClass = codeBlocks?.asciiDiagramClass;
	const diagramLabel = codeBlocks?.diagramLabel;
	const copyLabel = codeBlocks?.copyLabel;
	const copiedLabel = codeBlocks?.copiedLabel;
	const copyAriaLabel = codeBlocks?.copyAriaLabel;

	useEffect(() => {
		const root = rootRef.current;
		if (!root || !html) return;

		if (headings && headings.length > 0) {
			applyHeadingIds(root, headings);
		}
		wrapResponsiveTables(root, tableScrollClass);

		const cleanupCodeBlocks =
			asciiDiagramClass &&
			diagramLabel &&
			copyLabel &&
			copiedLabel &&
			copyAriaLabel
				? enhanceCodeBlocks(root, {
						asciiDiagramClass,
						diagramLabel,
						copyLabel,
						copiedLabel,
						copyAriaLabel,
					})
				: undefined;

		const controller = new AbortController();
		void renderMermaidDiagrams(
			root,
			isDark,
			mermaidContainerClass,
			controller.signal,
		);

		return () => {
			controller.abort();
			cleanupCodeBlocks?.();
		};
	}, [
		rootRef,
		html,
		isDark,
		tableScrollClass,
		mermaidContainerClass,
		headings,
		asciiDiagramClass,
		diagramLabel,
		copyLabel,
		copiedLabel,
		copyAriaLabel,
	]);
}
