import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { applyPatches } from "./apply";
import { bashCommandOf, inspectDeleteCommand } from "./guard";
import { PATCHES } from "./patches";

const LABEL = "pi-prompts";

/** 主提示词的静态块带这个标题；子代理用 subagent-system-prompt.md，没有这些条款。 */
const MAIN_PROMPT_MARKER = "⁂ Runtime";

/**
 * omp 扩展入口。
 *
 * 两件事：
 * 1. `before_agent_start`：删掉 omp 生成的「不许停、不许问」条款，其余正文
 *    留给 omp 自带模板，随版本升级自动更新。必须是扩展，因为拿到的是渲染
 *    完成的块数组；整份替换模板会丢掉新增的工具/委派/工作流段落。
 * 2. `tool_call`：拦住没写出具体文件的删除命令（通配、变量、递归、find/xargs
 *    批量删），`rm -f <具体文件>` 放行。提示词管语义，这里管机械可判定的部分。
 */
export default function piPrompts(pi: ExtensionAPI): void {
	pi.setLabel(LABEL);

	// 同一批补丁可能连续多次失配，只报第一次，避免刷屏
	const reported = new Set<string>();

	pi.on("before_agent_start", event => {
		const blocks = event.systemPrompt;

		// 空数组意味着替换等于清空整份提示词，必须直接放行
		if (blocks.length === 0) return;

		const result = applyPatches(blocks, PATCHES);

		// 子代理用的是另一份模板，本来就没有这些条款；别把它们记成 omp 改词
		const isMainPrompt = blocks.some(block => block.includes(MAIN_PROMPT_MARKER));
		if (isMainPrompt) {
			for (const miss of result.misses) {
				if (reported.has(miss.id)) continue;
				reported.add(miss.id);
				pi.logger.warn(
					`[${LABEL}] 补丁 ${miss.id} 未匹配：${miss.description}。` +
						`omp 可能已升级并改了措辞，检查 src/patches.ts。`,
				);
			}
		}

		if (!result.changed) return;
		return { systemPrompt: result.blocks };
	});

	// 提示词管语义，这里拦可机械判定的删除：rm 必须写出具体文件
	pi.on("tool_call", event => {
		if (event.toolName !== "bash") return;
		const command = bashCommandOf(event.input);
		if (command === undefined) return;
		const reason = inspectDeleteCommand(command);
		if (reason) return { block: true, reason };
	});
}
