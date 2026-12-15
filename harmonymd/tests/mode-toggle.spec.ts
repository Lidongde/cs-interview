import './helpers/stub-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  app,
  planModeToggle,
  readDraftBannerContext,
  showDraftBannerIfAny,
  type ModeToggleInput,
} from '../src/main'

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

/**
 * I-1（perf follow-up）：read→edit 重挂成功后必须重新检查草稿横幅
 * （showDraftBannerIfAny——与打开文件成功后同一口径）。
 *
 * node 无真实 DOM：showDraftBanner 把 context 置位发生在 elements 守卫之前、
 * hideDraftBanner 清空同样如此，因此用 readDraftBannerContext() 是否非 null
 * 断言「横幅出现 / 未出现」。接线点（switchToEdit 成功分支）由浏览器冒烟复核。
 */
describe('read→edit 重挂后的草稿横幅检查（I-1）', () => {
  const store = new Map<string, string>()

  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (store.has(k) ? (store.get(k) as string) : null),
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => void store.clear(),
    })
    app.state.repo = 'myrepo'
    app.state.branch = 'main'
    app.state.path = 'docs/a.md'
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('read→edit 且存在与远端不同的草稿 → 横幅出现（context 置位）', () => {
    store.set('harmonymd:draft/myrepo/main/docs/a.md', '# 本地草稿内容')
    showDraftBannerIfAny('# 远端内容')
    const ctx = readDraftBannerContext()
    expect(ctx).not.toBeNull()
    expect((ctx as { key: string }).key).toBe('harmonymd:draft/myrepo/main/docs/a.md')
    expect((ctx as { remoteContent: string }).remoteContent).toBe('# 远端内容')
  })

  it('read→edit 且无草稿 → 横幅不出现', () => {
    showDraftBannerIfAny('# 远端内容')
    expect(readDraftBannerContext()).toBeNull()
  })

  it('read→edit 且草稿与远端一致 → 横幅不出现（不打扰）', () => {
    store.set('harmonymd:draft/myrepo/main/docs/a.md', '# 远端内容')
    showDraftBannerIfAny('# 远端内容')
    expect(readDraftBannerContext()).toBeNull()
  })
})
