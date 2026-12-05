/**
 * Host 半区：接管 DSH 会话标题生成，输出 `MMDD｜类型｜主题`。
 *
 * 与 DSH 的接触面只有五个服务：`sessionTitle`（注册 provider）、`llm`（辅助
 * 模型调用）、`sessions`（补跑已有会话）、`workspaceRegistry`（可选，读归档
 * 集合）、`dshHomePath`（可选，定位尝试记录）。不 import 任何 `@deepseek-ai/*`：
 * 从插件目录解析它们会 MODULE_NOT_FOUND，而服务调用不需要那些类型。所有形状
 * 假设由 test/contract.test.mjs 对照 DSH 源码校验。
 *
 * 失败即保留原名：provider 抛错会被 sessionTitle 服务吞掉并保留它自己落的
 * fallback 标题（首条消息截断），这正是规则书里「无法判断主题时保留原名」的
 * 落地点——DSH 的 provider 契约要求返回非空标题，没有第二种表达方式。
 *
 * 每次尝试的结局另写进 `<dsh home>/session-title-rule/attempts.jsonl`：服务只
 * 写一条不落盘的 warn，没有这份记录就无法把 fallback 归因到具体失败。
 */
import { ATTEMPT_FILE_SEGMENTS, attemptsPath, recordAttempt } from './src/attempt-log.js'
import {
  buildTitle,
  isEligibleSession,
  parseModelOutput,
  projectName,
  shanghaiMMDD,
} from './src/rule.js'
import { selectMessages, systemPrompt, userPrompt } from './src/prompt.js'

/** 插件导出的 name，只用于 fiber 诊断；行 id 与包名由 package.json 决定。 */
export const name = 'session-title-rule'

/** 硬依赖：缺任一个 apply 都不会执行（fiber 停在 PENDING，不报错）。 */
export const inject = ['sessionTitle', 'llm', 'sessions']

/** 记入标题来源的 provider 身份。 */
const PROVIDER_ID = 'session-title-rule'

/**
 * 自动生成节奏：只在首条用户消息后生成一次。
 *
 * `first-prompt` 的调度条件由服务决定——根会话、恰一条人工消息、且当前无标题
 * （session-title/src/index.ts:507-508），因此子会话天然不会被自动命名。
 */
const AUTOMATIC = 'first-prompt'

/** 主题汉字上限；配合 rule.js 的字节预算，保证整条标题不被服务静默截断。 */
const MAX_TOPIC_CHARS = 20

/**
 * 输出预算。
 *
 * 64 只够直接吐一行「类型｜主题」；模型先写一句解释时，64 会在解释中途以
 * `max-tokens` 结束，没有任何可解析文本，标题静默退回 fallback。256 给这类
 * 输出留出余量，成本相对标题调用可忽略。
 */
const MAX_OUTPUT_TOKENS = 256

/** 端到端超时，避免辅助调用拖住标题。 */
const TIMEOUT_MS = 30_000

/** 传输类失败的最大尝试次数（含首次）。语义失败不重试。 */
const MAX_ATTEMPTS = 2

/** 剩余时间不足这么多就放弃重试，避免标题拖出 `TIMEOUT_MS` 之外。 */
const MIN_RETRY_BUDGET_MS = 5_000

/** 错误文本落盘前的截断长度：够归因，又不把模型输出整段抄进日志。 */
const MAX_ERROR_CHARS = 200

/**
 * 注册唯一标题 provider，并给进程里已有的会话补跑一次。
 * @param ctx - 暴露 sessionTitle / llm / sessions 的上下文。
 */
export function apply(ctx) {
  // register() 的 disposer 建立在 sessionTitle 自己的 fiber 上；必须显式纳入
  // 本插件的 effect，否则插件停用后 provider 仍然占着槽位。
  ctx.effect(
    () => ctx.sessionTitle.register({
      id: PROVIDER_ID,
      automatic: AUTOMATIC,
      generate: request => generateAndRecord(ctx, request),
    }),
    'session-title-rule: register provider',
  )
  backfill(ctx)
}

/**
 * 为一条会话生成规则标题。
 * @param ctx - 暴露 llm 的上下文。
 * @param request - 服务给出的会话、消息快照、路由与取消信号。
 * @returns 标题、来源消息 seq，以及实际使用的模型路由。
 */
