import type { Patch } from "./apply";

/**
 * 补丁清单。
 *
 * 只删两类东西：强制「不许停」的行，和强制「不许问」的行。工具描述
 * （`<critical>` 里的 edit/python、Automated QA，以及 Tool Policy、Tool
 * Inventory 等段落）原样保留；正文用 omp 自带模板，随 omp 升级自动更新。
 *
 * 匹配写得比目标文本宽松：只锚定行首特征，行尾用 `[^\r\n]*` 兜住后续措辞；
 * 容忍缩进和 CRLF。失配不会静默，index.ts 会打警告。
 */
export const PATCHES: Patch[] = [
	{
		id: "stop-never-yield",
		description: "删掉「有活就不能停」：NEVER yield while actionable work remains…",
		pattern: /^[ \t]*-[ \t]*NEVER yield while actionable work remains[^\r\n]*\r?\n?/gm,
		replacement: "",
	},
	{
		id: "stop-must-advance",
		description: "删掉「每条回复必须推进任务、完成才是唯一停止条件」",
		pattern: /^[ \t]*-[ \t]*Each response MUST advance the task[^\r\n]*\r?\n?/gm,
		replacement: "",
	},
	{
		id: "stop-informed-action",
		description: "删掉「默认直接行动、不要问确认」",
		pattern: /^[ \t]*-[ \t]*MUST default to informed action[^\r\n]*\r?\n?/gm,
		replacement: "",
	},
	{
		id: "stop-continue-process",
		description: "删掉「测试没全绿就继续跑、不许停」",
		pattern: /^[ \t]*-[ \t]*Unless you see green after your last change[^\r\n]*\r?\n?/gm,
		replacement: "",
	},
	{
		id: "stop-never-ask",
		description: "删掉「只有工具够不到才算阻塞、不许向用户要信息」",
		pattern: /^[ \t]*-[ \t]*Blocked only when tools can't reach the info[^\r\n]*\r?\n?/gm,
		replacement: "",
	},
	{
		id: "soften-checks-report",
		description: "保留「回复里写明跑过哪些检查」，去掉「否则不算完成」",
		pattern:
			/^[ \t]*-[ \t]*A reply to a code change MUST name the checks you ran after your last edit, and their results\. None\? You are not done: run them, then reply\.[ \t]*/gm,
		replacement: "- A reply to a code change names the checks you ran after your last edit, and their results.",
	},
	{
		id: "add-delete-scope",
		description: "在「破坏性命令先问」之后插入删除范围：计划内直接删，目录/通配/递归先列清单",
		// 末尾可选分组吃掉已插入的那行：重复应用不会插两遍，且仍算命中
		pattern:
			/^([ \t]*- Ask before destructive commands[^\r\n]*)(?:\r?\n[ \t]*- \*\*Deleting\.[^\r\n]*)?/gm,
		replacement:
			'$1\n- **Deleting.** Paths the request or an approved plan names are authorized — delete exactly those, no re-asking. `rm -f` names explicit files, never a glob or a directory. Anything else (a directory, a glob, a recursive delete, an unnamed path) → list every path first and wait for approval; NEVER `rm -rf`/`rm -r`, and NEVER delete a directory to save work, "start clean", or make an error go away.',
	},
];
