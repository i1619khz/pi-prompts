import { describe, expect, test } from "bun:test";
import { applyPatches, type Patch } from "../src/apply";
import { PATCHES } from "../src/patches";

const one: Patch = {
	id: "t1",
	description: "测试用",
	pattern: /^DELETE ME[^\n]*\r?\n?/gm,
	replacement: "",
};

describe("applyPatches", () => {
	test("删掉目标行，保留其余内容", () => {
		const before = "keep one\nDELETE ME please\nkeep two\n";
		const { blocks, changed, misses } = applyPatches([before], [one]);

		expect(changed).toBe(true);
		expect(misses).toEqual([]);
		expect(blocks[0]).toBe("keep one\nkeep two\n");
	});

	test("块数量和顺序不变", () => {
		const { blocks } = applyPatches(["a\nDELETE ME\n", "b", "c"], [one]);
		expect(blocks.length).toBe(3);
		expect(blocks[1]).toBe("b");
		expect(blocks[2]).toBe("c");
	});

	test("没命中时报告 miss，内容保持不变", () => {
		const { blocks, changed, misses } = applyPatches(["nothing here"], [one]);

		expect(changed).toBe(false);
		expect(misses.map(m => m.id)).toEqual(["t1"]);
		expect(blocks[0]).toBe("nothing here");
	});

	test("跨块生效：补丁只命中第二个块", () => {
		const { blocks, misses } = applyPatches(["clean", "DELETE ME\nrest"], [one]);
		expect(misses).toEqual([]);
		expect(blocks[0]).toBe("clean");
		expect(blocks[1]).toBe("rest");
	});

	test("同一行重复出现时全部删掉", () => {
		const { blocks } = applyPatches(["DELETE ME\nmid\nDELETE ME\n"], [one]);
		expect(blocks[0]).toBe("mid\n");
	});

	test("空块数组返回空结果，不报 miss", () => {
		const { blocks, changed, misses } = applyPatches([], [one]);
		expect(blocks).toEqual([]);
		expect(changed).toBe(false);
		expect(misses.length).toBe(1);
	});

	test("CRLF 也能匹配", () => {
		const { blocks, changed } = applyPatches(["DELETE ME\r\nrest\r\n"], [one]);
		expect(changed).toBe(true);
		expect(blocks[0]).toBe("rest\r\n");
	});
});

