/**
 * 纯逻辑：日期换算、模型输出解析、UTF-8 字节预算、会话资格判定。
 *
 * 刻意不 import 任何 `@deepseek-ai/*`：实测从插件目录出发
 * `require.resolve('@deepseek-ai/dsh-llm')` 返回 MODULE_NOT_FOUND，
 * 所以与 DSH 的全部接触面收缩到 index.js 里的 `ctx` 服务调用。
 * 形状假设由 test/contract.test.mjs 对照 DSH 源码逐个校验。
 */

/** 类型枚举，八选一。顺序即规则书里的顺序，提示词直接复用。 */
export const TITLE_TYPES = ['功能', '设计', '修复', '优化', '发布', '探索', '文档', '研究']

/** 命名格式的分隔符：全角竖线。 */
export const SEPARATOR = '｜'

/**
 * 标题的 UTF-8 字节上限。
 *
 * 对应 profile 中 `session-title` 服务的 `maxTitleBytes`（当前 80）。服务对
 * 超长标题是**静默截断**，不报错，所以必须由本插件先裁到预算内。
 */
export const MAX_TITLE_BYTES = 80

/** Asia/Shanghai 相对 UTC 的固定偏移；中国自 1991 年起无夏令时。 */
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000

/**
 * 把毫秒时间戳换算成 Asia/Shanghai 的 `MMDD`。
 *
 * 做法是加固定偏移后只取 UTC 字段，因此结果与运行机器的本地时区无关。
 * @param createdAtMs - 会话创建时间的毫秒时间戳（`session.header.createdAt`）。
 * @returns 四字符 `MMDD`；时间戳非法时返回 `undefined`。
 */
export function shanghaiMMDD(createdAtMs) {
  if (!Number.isFinite(createdAtMs)) return undefined
  const shifted = new Date(createdAtMs + SHANGHAI_OFFSET_MS)
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0')
  const day = String(shifted.getUTCDate()).padStart(2, '0')
  return `${month}${day}`
}

/**
 * 取工作目录的末段作为项目名——主题不应重复它。
 * @param cwd - 会话的绝对工作目录，可为空。
 * @returns 项目名；无法判定时返回 `undefined`。
 */
export function projectName(cwd) {
  if (typeof cwd !== 'string') return undefined
  const trimmed = cwd.replace(/[/\\]+$/, '')
  if (trimmed.length === 0) return undefined
  const segment = trimmed.split(/[/\\]/).pop()
  return segment === undefined || segment.length === 0 ? undefined : segment
}

/**
 * UTF-8 字节数。
 * @param text - 任意文本。
 * @returns 编码后的字节数。
 */
export function utf8Bytes(text) {
  return Buffer.byteLength(text, 'utf8')
}

/**
 * 按 UTF-8 字节预算裁剪，且不劈开码点。
 * @param text - 待裁剪文本。
 * @param maxBytes - 正整数字节预算。
 * @returns 预算内最长的码点前缀。
 */
export function truncateUtf8(text, maxBytes) {
  if (utf8Bytes(text) <= maxBytes) return text
  let used = 0
  let output = ''
  for (const character of text) {
    const bytes = utf8Bytes(character)
    if (used + bytes > maxBytes) break
    output += character
    used += bytes
  }
  return output
}

/**
 * 按命名格式组装标题，并把主题裁进服务接受的字节预算内。
 * @param mmdd - 四字符 `MMDD`。
 * @param type - 已校验的八类之一。
 * @param topic - 模型给出的主题原文。
 * @returns 完整标题；主题被裁空时返回 `undefined`。
 */
export function buildTitle(mmdd, type, topic) {
  const prefix = `${mmdd}${SEPARATOR}${type}${SEPARATOR}`
  const budget = MAX_TITLE_BYTES - utf8Bytes(prefix)
  if (budget <= 0) return undefined
  const trimmed = truncateUtf8(topic.trim(), budget).trimEnd()
  if (trimmed.length === 0) return undefined
  return `${prefix}${trimmed}`
}

/** 模型输出里表示"判断不出主题"的哨兵值。 */
const KEEP_SENTINEL = 'KEEP'

/** 括注后缀（如「功能（新增页面）」）在类型判定前先剥掉。 */
const PARENTHETICAL_SUFFIX = /[（(][^）)]*[）)]?\s*$/u

/** 行首的列表标记：`- `、`* `、`1. `、`1、`、`1) `。 */
const LIST_MARKER = /^(?:[-*•]\s+|\d+[.、)]\s*)/u

