/**
 * bash 删除守卫。
 *
 * 只做一件事：拦住「rm 没写出具体文件」的调用——通配符、变量、递归删目录、
 * 用 find/xargs 批量删。`rm -f a.ts`、`rm -f ./a.ts b.js` 放行。
 *
 * 提示词层（patches.ts）管语义，这里管可机械判定的那部分；两者不重复。
 */

const BLOCK_REASON =
	"Blocked by pi-prompts: rm must name explicit files — no globs, variables, or recursive/directory deletes. List the exact paths (or ask the user), then retry.";

/** shell 语法里出现在命令前面的关键字，跳过它们再认命令。 */
const SHELL_KEYWORDS: Record<string, true> = {
	then: true,
	do: true,
	else: true,
	elif: true,
	if: true,
	while: true,
	until: true,
	"!": true,
	time: true,
	command: true,
	exec: true,
	nohup: true,
	env: true
};

/** eval 代码里直接递归删除的 API。 */
const EVAL_RECURSIVE_APIS = [
	/\bshutil\.rmtree\s*\(/,
	/\brimraf(?:Sync)?\s*\(/,
	/\bfs\.rm(?:Sync)?\s*\([^)]*\brecursive\s*:\s*true/,
	/\bfs\.rmdir(?:Sync)?\s*\([^)]*\brecursive\s*:\s*true/
];

/** eval 代码里以 shell 文本出现的 rm 递归/通配删除。 */
const EVAL_RM_TEXT =
	/\brm\s+-(?:[A-Za-z]*[rR][A-Za-z]*|[A-Za-z]*f[A-Za-z]*\s+\*)|\brm["']\s*,\s*["']-[A-Za-z]*[rR]/;

interface Word {
	text: string;
	/** 没有未加引号的通配、变量、花括号、反引号。 */
	concrete: boolean;
}

/** 按未加引号的控制符切成独立命令。 */
function splitSegments(command: string): string[] {
	const segments: string[] = [];
	let current = "";
	let quote: "'" | '"' | null = null;
	for (let i = 0; i < command.length; i += 1) {
		const ch = command[i]!;
		if (quote) {
			current += ch;
			if (ch === quote && command.charAt(i - 1) !== "\\") quote = null;
			continue;
		}
		if (ch === "'" || ch === '"') {
			quote = ch;
			current += ch;
			continue;
		}
		if (ch === ";" || ch === "&" || ch === "|" || ch === "\n") {
			segments.push(current);
			current = "";
			continue;
		}
		current += ch;
	}
	segments.push(current);
	return segments;
}

/** 切词，并标记每个词是否具体。 */
function tokenize(segment: string): Word[] {
	const words: Word[] = [];
	let text = "";
	let concrete = true;
	let started = false;
	let quote: "'" | '"' | null = null;

	const flush = () => {
		if (!started) return;
		words.push({ text, concrete });
		text = "";
		concrete = true;
		started = false;
	};

	for (let i = 0; i < segment.length; i += 1) {
		const ch = segment[i]!;
		if (quote === "'") {
			if (ch === "'") quote = null;
			else text += ch;
			continue;
		}
		if (quote === '"') {
			if (ch === '"') {
				quote = null;
				continue;
			}
			// 双引号里 $ 和反引号仍然会展开
			if (ch === "$" || ch === "`") concrete = false;
			text += ch;
			continue;
		}
		if (ch === "'" || ch === '"') {
			quote = ch;
			started = true;
			continue;
		}
		if (ch === "\\") {
			const next = segment[i + 1];
			if (next !== undefined) {
				text += next;
				i += 1;
				started = true;
			}
			continue;
		}
		if (ch === " " || ch === "\t" || ch === "\r") {
			flush();
			continue;
		}
		if (ch === "$" || ch === "`" || ch === "*" || ch === "?" || ch === "[" || ch === "{" || ch === "}") {
			concrete = false;
		}
		text += ch;
		started = true;
	}
	flush();
	return words;
}

function basename(word: string): string {
	const slash = Math.max(word.lastIndexOf("/"), word.lastIndexOf("\\"));
	return slash >= 0 ? word.slice(slash + 1) : word;
}

function inspectRm(words: readonly Word[]): string | undefined {
	let endOfFlags = false;
	const targets: Word[] = [];
	for (const word of words) {
		if (!endOfFlags && word.text === "--") {
			endOfFlags = true;
			continue;
		}
		if (!endOfFlags && word.text.startsWith("-") && word.text.length > 1) {
			if (word.text === "--recursive" || /^-[A-Za-z]*[rR][A-Za-z]*$/.test(word.text)) return BLOCK_REASON;
			continue;
		}
		targets.push(word);
	}
	for (const target of targets) {
		if (!target.concrete) return BLOCK_REASON;
	}
	return undefined;
}

function inspectSegment(rawSegment: string, depth = 0): string | undefined {
	const segment = rawSegment.trim().replace(/^\(\s*/, "").replace(/\s*\)$/, "");
	const words = tokenize(segment);
	let i = 0;
	while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]!.text)) i += 1;
	while (words[i] && (words[i]!.text === "sudo" || SHELL_KEYWORDS[words[i]!.text] === true)) {
		i += 1;
		while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]!.text)) i += 1;
	}
	const cmd = words[i];
	if (!cmd) return undefined;
	const args = words.slice(i + 1);
	const name = basename(cmd.text);

	if (name === "rm") return inspectRm(args);

	if (name === "git") return inspectGit(args);

	if (name === "find") {
		const deleting = args.some(
			(word, j) =>
				word.text === "-delete" ||
				((word.text === "-exec" || word.text === "-execdir") &&
					args.slice(j + 1).some(next => basename(next.text) === "rm")),
		);
		if (deleting) return BLOCK_REASON;
	}

	if (name === "xargs" && args.some(word => basename(word.text) === "rm")) return BLOCK_REASON;

	// bash -c 'rm -f *' / sh -c ...
	if (depth < 2 && (name === "bash" || name === "sh" || name === "zsh" || name === "dash")) {
		const cIndex = args.findIndex(word => word.text === "-c");
		const script = args[cIndex + 1];
		if (cIndex >= 0 && script) return inspectDeleteCommand(script.text, depth + 1);
	}

	return undefined;
}

