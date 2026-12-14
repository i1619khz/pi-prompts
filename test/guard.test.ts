import { describe, expect, test } from "bun:test";
import { inspectDeleteCommand } from "../src/guard";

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
