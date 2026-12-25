import { describe, expect, it } from "bun:test";
import { estimateReadingTimeMinutes } from "./blog";

describe("estimateReadingTimeMinutes", () => {
	it("returns at least 1 minute for empty or short content", () => {
		expect(estimateReadingTimeMinutes("")).toBe(1);
		expect(estimateReadingTimeMinutes("Hello world")).toBe(1);
		expect(estimateReadingTimeMinutes("你好世界")).toBe(1);
	});

	it("estimates Latin text at ~200 words per minute", () => {
		const words = Array.from({ length: 450 }, () => "nitrobase").join(" ");
		expect(estimateReadingTimeMinutes(words)).toBe(3);
	});

	it("estimates Chinese (CJK) text at ~450 characters per minute", () => {
		const cjk = "自托管服务器部署指南".repeat(100); // 1000 CJK chars -> ceil(1000/450) = 3
		expect(estimateReadingTimeMinutes(cjk)).toBe(3);
	});

	it("combines CJK characters and Latin words for mixed technical posts", () => {
		const cjk = "部署指南".repeat(112); // 448 CJK chars (~1 min)
		const latin = Array.from({ length: 220 }, () => "Supabase").join(" "); // 220 words (~1.1 min)
		expect(estimateReadingTimeMinutes(`${cjk} ${latin}`)).toBe(3);
	});

	it("strips fenced code blocks before counting", () => {
		const code = `\`\`\`bash\n${"echo hello\n".repeat(300)}\`\`\`\n简短说明`;
		expect(estimateReadingTimeMinutes(code)).toBe(1);
	});
});
