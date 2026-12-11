/**
 * <details> 三明治解析器（保真红线：body 逐字节恒等）。
 *
 * 约定（见 task-1-brief）：
 * - 行扫描：`^<details[^>]*>$` 开、`^</details>\s*$` 闭（输入须已归一化为 \n 行尾，eol.ts 属 Task 2）。
 * - start/end 为 0 基行号，含两端。
 * - body 为两标签行之间全部行 join('\n')，逐字保留。
 * - summary 取 <summary> 行去掉标签后的文本，无则 ''。
 * - 不支持嵌套 details（嵌套视为数据异常，不做特判）。
 */

export interface DetailsBlock {
  start: number
  end: number
  openAttr: boolean
  summary: string
  body: string
}

const OPEN_RE = /^<details([^>]*)>$/
const CLOSE_RE = /^<\/details>\s*$/
const SUMMARY_RE = /^<summary[^>]*>(.*)<\/summary>\s*$/
// open 必须以独立属性 token 出现（与 openAttr 判定、strip 前置门共用同一约定）
const HAS_OPEN_ATTR_RE = /(^|\s)open(\s|$)/

function extractSummary(lines: string[]): string {
  for (const line of lines) {
    const m = line.match(SUMMARY_RE)
    if (m) return m[1]
  }
  return ''
}

export function findDetailsBlocks(src: string): DetailsBlock[] {
  const lines = src.split('\n')
  const blocks: DetailsBlock[] = []
  let i = 0
  while (i < lines.length) {
    const open = lines[i].match(OPEN_RE)
    if (!open) {
      i++
      continue
    }
    let j = i + 1
    while (j < lines.length && !CLOSE_RE.test(lines[j])) j++
    if (j >= lines.length) break // 未闭合：数据异常，忽略后续
    const bodyLines = lines.slice(i + 1, j)
    blocks.push({
      start: i,
      end: j,
      openAttr: HAS_OPEN_ATTR_RE.test(open[1]),
      summary: extractSummary(bodyLines),
      body: bodyLines.join('\n'),
    })
    i = j + 1
  }
  return blocks
}

export function stripOpenAttributes(src: string): string {
  const lines = src.split('\n')
  return lines
    .map((line) => {
      const m = line.match(OPEN_RE)
      if (!m) return line
      // 与 openAttr 判定同一边界：仅当 open 以独立属性出现时才重写这行，
      // 避免误删 data-open、data-type=open 等含 open 子串的属性
      if (!HAS_OPEN_ATTR_RE.test(m[1])) return line
      const rest = m[1].trim().split(/\s+/).filter((t) => t !== 'open').join(' ')
      return `<details${rest ? ` ${rest}` : ''}>`
    })
    .join('\n')
}
