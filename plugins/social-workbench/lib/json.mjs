/**
 * 抖音响应里有 19 位 int64 作品 ID，`JSON.parse` 会把它舍入成不安全的 number。
 * Node 24 的 reviver 第三参 `context.source` 能取到原始文本，这里用它把超长整数
 * 还原成字符串；其余值保持原样。
 */
export function parseLossless(text) {
  if (typeof text !== 'string') throw new TypeError('parseLossless expects JSON text')
  return JSON.parse(text, (key, value, context) => {
    if (
      typeof value === 'number'
      && context !== undefined
      && typeof context.source === 'string'
      && /^-?\d{16,}$/.test(context.source)
    ) {
      return context.source
    }
    return value
  })
}
