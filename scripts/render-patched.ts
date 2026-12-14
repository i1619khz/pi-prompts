import { applyPatches } from "../src/apply";
import { PATCHES } from "../src/patches";

/**
 * 把 `omp render-system` 的输出过一遍补丁清单，打印打完补丁的提示词。
 * 有补丁没命中时退出码为 1，用来在 omp 升级后发现措辞漂移。
 *
 *   bun run render
 *   omp render-system > prompt.txt && bun scripts/render-patched.ts < prompt.txt
 */
const input = await Bun.stdin.text();
const { blocks, misses } = applyPatches([input], PATCHES);

process.stdout.write(blocks[0]);

if (misses.length > 0) {
	console.error(`未匹配的补丁：${misses.map(miss => miss.id).join(", ")}`);
	process.exitCode = 1;
}
