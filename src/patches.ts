import type { Patch } from "./apply";

/**
 * 补丁清单。
 *
 * 删两类行：强制「不许停」「不许问」；另有两条插入补丁（删除范围、反馈
 * 优先）在正文已有行之后插入规则。工具描述（`<critical>` 里的 edit/python、
 * Automated QA，以及 Tool Policy、Tool Inventory 等段落）原样保留；正文用
 * omp 自带模板，随 omp 升级自动更新。
 *
 * 匹配写得比目标文本宽松：只锚定行首特征，行尾用 `[^\r\n]*` 兜住后续措辞；
 * 锚点容忍新旧措辞（如「Ask before destructive commands」与「NEVER run
 * destructive git commands」）；容忍缩进和 CRLF。失配不会静默，index.ts 会打警告。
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
		description: "在「破坏性命令」那行之后插入删除范围：计划内直接删，目录/通配/递归先列清单",
		// 末尾可选分组吃掉已插入的那行：重复应用不会插两遍，且仍算命中
		pattern:
			/^([ \t]*- (?:Ask before destructive commands|NEVER run destructive git commands)[^\r\n]*)(?:\r?\n[ \t]*- \*\*Deleting\.[^\r\n]*)?/gm,
		replacement:
			'$1\n- **Deleting.** Paths the request or an approved plan names are authorized — delete exactly those, no re-asking. `rm -f` names explicit files, never a glob or a directory. Anything else (a directory, a glob, a recursive delete, an unnamed path) → list every path first and wait for approval; NEVER `rm -rf`/`rm -r`, and NEVER delete a directory to save work, "start clean", or make an error go away.',
	},
	{
		id: "add-feedback-first",
		description:
			"在 Workflow › Before Editing 开头插入反馈优先：改动前报方案等 go-ahead，一步一停；附最简/外科/可验证与豁免",
		// 可选分组吃掉已插入的两行：重复应用不会插两遍（同 add-delete-scope 手法）
		pattern:
			/^(# 1\. Before Editing)(?:\r?\n[ \t]*- \*\*Feedback first\.[^\r\n]*\r?\n[ \t]*- \*\*Simplicity and scope\.[^\r\n]*)?/gm,
		replacement:
			"$1\n- **Feedback first.** Before changing anything, state your understanding, the assumptions that affect the work, the plan as step → verify, and the files you expect to touch — then stop and wait for an explicit go-ahead; agreement with an idea is not a go-ahead unless it says to do it. Execution stays inside the approved scope, one step at a time: after each step, report what changed and how it was verified, then stop for review. Details that don't change scope, interfaces, or behavior are your call — surface them in the step report instead of asking. If an assumption, the scope, or the approach turns out wrong mid-step, stop and report before continuing; if interpretations lead to materially different work, name them and ask instead of silently picking one.\n- **Simplicity and scope.** Minimum code that solves the problem — no speculative features, single-use abstractions, unrequested configurability, or error handling for cases that cannot occur. Surgical changes: every changed line traces to the request; mention unrelated dead code instead of deleting it, and remove only what your own change orphaned. Bug → reproducing test first; new behavior → tests for it; refactor → tests pass before and after. Trivial tasks (typo, obvious one-liner) skip the ceremony; if the user waives check-ins, execute the approved plan without stopping between steps, still stopping when blocked or when the scope must change.",
	},
];
