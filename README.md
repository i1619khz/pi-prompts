# pi-prompts

omp 扩展：删掉系统提示词里强制「不许停、不许问」的行，其余全部保留（工具、委派、工作流、验证质量）。正文用 omp 自带模板，随 omp 升级自动更新。

## 为什么不再带模板

omp 19.6 换掉了系统提示词模板引擎：

- `{{#if}}` / `{{#each}}` 报 `TemplateError: Handlebars syntax is no longer supported`。
- 发现的 `SYSTEM_TEMPLATE.md` 被当成显式 `--system-prompt-template` 处理，模板解析失败直接终止启动，不会回退到内置提示词。旧的 `system-prompt.hbs` 一写进 `~/.omp/agent/SYSTEM_TEMPLATE.md`，omp 就起不来。

所以模板这一半删掉了。`~/.omp/agent/SYSTEM_TEMPLATE.md` 如果还在，先删掉。

## 安装

```bash
omp plugin install D:/github/1619khz/pi-prompts
```

或者写进 `~/.omp/agent/config.yml`：

```yaml
extensions:
  - D:/github/1619khz/pi-prompts
```

重启 omp。扩展在每次请求组装好系统提示词之后运行，不改模板、不写文件。

## 删什么

补丁清单在 `src/patches.ts`：

| id | 删掉/改掉的内容 |
|---|---|
| `stop-never-yield` | 「NEVER yield while actionable work remains; a finished phase or todo is not a stop.」 |
| `stop-must-advance` | 「Each response MUST advance the task; completion only stopping condition.」 |
| `stop-informed-action` | 「MUST default to informed action; do not ask for confirmation when tools or repo context can answer.」 |
| `stop-continue-process` | 「Unless you see green after your last change, continue the process, NEVER yield.」 |
| `stop-never-ask` | 「Blocked only when tools can't reach the info… NEVER ask for info tools can find.」 |
| `soften-checks-report` | 保留「回复里写明跑过哪些检查」，去掉「None? You are not done: run them, then reply.」 |
| `add-delete-scope` | 在「破坏性命令」那行后插入删除范围（锚点容忍 19.6 的「Ask before destructive commands」与 19.8.9 的「NEVER run destructive git commands」两种措辞）：请求/已批准计划点名的路径直接删；目录、通配符、递归、未点名路径先列清单等批准；`rm -f` 只许具体文件 |
| `add-feedback-first` | 在 `Workflow › Before Editing` 开头插入反馈优先：改动前报理解、假设、step→verify 计划和文件清单，等明确 go-ahead（认同不等于授权）；只在批准范围内一步一停，步后报告改动与验证再停下等审；附最简代码、外科改动、可验证目标，以及 trivial 与 waive 两种豁免 |

工具描述（`<critical>` 里的 edit/python、Automated QA，以及 Tool Policy、Tool Inventory、Specialized Tools 等段落）一行不动；验证质量和汇报要求（结束前验证、跑哪些测试、列出结果）也保留。

`<critical>` 标签本身仍会出现，因为工具段落还在；扩展不再整块删除。

## 删除守卫

提示词之外，扩展在 `tool_call` 里加了一道机械检查（`src/guard.ts`），因为它拦得住提示词拦不住的东西：

| 命中即拦截 | 放行 |
|---|---|
| `rm -f *`、`rm -f ./*`、`rm -f {a,b}.ts`、`rm -f $FILE`、`rm -f $(...)` | `rm -f a.ts`、`rm -f ./a.ts b.js`、`rm -f -- -weird` |
| `rm -rf` / `rm -r` / `rm -R` / `rm --recursive`（含 `-rf`、`-fR` 组合） | `rm -f 'literal*'`、`rm -f a\*`（引号/转义后是字面文件名） |
| `find … -delete`、`find … -exec rm …`、`… \| xargs rm …` | `rmdir empty-dir`（只删空目录，且要显式路径） |
| `bash -c 'rm -f *'`（递归检查一层） | |
| `$(rm -rf …)`、反引号里的删除、`( rm -rf … )` | |
| `git clean -f`/`-fdx`、`git rm -r`、`git reset --hard`、`git checkout -- .`/`git restore .` | `git clean -n`、`git rm a.ts`、`git reset --soft` |
| `eval` 里的 `shutil.rmtree`、`rimraf`、`fs.rmSync(..., {recursive:true})`、`rm -rf` 文本 | `eval` 里的单文件 `fs.rmSync('a.ts')` |

守卫挂在 `bash` 与 `eval` 上；MCP 提供的 shell 工具（fastsh、TJJ 等）不在扩展层拦截，需要在各自的 MCP 层或 `tools.approval` 上管。`eval` 只做启发式匹配，不是沙箱。

拦截原因会作为工具错误返回给模型，提示它列出具体路径或先问用户。

**不要**在 `bash.patterns` 里配 `rm -f *` 的 allow/deny：模式里的 `*` 是通配符，匹配的是整条命令文本，`rm -f *` 和 `rm -f a.ts` 无法区分；实测 allow 规则会放行 `rm -f *`。硬闸门必须在扩展层做。

## 本地校验

```bash
bun run render    # omp render-system | 打补丁，打印最终提示词；有补丁没命中时退出码 1
bun test
bun run typecheck
```

`render` 是看补丁实际效果的最快方式：输出里不应再有上面那些行；工具段落的 `<critical>` 应该还在。

## 升级 omp 后

补丁是文本匹配，omp 改措辞就会失配。失配时扩展通过 `pi.logger.warn` 打一条日志，指明哪个补丁、原本删什么，同一个补丁只报一次。看到日志就改 `src/patches.ts`，然后跑 `bun run render` 确认。

Windows 上改扩展代码必须重启 omp：文档明确说 `?mtime` 缓存标记在 Windows 被运行时忽略。
