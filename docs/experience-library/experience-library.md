# 经验库

> 按 REQ-ID 和 Task 自动维护。去重，保留最完整版本。

## 领域规则
<!-- 业务规则、计算公式、状态转换、校验规则等 -->

## 技术决策

- **审批/完成提醒观察 `uiSession.sessionStatus`，不要监听 `approval/request`** [REQ-?]：`approval/request` 是 waterfall，`ui-approval` 的监听器接管后等待用户作答、不调用 `next()`，后注册的观察者永远收不到；pending 与 `running` 都在 `sessionStatus` 里。完成提醒比较 `running` 而不是 `completionUnread`（后者只覆盖非主视图）。背景见 [0004 决策笔记](../../plugins/session-notify/docs/notes/2026-10-24-0004-会话提醒走会话状态订阅.md)。
  [更新于 REQ-?] 2026-10-26：提醒已扩展到任意 `pendingInteraction`（`approval` / `question` / `plan-review` / 未知 kind）；pending 与完成共用聚焦抑制，当前会话可见且聚焦时都不弹。
- **辅助 LLM 调用必须显式传最低 reasoning 档** [REQ-?]：DSH 适配器在省略 `reasoningEffort` 时用连接默认档（本机是 max），几十 token 的辅助调用会先被推理吃光，流以 `max-tokens` 结束且无文本。取 `resolveModelInfo(...).reasoning.efforts[0].id` 传入；查询失败或模型无推理能力时不传。`efforts` 顺序是适配器偏好，不要硬编码 `off`。背景见 [0003 决策笔记](../../plugins/session-title-rule/docs/notes/2026-10-19-0003-标题辅助调用显式选择最低推理档.md)。
- **标题 provider 的 user prompt 按 4096 字节预算选择消息** [REQ-?]：与内置 `maxInputBytes: 4096` 对齐；短会话全量输入，首条超预算裁成预算内 UTF-8 前缀，后续消息放不下停在边界。实测首条消息可达 72,539 字节，不设预算会把整段历史发给辅助模型。
- **完成提醒只能说「本轮已结束」** [REQ-?]：`uiSession.sessionStatus` 只有 `running` 布尔，不暴露 `turn/end.reason`；要区分成功/失败/中止必须另接会话事件流或 Host，收益不抵耦合。文案写「已完成」会把失败/中止报成成功。
- **侧栏 panellist 行改成浮层开关时，要配套注册 `main` 占位** [REQ-?]：给 `sidebar.panellist` 行挂原生 click 并 `stopPropagation` 可以绕过 `selectPanel` 的默认切页；但 `layout.selectPanel` 对未注册的 main key 会直接抛错，侧栏「更多」或监听失效的路径都会撞上。因此同时 register 一个空的 `main`（key = 行 id），它在渲染时把主面板退回 `conversation` 并打开浮层。三个席位都用 `ctx.slots.inject` 绑声明生命周期，避免一处缺失拖垮其余注册。背景见 [0005 决策笔记](../../plugins/session-activity/docs/notes/2026-11-05-0005-任务动态悬浮入口加浮层.md)。
  [更新于 REQ-?] 2026-11-23：任务动态已放弃侧栏行方案——0.2.2 的侧栏滚动容器会把行顶走，改为 `shell.overlay` 两个 entry（入口 + 浮层），`main` 占位与 `sidebar.panellist` 注册一并移除；见下方「需要随时可达的入口不要挂在 sidebar.panellist」条目。
- **需要随时可达的入口不要挂在 `sidebar.panellist`** [REQ-?]：DSH 0.2.2 的 `ui-sidebar` 把面板行与 `sidebar.workspaces` 放进同一个 `scrollArea`，工作区区域一展开/下拉，面板行就被滚出可视区。改用 `shell.overlay` 两个 entry（常驻入口 + 浮层），内容 portal 到 `body`，入口位置由 store 记录、可拖拽并夹在视口内；侧栏改版与滚动都不再影响可达性。背景见 [0005 决策笔记](../../plugins/session-activity/docs/notes/2026-11-05-0005-任务动态悬浮入口加浮层.md)。
- **插件版本、tag 与 `engines.dsh` 对齐所适配的 DSH 版本** [REQ-?]：每个 DSH 版本一套 tag（`session-activity-v0.2.2-rc.5`、`session-notify-v0.2.2-rc.5`、`session-title-rule-v0.2.2-rc.5`），安装 spec 固定为 `git+https://github.com/donghuz1/dsh_plugin.git#<tag>&path:/plugins/<插件>`，旧 tag 保留不动。升级 DSH 时按同一规则打新 tag：安装方从 tag 就能看出插件适配哪一版，`engines.dsh` 的 prerelease 段也不会与运行版本错开。
  [更新于 REQ-?] 2026-12-14：发布产物有缺陷时按「同版本重发」处理——tag 强制改指修复提交（本次 `7a8184f` → `dc62d0d`），重发后重新验证公开安装装出的 `client.js`，不要发与运行时版本脱钩的新版本号。

