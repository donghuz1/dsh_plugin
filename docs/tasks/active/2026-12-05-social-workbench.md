# 2026-12-05 社交账号工作台（抖音先行）

状态：P0 已实现（2026-12-05），P1 未开始
分支：dsh-c50f13b9-83d3

## 目标

在 DSH 内提供一个个人创作工作台：汇总账号数据、管理内容、在 DSH 内完成草稿与发布。

国内三平台（小红书 / 抖音 / B 站）为范围；国际平台按当前网络条件暂不做。抖音先行验证整条链路。

## 阶段

| 阶段 | 范围 | 状态 |
| --- | --- | --- |
| P0 | 抖音只读数据 + 工作台骨架 + 本地 social-cli | 已实现 |
| P1 | ego 驱动图文草稿 / 发布 + 创作中心流量数据补位 | 未开始 |
| P2 | B 站、小红书接入；内容适配 | 未开始 |
| 非目标 | 国际平台、服务器主链路、多账号矩阵、签名逆向 | — |

## 关键决策

- 本机闭环：国内平台的授权与执行必须在本地，公网服务器不参与主链路。
- 连接器层独立成 `social-cli`（本机），DSH 插件只做工作台 UI 与 Agent 工具，二者共用同一实现。
- 抖音只读数据走官方 `douyin-open-cli` 1.0.12（仅 `video list` / `video text` / `video parse` / `user favorites`），适配器带能力探测。
- JSON 响应中的 int64 作品 ID 用 Node reviver 的 `context.source` 无损保留；时间单位按接口分别归一化。
- P1 浏览器自动化走 ego-browser（TaskSpace + profile），不引入 Playwright，也不自写 CDP 层。
- 发布默认「仅自己可见」，首跑 dry-run，二次确认，全局 kill switch。
- 不做非官方签名逆向、批量营销、多账号矩阵。

## 影响文件清单

| 路径 | 说明 |
| --- | --- |
| `plugins/social-workbench/` | 新插件：Host 工具 + `main` 面板 + 侧栏入口 |
| 插件内 `social-cli` | 本机连接器与数据同步（零依赖 Node） |
| `docs/tasks/active/2026-12-05-social-workbench.md` | 本任务文件 |

## P0 验收标准

1. 插件门禁通过：`build.mjs`、`node --check client.js`、`node --test 'test/*.test.mjs'`；插件目录零依赖。
2. `social-cli` 能读取 `douyin-open-cli` 授权状态、按 Cursor 分页拉全量作品、归一化写入本地 SQLite；重复执行幂等。
3. DSH `main` 面板显示：CLI 授权倒计时、作品列表、四项互动趋势、数据来源与更新时间。
4. 契约测试覆盖：CLI 命令面、嵌套响应结构、int64 无损、三种时间单位、能力探测（命令存在但无数据）。
5. 仓库、日志、面板、对话中不出现 token 或凭据。

## P1 验收标准（草案）

1. ego TaskSpace + 指定 profile 打开创作中心，图文上传后存草稿，回读确认草稿存在。
2. DSH 内二次确认后发布为「仅自己可见」，回读作品列表确认。
3. 创作中心数据页读取播放量 / 粉丝数并进入快照。
4. 出现短信或身份验证时 handOff，工作台显示「需要你到浏览器处理」，不自动重试。

## 风险

- 抖音 CLI 能力在 48 小时内收缩过一轮，适配器必须运行时探测并允许整体降级。
- ego 自动化发布仍属非官方路径，可能触发风控；首跑仅自己可见、限速、保留 kill switch。
- 图文发布限制（2–35 张图、标题 ≤20 字、正文 ≤1000 字）需在适配器侧校验。
- `douyin-open-cli` 为闭源二进制，默认遥测与自动更新；只用于只读数据，不承载发布。

## P0 实施顺序

1. 插件骨架：`package.json`、`cordis.patch.yml`、`index.js`、`src/client.js`、`build.mjs`；先让门禁跑通。
2. `social-cli` 骨架：命令分发、JSON 输出、退出码、`--dry-run`。
3. 抖音 CLI 适配器：授权状态、作品分页、嵌套响应归一化、int64 无损、能力探测；用真实响应做 fixture。
4. 本地存储：`node:sqlite`（已验证运行时与 DSH Host 的 Node 24.21 均可用），快照幂等 upsert。
5. Host 服务与工具：查询账号/作品/趋势；本地 HTTP 路由给面板取数（鉴权在实现时按运行版契约验证）。
6. Client 面板：`main` 键 + `sidebar.panellist` 图标入口 + `layout.selectPanel`；先用 SVG 画趋势。
7. 契约测试 + 门禁 + 安装验证。

## 存储与位置

- 数据目录：`$DSH_HOME/social-workbench/`（SQLite + fixture），不写仓库。
- 抖音 CLI 路径按 PATH 解析；也可在配置里覆盖。
- Host 与 `social-cli` 共用同一份 SQLite，避免两份状态。

## 实施记录（P0）

改动文件：

- `plugins/social-workbench/`：零依赖插件，Host 半区（本地路由 + Agent 工具 + 定时同步）、Client 半区（`main` 面板 + 侧栏入口）、本机 CLI、SQLite 快照、测试与 fixture。
- `docs/tasks/active/2026-12-05-social-workbench.md`：本文件。
- `plugins/social-workbench/docs/notes/2026-12-05-0006-社交工作台本机优先.md`：本机优先架构决策。

验证方式与结果：