async function generateTitle(ctx, request) {
  const { session, messages, route } = request
  const header = session.header
  if (!isEligibleSession(header)) throw titleFailure('ineligible', '非主对话，保留原名')
  if (route === undefined) throw titleFailure('no-route', '会话还没有模型路由，保留原名')
  if (messages.length === 0) throw titleFailure('no-messages', '没有可提炼的用户消息，保留原名')

  const mmdd = shanghaiMMDD(header.createdAt)
  if (mmdd === undefined) throw titleFailure('no-created-at', '会话创建时间不可用，保留原名')

  // 输入有 4096 字节预算；messageSeqs 只报实际进入 prompt 的消息。
  const selected = selectMessages(messages)
  if (selected.length === 0) throw titleFailure('empty-input', '消息超出输入预算且无法裁出可用前缀，保留原名')

  const text = await callModel(ctx, request, {
    system: systemPrompt({
      maxTopicChars: MAX_TOPIC_CHARS,
      project: projectName(header.cwd),
    }),
    user: userPrompt({ messages: selected }),
  })

  const parsed = parseModelOutput(text)
  if (parsed.kind === 'keep') throw titleFailure('keep', '模型判断不出主题（KEEP），保留原名')
  if (parsed.kind === 'invalid') throw titleFailure('invalid', `模型输出不合规：${parsed.reason}`)

  const title = buildTitle(mmdd, parsed.type, parsed.topic)
  if (title === undefined) throw titleFailure('empty-topic', '主题被裁空，保留原名')

  return { title, messageSeqs: selected.map(message => message.seq), model: route }
}

/**
 * 生成标题，并把这次尝试的结局写进 attempts.jsonl。
 *
 * 失败照常抛出：fallback 由服务自己落，本插件不接管兜底；记录写盘失败也只
 * 降级成一条 warn，不让日志故障再制造一次失败。
 * @param ctx - 插件上下文。
 * @param request - 服务给出的生成请求。
 * @returns 生成结果。
 */
async function generateAndRecord(ctx, request) {
  const startedAt = Date.now()
  try {
    const result = await generateTitle(ctx, request)
    writeAttempt(ctx, request, { outcome: 'ok', elapsedMs: Date.now() - startedAt })
    return result
  } catch (error) {
    writeAttempt(ctx, request, {
      outcome: error?.titleCode ?? 'error',
      elapsedMs: Date.now() - startedAt,
      error: String(error?.message ?? error).slice(0, MAX_ERROR_CHARS),
      ...error?.finishKind === undefined ? {} : { finishKind: error.finishKind },
    })
    throw error
  }
}

/**
 * 追加一条尝试记录，附带会话与路由；写盘失败只告警。
 * @param ctx - 提供 logger 与可选 dshHomePath 的上下文。
 * @param request - 生成请求。
 * @param fields - outcome / elapsedMs / error / finishKind。
 */
function writeAttempt(ctx, request, fields) {
  // 记录链路本身也包在 try 里：成功后写盘失败不得把已经生成的标题变成 fallback，
  // 失败后写盘失败也不得覆盖原始错误（那正是最需要归因的边界）。
  try {
    const failure = recordAttempt({
      ts: new Date().toISOString(),
      sessionId: request.session?.id,
      ...request.route === undefined ? {} : {
        provider: request.route.provider,
        model: request.route.model,
      },
      ...fields,
    }, attemptsFile(ctx))
    if (failure !== undefined) {
      ctx.logger.warn(`session-title-rule: 尝试记录写入失败：${String(failure)}`)
    }
  } catch {
    // 记录是尽力而为的旁路，任何异常都不改变标题生成的结果。
  }
}

/**
 * 尝试记录的落盘路径。
 *
 * 优先走 app-boot 提供的 `dshHomePath` 服务，取不到时退回 `$DSH_HOME` / `~/.dsh`。
 * @param ctx - 插件上下文。
 * @returns 记录文件的绝对路径。
 */
function attemptsFile(ctx) {
  const home = ctx.get('dshHomePath')
  return typeof home === 'function' ? home(...ATTEMPT_FILE_SEGMENTS) : attemptsPath()
}

/**
 * 带机器可判定分类的失败。`titleCode` 决定 attempts.jsonl 里的 outcome 与是否重试。
 * @param titleCode - 失败类别。
 * @param message - 给人看的原因。
 * @param options - 可选的 `finishKind` 与原始 `cause`。
 * @returns 抛给 sessionTitle 服务的错误。
 */