## 踩坑陷阱

- **DSH Desktop 的渲染层 `Notification` 可直接当系统通知** [REQ-?]：Electron 主进程对非 media 权限 `callback(true)`，`dsh-app://` 注册为 secure context，因此不需要 Host/主进程半区。应用退出后收不到通知是渲染层方案的固有边界。
  [更新于 REQ-?] 2026-10-26：主进程放行只是 Chromium 权限，macOS 系统授权与专注模式仍可能拦截，不能承诺必达；关窗是 hide，Cmd+Q 才退出进程。
- **从 git worktree 安装的插件，合并删除 worktree 后 profile 的 `link:` 会悬空** [REQ-?]：客户端模块缓存按「specifier + 解析基准」命中，路径变化后必须从主工作树重装并重启；重装、启停、切换 bundle 都不会自己恢复缓存。
- **会话标题插件是否生效，以会话日志的 `session/title` 事件为准** [REQ-?]：`source.kind=provider` 且 `provider=session-title-rule` 才是端到端成功；插件 `fiberPhase: active` 只说明注册成功。fallback 不等于失效——归档会话、子会话/subagent、未载入当前进程的会话，以及模型输出 `KEEP` 都会保留原名。
- **契约测试的静态锚点会漂移：profile 配置与 DSH 源码 checkout** [REQ-?]：profile 的 `cordis.yml` 现在只是空根，运行配置由 bundle patch 层合成，从中读 `maxTitleBytes` 会静默跳过；`../deepseek-harness` checkout 也可能落后运行版（0.1.7-rc.2 vs 0.2.1-rc.3）。契约通过不等于行为正确，升级后要补一次真实会话的端到端证据。
  [更新于 REQ-?] 2026-11-05：核对运行版接口时，直接从 `GET /plugins/events` 的 graph 取目标包的 `url`，再按 `/plugins/??<pkg>/client.js&rev=...` 取回 bundle 本地 grep/diff；它比读源码 checkout 可靠，能发现 slot 层级、z-index、字段名（如 `parentId` → `parentSessionId`）这类版本差异。
  [更新于 REQ-?] 2026-11-23：三个插件（session-activity / session-notify / session-title-rule）的契约测试都改为零依赖解析运行中 Desktop 的 `app.asar`（读随包源码，新增 `engines.dsh` 版本段、`dsh.client.inject` 包存在、版本指纹用例）；`DSH_ASAR` 覆盖、`DSH_SOURCE` 回退，验证的是正在跑的版本。装了应用包却取不到目标文件时必须直接失败，不能静默回退到落后 checkout——否则契约用例永远绿灯但不执行。生效配置（如 `maxTitleBytes`）按 `$DSH_HOME/cordis.patch.yml` → profile 的 `cordis.patch.yml` → `dsh-base` 的 patch 层取，profile 根 `cordis.yml` 恒为 `[]`。
  [更新于 REQ-?] 2026-12-14：0.3.0-rc.1 的 asar 头多了对齐填充，解析规则见下方「asar 头的 JSON 长度在 offset 12」条目。
- **`shell.overlay` 的 z-index 低于窄窗抽屉遮罩** [REQ-?]：0.2.x 在窗口 <768 时侧栏变 drawer（遮罩 z 70、侧栏 z 71），而 `shell.overlay` 只有 z 20；浮层留在 overlay 里会被遮罩压住。做法是仍用 overlay 做常驻挂载，但把内容 portal 到 `document.body` 并设 `z-index: 200`；同时监听 transform 的 `transitionend` 重测锚点，侧栏抽屉收起、锚点离屏时收起浮层。
- **客户端插件拿不到 profile 插件行的 config** [REQ-?]：client-modules 建 entry 时只传 `name`，浏览器半区读不到 patch 里的 `config`；需要用户偏好时只能放 localStorage（或另设 Host→Client 桥），不要假设 `ctx.config`、`ctx.fiber.entry.options.config` 在客户端可用。
- **Host 半区不热更，判断运行版本看进程启动时间与源码 mtime** [REQ-?]：`link:` 安装的插件跑的是工作区文件，但 Host 代码只在应用启动时载入；改了不生效先比较「Desktop 进程启动时间」和「源文件修改时间」，启动时间晚于源码 mtime 才可能载入新代码。重启后还要核对端到端事件，不能只看插件列表。
  [更新于 REQ-?] 2026-12-14：客户端半区同样不热更——改 `client.js`（含 `inject` 声明）后必须重启应用；页面的「重试本页面同步」不会把缺注入的模块救回来。
