import './helpers/stub-dom'
import { describe, it, expect } from 'vitest'
import { planModeToggle, type ModeToggleInput } from '../src/main'

/**
 * 修复 1（读态静态 preview）的 read/edit 切换口径，node 可测纯函数：
 * - 无文档 / 切换进行中 / 同态重复点击 → 不允许；
 * - read→edit：允许，不 flush 草稿（编辑态重挂 ir 后另跑草稿横幅检查）；
 * - edit→read 且 dirty：允许，同步 flush 草稿 + 提示「未推送修改已存草稿」；
 * - edit→read 且干净：允许，无 flush 无提示。
 */
describe('planModeToggle', () => {
  const base: ModeToggleInput = {
    mode: 'read',
    next: 'edit',
    hasDocument: true,
    dirty: false,
    transitioning: false,
  }

  it('无活动文档：不允许切换', () => {
    const plan = planModeToggle({ ...base, hasDocument: false })
    expect(plan.allow).toBe(false)
    expect(plan.flushDraft).toBe(false)
  })

  it('切换进行中：忽略重复触发（防连点）', () => {
    const plan = planModeToggle({ ...base, transitioning: true })
    expect(plan.allow).toBe(false)
  })

  it('同态重复点击：no-op', () => {
    expect(planModeToggle({ ...base, next: 'read', mode: 'read' }).allow).toBe(false)
    expect(planModeToggle({ ...base, next: 'edit', mode: 'edit' }).allow).toBe(false)
  })

  it('read→edit：允许，不 flush 草稿（读态没有可编辑内容）', () => {
    const plan = planModeToggle(base)
    expect(plan).toEqual({ allow: true, flushDraft: false, toastDraftSaved: false })
  })

  it('edit→read 且 dirty：允许，同步 flush 草稿并提示已存草稿', () => {
    const plan = planModeToggle({ ...base, mode: 'edit', next: 'read', dirty: true })
    expect(plan).toEqual({ allow: true, flushDraft: true, toastDraftSaved: true })
  })

  it('edit→read 且干净：允许，不 flush 不提示', () => {
    const plan = planModeToggle({ ...base, mode: 'edit', next: 'read', dirty: false })
    expect(plan).toEqual({ allow: true, flushDraft: false, toastDraftSaved: false })
  })
})
