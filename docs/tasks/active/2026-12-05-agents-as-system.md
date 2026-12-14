# AGENTS.md 接成可执行系统

## 目标

- 门禁从「AI 自述」改成一条命令：`bash tools/check.sh --full`。
- 修掉全局 AGENTS.md 的三处错误（经验库路径、GitFlow 悬空、worktree 路径）。
- 项目 AGENTS.md 加目标段；worktree 规则删除，改用 DSH 自带能力。

边界：不动插件代码；不动 `.agents/worktrees` 里的在办分支；不动工作区里 session-activity 的未提交改动。

## 验收标准

- `bash tools/check.sh` exit 0。
- `printf 'nope\n' > /tmp/m && hooks/commit-msg /tmp/m` 非 0；`printf 'feat: x\n'` 为 0。
- `git config --get core.hooksPath` 输出 `hooks`。
- 全局 AGENTS.md ≤200 行、≤8500 字符，余量 ≥25 行。
- `.selfcheck.json` 纳入版本库（本任务提交时）。

## 澄清结论

- 不开 worktree，直接在 develop 上做（用户指定）。
- worktree 规则由 DSH 工具接管，AGENTS.md 不再约定路径（用户指定）。
- 改前已备份到 `tmp/26-12-05/agents-md/`。
- `~/.dsh` 与 `~/.dsh/skills` 是符号链接，编辑落在 `~/.zcode` 与 `~/.codex`，同一文件。

## 方案

机制依据：

- `project-self-check --audit` 已覆盖 §1.2 文件规模、§4 任务、§5 笔记、§6.6 预算、§7.1 commit；`--strict` 把 warn 变失败。
- `--audit` 与 `--full` 互斥，`tools/check.sh` 分两条跑。
- audit 的 worktree 路径检查随规则删除，已从 skill 移除。

影响文件：

| 文件 | 动作 |
| --- | --- |
| `tools/check.sh` | 新增，含 hooks 幂等初始化 |
| `hooks/commit-msg` | 新增 |
| `.selfcheck.json` | 入库，补 addedAt，加 hooks-enabled |
| `AGENTS.md` | 目标段、门禁、目录树、分支与提交 |
| `~/.dsh/AGENTS.md` | 删 §7.1、压 §4.1、修经验库路径、编号 |
| `~/.dsh/skills/.../audit.mjs` | 删 worktree 检查 |

风险：`--full` 会重写 `client.js`；本次工作区有在办改动，只跑只读的 `--audit`，全仓门禁留给干净环境。

## 任务

- [x] 备份两份 AGENTS.md 与 skill 审计文件
- [x] `tools/check.sh`
- [x] `hooks/commit-msg`
- [x] `.selfcheck.json`
- [x] 项目 AGENTS.md
- [x] 全局 AGENTS.md
- [x] skill audit 删除 worktree 检查
- [ ] 门禁验收

## 结果

改动文件：

- `AGENTS.md`：目标段、门禁入口、目录树、分支与提交。
- `.selfcheck.json`：入库，补 `addedAt`，新增 `hooks-enabled`。
- `tools/check.sh`：门禁入口，自动 `core.hooksPath=hooks`；缺 skill 时 exit 2。
- `hooks/commit-msg`：`<type>: <描述>` 校验。
- `docs/tasks/active/2026-12-05-agents-as-system.md`：本文件。
- `~/.dsh/AGENTS.md`（仓库外）：删 §7.1 worktree 约定，压缩 §4.1，修经验库路径，`§7.2` 改 `§7.1`。
- `~/.dsh/skills/project-self-check/scripts/lib/audit.mjs`（仓库外）：删 worktree 路径检查，commit 标题改 `§7.1`。

验证：

- `bash tools/check.sh` → PASS，exit 0。
- `bash tools/check.sh --build` → 四个插件 `client.js` 与源同步，PASS。
- `hooks/commit-msg`：`nope` 阻断；`feat:`、`fix(scope):`、`Merge` 放行。
- `git config --get core.hooksPath` → `hooks`。
- 全局 175 行 / 8110 字符；项目 230 行 / 6120 字符。
- 证据：`tmp/26-12-05/self-check/develop-agents-gate.md`。

遗留：

- 工作区有 session-activity 的在办改动，`--full`（会重写 `client.js`）未在本次跑；提交前应在干净工作区跑一次。
- `docs/notes/` 尚未创建，跨插件笔记按需创建。
- 全局 AGENTS.md 不在 git，本次改动只在本机；备份在 `tmp/26-12-05/agents-md/AGENTS.global.md`。
- skill 的两处改动在 `~/.codex/skills`，不在本仓库，其他机器需同步。
