import { normalizeEol } from './eol'

/**
 * 多重集合行差计数（仅用于推送摘要展示，不是 LCS patch diff）。
 *
 * 行切分规则：'' → 0 行；否则按 '\n' 切分，若末元素为 ''（即以 '\n' 结尾），
 * 恰好丢弃这一个"终止符产生的空元素"——末尾换行是终止符，不是内容行。
 * 故 'a\n' = 1 行，'a\n\n' = 2 行（第二行是真空行），'\n' = 1 行（空行）。
 *
 * 算法：两侧行内容构成多重集合（同一内容出现多次按计数算）；
 * 公共行数 = 按行内容取计数交集（每种内容 min(countBefore, countAfter) 之和）；
 * removed = before 总行数 − 公共行数；added = after 总行数 − 公共行数。
 * 顺序变化不计入（纯重排 = 0/0）。
 *
 * 比较前内部先 normalizeEol：本函数是 diff 边界，必须自带 CRLF 归一防线——
 * 否则任一调用方漏掉归一，远端 CRLF 文件与本地 LF 缓冲会让"每一行都不同"，
 * 摘要退化成假象级的"全文件重写"。normalizeEol 幂等，调用方再归一无副作用。
 */
export function countLineChanges(before: string, after: string): { added: number; removed: number } {
  const lines = (s: string): string[] => {
    if (s === '') return []
    const parts = s.split('\n')
    if (parts[parts.length - 1] === '') parts.pop() // 末尾换行是终止符，不是行
    return parts
  }
  const tally = (s: string): Map<string, number> => {
    const counts = new Map<string, number>()
    for (const line of lines(s)) counts.set(line, (counts.get(line) ?? 0) + 1)
    return counts
  }
  const beforeCounts = tally(normalizeEol(before))
  const afterCounts = tally(normalizeEol(after))
  let common = 0
  for (const [line, n] of beforeCounts) {
    const m = afterCounts.get(line)
    if (m !== undefined) common += Math.min(n, m)
  }
  const beforeTotal = [...beforeCounts.values()].reduce((a, b) => a + b, 0)
  const afterTotal = [...afterCounts.values()].reduce((a, b) => a + b, 0)
  return { added: afterTotal - common, removed: beforeTotal - common }
}
