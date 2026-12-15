import { describe, expect, it } from 'vitest'
import { nextDetailsOpenState, setAllDetailsOpen } from '../src/editor/preview'

/**
 * 读态「展开全部折叠块 / 收起全部」按钮的纯逻辑契约：
 * - GitHub 语义下 details 默认收起，一键切换是可达性兜底；
 * - 存在未展开的折叠块 → 下一步应全部展开；否则 → 全部收起。
 */
describe('折叠块批量展开/收起（读态 details 兜底）', () => {
  it('全部已展开 → 下一步状态为收起（false）', () => {
    expect(nextDetailsOpenState([{ open: true }, { open: true }])).toBe(false)
  })

  it('存在未展开 → 下一步状态为展开（true）', () => {
    expect(nextDetailsOpenState([{ open: true }, { open: false }])).toBe(true)
    expect(nextDetailsOpenState([{ open: false }])).toBe(true)
  })

  it('setAllDetailsOpen 把每个折叠块批量置为目标状态', () => {
    const items = [{ open: false }, { open: true }]
    setAllDetailsOpen(items, true)
    expect(items.every((d) => d.open)).toBe(true)
    setAllDetailsOpen(items, false)
    expect(items.every((d) => d.open)).toBe(false)
  })
})