function titleFailure(titleCode, message, options = {}) {
  const error = new Error(message, options.cause === undefined ? undefined : { cause: options.cause })
  error.titleCode = titleCode
  if (options.finishKind !== undefined) error.finishKind = options.finishKind
  return error
}

/**
 * 发起一次辅助模型调用并拼回文本。
 *
 * 三处关键点：
 * - **显式选最低 reasoning 档**。省略 `reasoningEffort` 时适配器会落到连接
 *   默认值（可能是 high/max），推理 token 先吃光几十 token 的输出预算，流会以
 *   `finish: max-tokens` 结束而没有任何文本。内置标题 provider 同样取
 *   `efforts[0]`（"least supported reasoning effort"）。
 * - **用 `prepareCall` 而不是 `stream`**。它把能力解析与派发绑定到同一次适配器
 *   注册上；`prepared.config` 是补齐默认值后的最终配置，`prepared.stream`
 *   要求调用方传入的 call-config 字段与它逐字段一致。
 * - **传输类失败重试一次**：只有 `stream-error` / `timeout` 重试，总时限仍是
 *   `TIMEOUT_MS`，剩余预算不足 `MIN_RETRY_BUDGET_MS` 时放弃。
 * 消息用无身份的 `RequestUserInput`（`{ role, content }`）：辅助调用不落会话
 * 日志，不需要伪造 Message id 与 source kind。
 * @param ctx - 暴露 llm 的上下文。
 * @param request - 提供路由、会话 id 与取消信号。
 * @param prompts - system 与 user 文本。
 * @returns 模型输出的原始文本。
 */
async function callModel(ctx, request, prompts) {
  const startedAt = Date.now()
  const deadline = AbortSignal.timeout(TIMEOUT_MS)
  const signal = AbortSignal.any([request.signal, deadline])
  const route = { provider: request.route.provider, model: request.route.model }
  const reasoningEffort = await leastReasoningEffort(ctx, route, signal)
  const prepared = await ctx.llm.prepareCall({
    ...route,
    maxTokens: MAX_OUTPUT_TOKENS,
    ...reasoningEffort === undefined ? {} : { reasoningEffort },
  }, signal)

  let last
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      return await streamTitle(prepared, request, prompts, signal)
    } catch (error) {
      last = error
      if (!retryable(error) || attempt === MAX_ATTEMPTS) break
      if (deadline.aborted || request.signal.aborted) break
      if (Date.now() - startedAt > TIMEOUT_MS - MIN_RETRY_BUDGET_MS) break
    }
  }
  throw last
}

/**
 * 拉取一次标题流并拼回文本。
 * @param prepared - `prepareCall` 的结果，含已补齐默认值的 config。
 * @param request - 提供会话 id 与取消信号。
 * @param prompts - system 与 user 文本。
 * @param signal - 本次调用的取消信号（含超时）。
 * @returns 模型输出的原始文本。
 */
async function streamTitle(prepared, request, prompts, signal) {
  let text = ''
  let finish
  try {
    for await (const chunk of prepared.stream({
      ...prepared.config,
      messages: [{
        role: 'user',
        content: [{ type: 'text', text: prompts.user }],
      }],
      system: prompts.system,
      sessionId: request.session.id,
      purpose: 'session-title',
      signal,
    })) {
      if (chunk.type === 'text-delta') text += chunk.text
      else if (chunk.type === 'finish') finish = chunk.reason
    }
  } catch (error) {
    throw streamFailure(error, request, signal)
  }
  if (finish === undefined) throw titleFailure('stream-error', '模型流没有终止帧')
  if (finish.kind !== 'stop') {
    const detail = finish.kind === 'error' || finish.kind === 'aborted' ? `：${finish.failure.message}` : ''
    throw titleFailure(
      finishCodeOf(finish.kind),
      `模型未正常结束（${finish.kind}）${detail}`,
      { finishKind: finish.kind },
    )
  }
  return text
}

/**
 * 终止帧到失败类别的映射。
 *
 * 只有异常从流里抛出来才算传输失败（可重试）；终止帧是模型/提供方的答复：
 * `aborted` 是取消，`error` 是永久错误（如额度不足），`max-tokens` 是输出被截断，
 * 三种都不该重试。
 * @param kind - `finish.reason.kind`。
 * @returns 写进 attempts.jsonl 的 titleCode。
 */
function finishCodeOf(kind) {
  if (kind === 'max-tokens') return 'max-tokens'
  if (kind === 'aborted') return 'aborted'
  return 'provider-error'
}