/** git 的批量回退/清理：clean -f、rm -r、reset --hard、checkout/restore 到工作树根。 */
function inspectGit(args: readonly Word[]): string | undefined {
	const sub = args[0]?.text;
	if (!sub) return undefined;
	const flags = args.slice(1);
	if (sub === "clean") {
		const dryRun = flags.some(word => word.text === "-n" || word.text === "--dry-run");
		const force = flags.some(
			word => word.text === "--force" || /^-[A-Za-z]*[fX]/.test(word.text)
		);
		if (force && !dryRun) return BLOCK_REASON;
	}
	if (sub === "rm" && flags.some(word => /^-[A-Za-z]*[rR]/.test(word.text))) return BLOCK_REASON;
	if (sub === "reset" && flags.some(word => word.text === "--hard")) return BLOCK_REASON;
	if ((sub === "checkout" || sub === "restore") && flags[flags.length - 1]?.text === ".") {
		return BLOCK_REASON;
	}
	return undefined;
}

/** 提取未加引号的反引号与 $(...) 命令，供递归检查。 */
function substitutionsOf(command: string): string[] {
	const found: string[] = [];
	let quote: "'" | '"' | null = null;
	for (let i = 0; i < command.length; i += 1) {
		const ch = command[i]!;
		if (quote === "'") {
			if (ch === "'" && command[i - 1] !== "\\") quote = null;
			continue;
		}
		if (quote === '"') {
			if (ch === '"' && command[i - 1] !== "\\") {
				quote = null;
				continue;
			}
			// 双引号里的命令替换仍然执行，继续检查 ` 与 $(
		} else if (ch === "'" || ch === '"') {
			quote = ch;
			continue;
		}
		if (ch === "`") {
			const end = command.indexOf("`", i + 1);
			if (end < 0) break;
			found.push(command.slice(i + 1, end));
			i = end;
			continue;
		}
		if (ch === "$" && command[i + 1] === "(") {
			let level = 1;
			let j = i + 2;
			let innerQuote: string | null = null;
			for (; j < command.length; j += 1) {
				const inner = command[j]!;
				if (innerQuote) {
					if (inner === innerQuote && command[j - 1] !== "\\") innerQuote = null;
					continue;
				}
				if (inner === "'" || inner === '"') {
					innerQuote = inner;
					continue;
				}
				if (inner === "(") level += 1;
				else if (inner === ")") {
					level -= 1;
					if (level === 0) break;
				}
			}
			if (level === 0) {
				found.push(command.slice(i + 2, j));
				i = j;
			}
		}
	}
	return found;
}

/** 从 bash 入参里取出命令。 */
function shellCommandsOf(toolName: string, input: unknown): string[] {
	if (toolName !== "bash") return [];
	if (typeof input !== "object" || input === null) return [];
	const command = (input as Record<string, unknown>).command;
	return typeof command === "string" ? [command] : [];
}

/** eval 是逃生口：只拦明显会递归删除的 API 与 rm 文本，不做沙箱。 */
function inspectEvalCode(input: unknown): string | undefined {
	if (typeof input !== "object" || input === null) return undefined;
	const code = (input as Record<string, unknown>).code;
	if (typeof code !== "string") return undefined;
	if (EVAL_RECURSIVE_APIS.some(pattern => pattern.test(code))) return BLOCK_REASON;
	if (EVAL_RM_TEXT.test(code)) return BLOCK_REASON;
	return undefined;
}

/** 命中返回给模型看的拦截原因，未命中返回 undefined。 */
export function inspectToolCall(toolName: string, input: unknown): string | undefined {
	if (toolName === "eval") return inspectEvalCode(input);
	for (const command of shellCommandsOf(toolName, input)) {
		const reason = inspectDeleteCommand(command);
		if (reason) return reason;
	}
	return undefined;
}

/** 命中返回给模型看的拦截原因，未命中返回 undefined。 */
export function inspectDeleteCommand(command: string, depth = 0): string | undefined {
	for (const segment of splitSegments(command)) {
		const reason = inspectSegment(segment, depth);
		if (reason) return reason;
	}
	if (depth < 2) {
		for (const inner of substitutionsOf(command)) {
			const reason = inspectDeleteCommand(inner, depth + 1);
			if (reason) return reason;
		}
	}
	return undefined;
}