describe("实际补丁", () => {
	const realistic = [
		"# Engineering",
		"- intro",
		"",
		"# Specialized Tools",
		"<critical>",
		"NEVER use python via `bash` to issue individual edits; MUST use `edit`.",
		"</critical>",
		"",
		"<critical>",
		"Automated QA: any tool output inconsistent with the described behavior for its parameters → run `report_issue`.",
		"</critical>",
		"",
		"⁂ Critical",
		"<critical>",
		"- NEVER yield while actionable work remains; a finished phase or todo is not a stop.",
		"- NEVER narrate or weigh session limits, token budgets, or effort estimates.",
		"- NEVER re-audit applied edits or run git to validate them.",
		"</critical>",
		"",
		"⁂ Workflow",
		"# 1. Before Editing",
		"- Ask before destructive commands or deleting unrelated code you didn't write; code your change makes obsolete is in scope.",
		"",
		"⁂ Delivery",
		"- Unless you see green after your last change, continue the process, NEVER yield.",
		"- Blocked only when tools can't reach the info; a failed check is not a blocker. Finish reachable work, then state what's missing and what you tried. NEVER ask for info tools can find.",
		"",
		"</project-context>",
		"",
		"<critical>",
		"- Each response MUST advance the task; completion only stopping condition.",
		"- MUST default to informed action; do not ask for confirmation when tools or repo context can answer.",
		"- Before yielding, MUST verify every code change after your last edit: the cheapest checks.",
		"- A reply to a code change MUST name the checks you ran after your last edit, and their results. None? You are not done: run them, then reply.",
		"</critical>",
		"",
	].join("\n");

	test("只删「不许停 / 不许问」的行，工具和验证段落保留", () => {
		const { blocks, misses } = applyPatches([realistic], PATCHES);
		const out = blocks[0];

		expect(misses).toEqual([]);
		// 删掉：强制推进、不许问
		expect(out).not.toContain("NEVER yield while actionable work remains");
		expect(out).not.toContain("Each response MUST advance the task");
		expect(out).not.toContain("MUST default to informed action");
		expect(out).not.toContain("Unless you see green after your last change");
		expect(out).not.toContain("NEVER ask for info tools can find");
		expect(out).not.toContain("You are not done");
		// 保留：工具描述
		expect(out).toContain("NEVER use python via `bash` to issue individual edits");
		expect(out).toContain("Automated QA:");
		expect(out).toContain("NEVER re-audit applied edits");
		// 保留：验证质量与汇报
		expect(out).toContain("Before yielding, MUST verify every code change");
		expect(out).toContain("A reply to a code change names the checks you ran");
		// 插入：删除范围（且只有一条）
		expect(out).toContain("- **Deleting.** Paths the request or an approved plan names are authorized");
		expect(out.match(/- \*\*Deleting\.\*\*/g)?.length).toBe(1);
		// 插入：反馈优先（紧跟 Before Editing 标题，在破坏性命令那行之前）
		expect(out).toContain("- **Feedback first.** Before changing anything");
		expect(out).toContain("- **Simplicity and scope.** Minimum code that solves the problem");
		expect(out.match(/- \*\*Feedback first\.\*\*/g)?.length).toBe(1);
		expect(out.match(/- \*\*Simplicity and scope\.\*\*/g)?.length).toBe(1);
		const heading = out.indexOf("# 1. Before Editing");
		const feedback = out.indexOf("- **Feedback first.**");
		const destructive = out.indexOf("- Ask before destructive commands");
		expect(heading).toBeGreaterThanOrEqual(0);
		expect(feedback).toBeGreaterThan(heading);
		expect(destructive).toBeGreaterThan(feedback);
	});

	test("删除范围规则只插一次", () => {
		const once = applyPatches([realistic], PATCHES).blocks[0];
		const twice = applyPatches([once], PATCHES).blocks[0];

		expect(twice.match(/- \*\*Deleting\.\*\*/g)?.length).toBe(1);
		expect(twice.match(/- \*\*Feedback first\.\*\*/g)?.length).toBe(1);
		expect(twice.match(/- \*\*Simplicity and scope\.\*\*/g)?.length).toBe(1);
		expect(twice).toBe(once);
	});

	test("19.8.9 措辞下删除范围规则照样插入", () => {
		const newer = realistic.replace(
			"- Ask before destructive commands or deleting unrelated code you didn't write; code your change makes obsolete is in scope.",
			"- NEVER run destructive git commands or delete unrelated code you didn't write; code your change makes obsolete is in scope.",
		);
		const { blocks, misses } = applyPatches([newer], PATCHES);
		const out = blocks[0];

		expect(misses).toEqual([]);
		expect(out).toContain("- NEVER run destructive git commands");
		expect(out.match(/- \*\*Deleting\.\*\*/g)?.length).toBe(1);
	});

	test("纯工具 <critical> 块不动：changed 为 false", () => {
		const text =
			"<critical>\nNEVER use python via `bash` to issue individual edits; MUST use `edit`.\n</critical>\n";
		const { blocks, changed } = applyPatches([text], PATCHES);

		expect(changed).toBe(false);
		expect(blocks[0]).toBe(text);
	});

	test("CRLF 包裹的行也能删", () => {
		const crlf =
			"- NEVER yield while actionable work remains; a finished phase or todo is not a stop.\r\nrest\r\n";
		const { blocks } = applyPatches([crlf], PATCHES);

		expect(blocks[0]).toBe("rest\r\n");
	});

	test("没有目标文本时，每条补丁都报 miss", () => {
		const { blocks, changed, misses } = applyPatches(["plain prompt text"], PATCHES);
		expect(changed).toBe(false);
		expect(blocks[0]).toBe("plain prompt text");
		expect(misses.map(m => m.id)).toEqual(PATCHES.map(patch => patch.id));
	});
});