| 检查 | 命令 / 证据 | 结果 |
| --- | --- | --- |
| 构建 | `node build.mjs` | 生成 `client.js`，299 行 |
| 语法 | `node --check client.js` / `node --check index.js` | 通过 |
| 测试 | `node --test 'test/*.test.mjs'` | 12 pass / 0 fail |
| 真实数据 | `SOCIAL_WORKBENCH_HOME=... node bin/social-cli.mjs sync` | ok：15 条有详情，ItemIds 18，1 页 |
| 安装 | `plugin_manager install_bundle <插件目录>` | `application: applied` |
| Host 激活 | `plugin_manager list_plugins` | `include:social-workbench`，`fiberPhase: active` |
| 工具注册与执行 | `cordis_inspect_query` Host Tool + 子代理实际调用 `social_workbench_report` | 存在；调用成功，返回账号摘要与总量 |
| 路由 | `curl http://127.0.0.1:65353/api/social-workbench/dashboard` | 401（鉴权栅栏生效，路由已注册） |
| 客户端注册 | `cordis_inspect_query` client Slots | `main` 与 `sidebar.panellist` 都有 `social-workbench`，active |
| boot graph | `/plugins/events` | 含 `@local/dsh-social-workbench`，产物与本地仅差 sourceMappingURL |
| 快照库 | `~/.dsh/social-workbench/workbench.sqlite` | 15 posts，1 次 ok 同步 |

遗留问题：

- 面板视觉效果尚未人工确认；需要在侧栏点「社交工作台」实际打开一次。
- 插件以 `link:` 指向当前 worktree；合并后必须从主工作树重装并重启。
- 抖音 CLI 登录态约一天有效，到期需重新扫码。
- 播放量、粉丝数、发布能力未接入（P1）。
- 当前只有单账号；CLI 的 18 个作品 ID 中 3 条无详情，看板已显式标注。
- 尚未提交 git commit。

## P1 进度（2026-12-05）

- 已完成：ego 脚本封装（`lib/ego.mjs`）、`bin/ego-doctor.mjs`、profile 列表解析与单测。
- 已完成：专用 ego profile `dsh-social`（Profile 4）已登录抖音创作中心。
- 已完成：图文草稿链路（`lib/douyin-web.mjs` + `bin/douyin-draft.mjs`）真机跑通；草稿以「上次未发布的图文」出现在发布页，`dsh-social` 上已留一条测试草稿（标题「DSH 工作台测试草稿」）。
- 已完成：创作中心网页指标采集（18 条作品，播放 1793 / 赞 75 / 评 2 / 藏 3 / 吸粉 0），存入 `web_works` + `web_daily`，看板新增播放/吸粉卡片与网页作品表。
- 已完成：Host 路由 `/api/social-workbench/douyin/web-sync` 与 `/douyin/image-note`；工作台「同步网页」按钮与「发布图文」表单；发布有二次确认、默认草稿。
- 已完成：抖音页拆成「看板 / 发布图文」两个页签；发布页支持系统文件选择、缩略图预览、ego profile 选择；新增 `ego-profiles` 与 multipart 上传路由。
- 已完成：多账号改为**抖音账号**模型——`douyin_accounts` 存 sec_uid/nickname/抖音号/头像/粉丝与绑定的 ego profile；通过创作中心 `user/info` 检测绑定；网页指标按抖音账号分表，旧数据迁移到当前账号。
- 已完成：未绑定账号时的初始化引导（3 步说明 + profile 选择 + 检测并绑定）与「账号」页签（列表/添加/移除）。
- 已完成：Host 路由 `/accounts`、`/accounts/detect`、`/accounts/bind`、`/accounts/remove`；dashboard/web-sync/image-note 改为按 accountId 解析绑定 profile。
- 限制：CLI 只读数据仍为单账号（官方 CLI 一次只能登一个号）。
- 待验证：本轮新增 Host 路由需要重启应用；重启后实测引导、账号切换、文件上传与草稿。
- 调整：看板只展示当前账号的网页数据；CLI 只读数据移到 Agent 工具与 CLI，不再出现在看板。
- UI：账号身份条、播放 hero 统计、作品排名、发布拖拽区、账号/引导视觉；页面/卡片/趋势/预览动效，支持 reduced-motion。
- 草稿历史：发布页保存草稿后写入本地 `drafts`（图片副本 + 元数据），新增「草稿」页签，支持继续编辑与删除；旧草稿不自动导入。
- 待验证：草稿历史 Host 路由与建表需要重启应用；重启后保存一条草稿验证列表、缩略图、继续编辑、删除。
- 待办：发布后自动回读作品/指标；草稿列表与清理；首跑仅自己可见策略固化。

## 待确认

- P1 启动时机与 ego 专用 profile 的创建（新建专用 profile，只登抖音，首次扫码一次）。

## 0.3.0-rc.1 适配

- 2026-12-14：DSH 升级到 `0.3.0-rc.1` 后，插件 `engines.dsh` 仍停在 `^0.2.2-rc.5`，被 plugin manager 判为 `incompatible-version`、rows 为空。
- 将 `package.json` 的 `version` 与 `engines.dsh` 对齐为 `0.3.0-rc.1`；新增契约测试从运行中的 app.asar 读 `dsh/package.json`，校验插件版本与 engines 版本段，防止下次 DSH 升级再次静默失效。
- 验证：`node build.mjs`、`node --check client.js`、`node --test 'test/*.test.mjs'` 全绿；需重启 DSH 后确认 plugin manager 不再报 incompatible-version。