/**
 * 把流里抛出的错误归一成带 `titleCode` 的失败。
 *
 * 先看取消信号：`request.signal` 被取消说明服务已作废这次生成，不是模型的问题，
 * 归到 `aborted` 且不重试；超时则由本次调用的 deadline 判定。
 * @param error - 适配器或流抛出的原始错误。
 * @param request - 生成请求。
 * @param signal - 本次调用的取消信号（含超时）。
 * @returns 归一后的失败。
 */
function streamFailure(error, request, signal) {
  if (request.signal.aborted) return titleFailure('aborted', '标题生成被服务取消', { cause: error })
  if (signal.aborted) return titleFailure('timeout', `模型调用超时（${TIMEOUT_MS}ms）`, { cause: error })
  const code = typeof error?.code === 'string' ? error.code : undefined
  if (code === 'TIMEOUT') return titleFailure('timeout', `模型流空闲超时：${String(error.message)}`, { cause: error })
  return titleFailure('stream-error', `模型调用失败：${String(error?.message ?? error)}`, { cause: error })
}

/**
 * 是否值得重试。
 *
 * 只有传输类失败重试；`keep` / `invalid` 是模型对同一输入的判断，重试只会
 * 再烧一次同样的 token。
 * @param error - 归一后的失败。
 * @returns 是否重试。
 */
function retryable(error) {
  return error?.titleCode === 'stream-error' || error?.titleCode === 'timeout'
}

/**
 * 查询模型暴露的推理强度，取适配器偏好顺序的第一档（最低）。
 *
 * 查询失败、或模型/适配器不提供推理能力时返回 undefined，交给适配器的默认值；
 * 这条降级路径保证旧版本运行时（没有 `resolveModelInfo`）不会因此报错。
 * @param ctx - 暴露 llm 的上下文。
 * @param route - 会话已记录的主请求路由。
 * @param signal - 取消信号。
 * @returns 最低的 reasoning effort id，或 undefined。
 */
async function leastReasoningEffort(ctx, route, signal) {
  try {
    const info = await ctx.llm.resolveModelInfo(route.provider, route.model, signal)
    return info?.reasoning?.efforts?.[0]?.id
  } catch {
    return undefined
  }
}

/**
 * 给进程里已有的活跃会话补跑一次命名。
 *
 * 存在的理由：`first-prompt` 只在首条消息那一刻调度，历史会话的消息早就过去了，
 * 只有显式 `refresh()` 才能补上。
 *
 * 跳过三类会话，顺序即优先级：
 * 1. 非主对话——子会话与 subagent 一律不动；
 * 2. 已归档；
 * 3. 已经有标题且不该被覆盖的：用户显式改名（`user`），以及**本插件此前已命名**
 *    的（`provider` 且 provider id 是自己）。后者不可省：补跑每次插件加载都会执行，
 *    不认自己的成果就会在每次启动时重跑模型，标题还会随模型输出漂移。
 *    `fallback` 与本插件之外来源的标题仍要补——那正是要用规则标题替换的对象。
 * @param ctx - 暴露 sessions / sessionTitle / workspaceRegistry 的上下文。
 */
function backfill(ctx) {
  const archived = archivedSessionIds(ctx)
  for (const session of ctx.sessions.list()) {
    if (!isEligibleSession(session.header)) continue
    if (archived.has(session.id)) continue
    const source = ctx.sessionTitle.get(session)?.source
    if (source?.kind === 'user') continue
    if (source?.kind === 'provider' && source.provider === PROVIDER_ID) continue
    void ctx.sessionTitle.refresh(session).catch(error => {
      ctx.logger.warn(`session-title-rule: 会话 ${session.id} 未命名：${String(error)}`)
    })
  }
}

/**
 * 读已归档会话的 id 集合。
 *
 * `workspaceRegistry` 是可选服务；它的 `archivedSessionIds` 是 getter，state 尚未
 * 加载时会抛错。补跑是尽力而为，两种情况都按"没有归档"处理。
 * @param ctx - 上下文。
 * @returns 已归档会话 id 集合。
 */
function archivedSessionIds(ctx) {
  const registry = ctx.get('workspaceRegistry')
  if (registry === undefined) return new Set()
  try {
    const ids = registry.archivedSessionIds
    return new Set(Array.isArray(ids) ? ids : [])
  } catch {
    return new Set()
  }
}
