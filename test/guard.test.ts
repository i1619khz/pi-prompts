import { describe, expect, test } from "bun:test";
import { inspectDeleteCommand, inspectToolCall } from "../src/guard";

const blocked = [
	"rm -f *",
	"rm -f ./*",
	"rm -f ../*",
	"rm -rf dist",
	"rm -fr dist",
	"rm -R dist",
	"rm --recursive dist",
	'rm -f "$FILE"',
	"rm -f $FILE",
	"rm -f $(ls)",
	"rm -f {a,b}.ts",
	"cd src && rm -f *",
	"rm -f ok.ts; rm -f *",
	"find . -delete",
	"find . -exec rm -f {} +",
	"ls | xargs rm -f",
	"bash -c 'rm -f *'",
	"echo $(rm -rf src)",
	"echo `rm -rf src`",
	'echo "$(rm -rf src)"',
	'echo "`rm -rf src`"',
	"( rm -rf src )",
	"if true; then rm -rf src; fi",
	"env FOO=1 rm -rf src",
	"git clean -fdx",
	"git clean -f",
	"git rm -r src",
	"git reset --hard",
	"git checkout -- .",
	"git restore .",
];

const allowed = [
	"rm -f a.ts",
	"rm -f ./src/a.ts b.js",
	"rm -f -- -weird-name",
	"rm -f 'literal*'",
	"rm -f a\\*",
	"rm -f",
	"echo 'rm -f *'",
	"ls -la",
	"cd src && rm -f a.ts",
	"rmdir empty-dir",
	"echo '$(rm -rf src)'",
	"git clean -n",
	"git clean --dry-run",
	"git rm src/a.ts",
	"git reset --soft HEAD~1",
	"git checkout main",
	"git restore src/a.ts",
];

describe("inspectDeleteCommand", () => {
	for (const command of blocked) {
		test(`拦截：${command}`, () => {
			expect(inspectDeleteCommand(command)).toContain("pi-prompts");
		});
	}

	for (const command of allowed) {
		test(`放行：${command}`, () => {
			expect(inspectDeleteCommand(command)).toBeUndefined();
		});
	}
});

const toolBlocked: Array<[string, unknown]> = [
	["bash", { command: "rm -rf dist" }],
	["eval", { language: "py", code: "import shutil\nshutil.rmtree('src')" }],
	["eval", { language: "js", code: "await fs.rmSync('src', { recursive: true })" }],
	["eval", { language: "js", code: "await sh('rm -rf src')" }],
];

const toolAllowed: Array<[string, unknown]> = [
	["bash", { command: "rm -f a.ts" }],
	["eval", { language: "js", code: "console.log('hello')" }],
	["eval", { language: "js", code: "await fs.rmSync('a.ts')" }],
];

describe("inspectToolCall", () => {
	for (const [tool, input] of toolBlocked) {
		test(`拦截：${tool} ${JSON.stringify(input)}`, () => {
			expect(inspectToolCall(tool, input)).toContain("pi-prompts");
		});
	}

	for (const [tool, input] of toolAllowed) {
		test(`放行：${tool} ${JSON.stringify(input)}`, () => {
			expect(inspectToolCall(tool, input)).toBeUndefined();
		});
	}
});
