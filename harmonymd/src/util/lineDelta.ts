/**
 * 多重集合行差计数（仅用于推送摘要展示，不是 LCS patch diff）。
 *
 * 算法：两侧各自 split('\n') 得到行的多重集合（同一内容出现多次按计数算）；
 * 公共行数 = 按行内容取计数交集（每种内容 min(countBefore, countAfter) 之和）；
 * removed = before 总行数 − 公共行数；added = after 总行数 − 公共行数。
 * 因此顺序变化算 0（纯重排 = 0/0）。
 */
export function countLineChanges(before: string, after: string): { added: number; removed: number } {
  const tally = (s: string): Map<string, number> => {
    const counts = new Map<string, number>()
    for (const line of s.split('\n')) counts.set(line, (counts.get(line) ?? 0) + 1)
    return counts
  }
  const beforeCounts = tally(before)
  const afterCounts = tally(after)
  let common = 0
  for (const [line, n] of beforeCounts) {
    const m = afterCounts.get(line)
    if (m !== undefined) common += Math.min(n, m)
  }
  const beforeTotal = [...beforeCounts.values()].reduce((a, b) => a + b, 0)
  const afterTotal = [...afterCounts.values()].reduce((a, b) => a + b, 0)
  return { added: afterTotal - common, removed: beforeTotal - common }
}