/** 成对的包裹符号；只剥首尾同款的一对，避免吃掉主题里的单个引号。 */
const WRAPPING_PAIRS = [
  ['**', '**'],
  ['__', '__'],
  ['`', '`'],
  ['“', '”'],
  ['‘', '’'],
  ['"', '"'],
  ["'", "'"],
  ['*', '*'],
  ['_', '_'],
]

/** 主题前的标签（模型偶尔写成「主题：xxx」）。 */
const TOPIC_LABEL = /^主题[：:]\s*/u

/** 主题末尾的句读，标题里不需要。 */
const TOPIC_TAIL = /[。；;]\s*$/u

/**
 * 解析模型返回的文本。
 *
 * 做法是**逐行**找第一条能解析成「类型｜主题」或 `KEEP` 的行：模型先写一句
 * 解释、再接标题属于常见输出，只看第一行会把这类回答整体判成 invalid。
 * 宽容之处都不引入猜测——剥行首列表标记与包裹符号、剥类型后的括注、丢掉
 * 模型自带的 `MMDD`，类型仍必须精确命中八类之一。
 * @param raw - 模型输出的原始文本。
 * @returns `{kind:'title'|'keep'|'invalid'}` 三态判别结果。
 */
export function parseModelOutput(raw) {
  if (typeof raw !== 'string') return { kind: 'invalid', reason: '模型输出不是文本' }
  const lines = raw
    .split('\n')
    .map(line => normalizeLine(line))
    .filter(line => line.length > 0)
  if (lines.length === 0) return { kind: 'invalid', reason: '模型输出为空' }

  let reason = '缺少类型或主题'
  for (const line of lines) {
    const parsed = parseLine(line)
    if (parsed.kind !== 'invalid') return parsed
    reason = parsed.reason
  }
  return { kind: 'invalid', reason }
}

/**
 * 剥掉行首列表标记与包裹整行的强调/引号。
 * @param line - 一行原始输出。
 * @returns 归一后的行。
 */
function normalizeLine(line) {
  return stripWrapping(line.trim().replace(LIST_MARKER, '').trim())
}

/**
 * 剥掉首尾同款的包裹符号。
 * @param text - 已去掉行首列表标记的行。
 * @returns 归一后的行；`功能｜新增 "复制链接"` 不算包裹，保持原样。
 */
function stripWrapping(text) {
  for (const [open, close] of WRAPPING_PAIRS) {
    if (text.length > open.length + close.length && text.startsWith(open) && text.endsWith(close)) {
      return text.slice(open.length, text.length - close.length).trim()
    }
  }
  return text
}

/**
 * 解析一行归一后的输出。
 * @param line - 非空行。
 * @returns 三态判别结果。
 */
function parseLine(line) {
  if (line.toUpperCase() === KEEP_SENTINEL) return { kind: 'keep' }

  const parts = line.split(/[｜|]/u).map(part => part.trim())
  // 模型有时会把日期一起输出；日期由插件自己算，这里丢掉它而不是采信。
  if (parts.length >= 3 && /^\d{4}$/u.test(parts[0])) parts.shift()
  if (parts.length < 2) return { kind: 'invalid', reason: '缺少类型或主题' }

  const type = titleTypeOf(parts[0])
  if (type === undefined) return { kind: 'invalid', reason: `类型不在八类之内：${parts[0]}` }

  const topic = parts.slice(1).join(SEPARATOR).trim()
    .replace(TOPIC_LABEL, '')
    .replace(TOPIC_TAIL, '')
    .trim()
  if (topic.length === 0) return { kind: 'invalid', reason: '主题为空' }
  return { kind: 'title', type, topic }
}

/**
 * 从第一个字段里取类型。
 *
 * 先精确匹配；再容忍「标签 + 冒号」这种明确前缀（如「结论：探索」）。不按结尾
 * 猜类型：那会把「不是修复」「非探索」也判成合法类型。
 * @param field - 分隔符前的第一段。
 * @returns 类型；不命中时返回 undefined。
 */
function titleTypeOf(field) {
  const text = field.replace(PARENTHETICAL_SUFFIX, '').trim()
  if (TITLE_TYPES.includes(text)) return text
  const labelled = text.replace(/^[^：:]{1,4}[：:]\s*/u, '').trim()
  return TITLE_TYPES.includes(labelled) ? labelled : undefined
}

/**
 * 会话是否应当由本插件命名。
 *
 * 只放行主对话：子会话（有 `parentSession`）与 subagent 会话一律不动。
 * @param header - `session.header`。
 * @returns 是否放行。
 */
export function isEligibleSession(header) {
  if (header === null || typeof header !== 'object') return false
  if (header.parentSession !== undefined) return false
  if (header.origin === 'subagent') return false
  return true
}