- **标题结果的 `messageSeqs` 必须只报实际进入 prompt 的消息** [REQ-?]：`sessionTitle` 只校验它是所给消息的子集，不会发现「把裁掉的消息也算作来源」；输入预算裁剪后要用选择结果生成 `messageSeqs`，否则来源记录失真但不报错。
- **profile 的 `dependencies` / `node_modules` link 不代表插件已启用** [REQ-?]：`dsh.profile.bundles` 才决定载入，`/plugins/events` 的 boot graph 是运行时证据。`qoder-theme` 案例：dependencies 有 link、bundles 无、boot graph 无 = 停用；只看依赖会误判。
- **`engines.dsh` 必须覆盖运行中的预发布版本** [REQ-?]：semver 的 prerelease 规则要求 comparator 的 [major,minor,patch] 相同，`^0.2.1-rc.2` 不接受 `0.2.2-rc.5`（随包 semver 7.8.6 实测 false）；插件管理器会据此判 `incompatible-version` 拒绝安装/更新。发布前把 `engines.dsh` 与实测运行版本对齐（如 `^0.2.2-rc.5`），DSH 升到新的 rc 时同步改并打新 tag。
- **0.2.2 的焦点令牌前缀是 `--dsw-` 不是 `--dsh-`** [REQ-?]：`ui-theme` 的 `focus.css` 定义 `--dsw-focus-ring-width/-color`；照抄旧版插件的 `--dsh-focus-ring-*` 会让整条 `outline` 声明无效，焦点环静默消失。优先依赖全局 `:focus-visible`，自定义时用 `--dsw-` 前缀。
- **会话列表摘要的父会话字段是 `parentId`，不是 `parentSessionId`** [REQ-?]：`SessionSummary`（`sessions.list.getSnapshot().byId[id]`）只有 `parentId`；`parentSessionId` 只出现在扁平化列表项 `SessionListEntry` 上。按 `parentSessionId` 判子会话恒为 `undefined`，判定静默失效。subagent 用 `origin === 'subagent'` 识别；带 `parentId` 的分叉会话仍是用户可见主对话，不应被当成 subagent 排除。
- **`GenerateOptions.purpose` 是开放集，取值由声明方包定义** [REQ-?]：llm 核心既不校验也不读取 `purpose`；`'session-title'` 由 `@deepseek-ai/dsh-session-title-llm` 通过 `LlmRequestPurposeMap` 模块增强声明，不在 `dsh-llm/src/types.ts` 的接口字面量里。契约断言要查声明方包，不要断言 `GenerateOptions` 里有具体取值。0.2.2 的 `prepareCall` 多了可选第三参 `configure`，按 `(config, signal)` 调用仍兼容。
- **读 `ctx.uiSession.sessionStatus` 必须在 inject 写 `'uiSession.sessionStatus'`** [REQ-?]：0.2.2-rc.2 起它从 ui-session 拆成独立服务（`@deepseek-ai/dsh-client-ui-session-status`），未注入时页面横幅报 `cannot get property "uiSession.sessionStatus" without inject`，而 Host 侧 `list_plugins` 仍是 `fiberPhase: active`——插件看起来是好的。同时要在 `dsh.client.inject` 列出该包。契约测试只断言「DSH 源码里有这个服务」会漏掉它，必须断言生成产物里的 `inject` 与 manifest 注入声明。
- **asar 头的 JSON 长度在 offset 12，`headerSize - 8` 会把对齐填充算进去** [REQ-?]：头部是 `[4][headerSize][payloadSize][jsonLength][JSON]`，0.3.0-rc.1 实测 `headerSize = 6075364`、`jsonLength = 6075353`，按 `headerSize - 8` 截取后 `JSON.parse` 报 `Unexpected non-whitespace character after JSON`；文件数据基址仍是 `8 + headerSize`。三个插件的契约测试共用这段解析，升级后整片用例会同时失败。
- **0.3.0-rc.1 把 session 域拆成类型包与服务包** [REQ-?]：`dsh-session` 只留类型（`ctx.sessions` 不再由它提供），服务在 `dsh-session-store` 且 `list()` 返回 `SessionInterface[]`；`uiSession.sessionStatus` 在 `dsh-client-ui-session-status`；`SessionSummary.origin` 从字面量 `'subagent'` 变为 `SessionOrigin = 'subagent' | 'side' | 'rewind'`（仍含 `subagent`，`origin === 'subagent'` 判定不变）。升级时先按包名重找源文件，再判断字段是否真变了。
