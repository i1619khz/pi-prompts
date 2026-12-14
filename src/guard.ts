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

function inspectSegment(segment: string, depth = 0): string | undefined {
	const words = tokenize(segment.trim());
	let i = 0;
	while (i < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]!.text)) i += 1;
	if (words[i]?.text === "sudo") i += 1;
	const cmd = words[i];
	if (!cmd) return undefined;
	const args = words.slice(i + 1);
	const name = basename(cmd.text);

	if (name === "rm") return inspectRm(args);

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

/** 从 tool_call 的 input 里取出经过校验的 bash command。 */
export function bashCommandOf(input: unknown): string | undefined {
	if (typeof input !== "object" || input === null) return undefined;
	if (!("command" in input)) return undefined;
	const candidate: unknown = input.command;
	return typeof candidate === "string" ? candidate : undefined;
}

/** 命中返回给模型看的拦截原因，未命中返回 undefined。 */
export function inspectDeleteCommand(command: string, depth = 0): string | undefined {
	for (const segment of splitSegments(command)) {
		const reason = inspectSegment(segment, depth);
		if (reason) return reason;
	}
	return undefined;
}
