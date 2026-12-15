import './helpers/stub-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  mountStaticPreview,
  nextDetailsOpenState,
  PREVIEW_TIMEOUT_MS,
  setAllDetailsOpen,
} from '../src/editor/preview'

/** vi.mock 工厂与测试体之间的共享句柄（hoisted） */
const previewState = vi.hoisted(() => ({
  lastOpts: null as null | { after?: () => void },
  resolvePipeline: null as null | (() => void),
  rejectPipeline: null as null | ((err: unknown) => void),
}))

// mock 掉 vditor 默认导出：preview() 捕获 opts 并返回手动控制的管线 Promise，
// 用于验证 mountStaticPreview 的超时兜底与 settled 单闸（评审第 6 点测试缺口）
vi.mock('vditor', () => {
  const Vditor = class {
    static preview(
      _host: unknown,
      _markdown: string,
      opts: { after?: () => void },
    ): Promise<void> {
      previewState.lastOpts = opts
      return new Promise<void>((resolve, reject) => {
        previewState.resolvePipeline = resolve
        previewState.rejectPipeline = reject
      })
    }
  }
  return { default: Vditor }
})

function newContainer(): HTMLElement {
  return document.createElement('div') as unknown as HTMLElement
}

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

/**
 * mountStaticPreview 30s 超时兜底（perf 必做 2 / 评审第 6 点测试缺口）：
 * - Vditor.preview 管线永不 settle → 定时器到点 reject（调用方 toast「渲染失败」）；
 * - settled 单闸：超时后迟到的 after()/pipeline resolve 不得翻转结果；
 * - settle 即 clearTimeout，无悬挂定时器（fake timers 下 getTimerCount 计数）。
 */
describe('mountStaticPreview 30s 超时兜底', () => {
  beforeEach(() => {
    previewState.lastOpts = null
    previewState.resolvePipeline = null
    previewState.rejectPipeline = null
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('管线永不 settle → PREVIEW_TIMEOUT_MS 后 reject，且无悬挂定时器', async () => {
    const p = mountStaticPreview(newContainer(), '# x')
    const expectation = expect(p).rejects.toThrow(`渲染超时（${PREVIEW_TIMEOUT_MS / 1000}s）`)
    vi.advanceTimersByTime(PREVIEW_TIMEOUT_MS)
    await expectation
    expect(vi.getTimerCount()).toBe(0)
  })

  it('超时后迟到的成功信号（after / pipeline resolve）不得抛错或翻转失败态', async () => {
    const p = mountStaticPreview(newContainer(), '# x')
    const expectation = expect(p).rejects.toThrow('渲染超时')
    vi.advanceTimersByTime(PREVIEW_TIMEOUT_MS)
    await expectation
    // settled 单闸：两个迟到成功信号都必须是 no-op
    expect(() => previewState.lastOpts?.after?.()).not.toThrow()
    expect(() => previewState.resolvePipeline?.()).not.toThrow()
    // flush 微任务：若单闸失效导致二次 settle，此处会暴露为 unhandled rejection
    await Promise.resolve()
    await Promise.resolve()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('正常路径（after 回调先到）→ resolve 且无悬挂定时器', async () => {
    const p = mountStaticPreview(newContainer(), '# x')
    previewState.lastOpts?.after?.()
    await expect(p).resolves.toBeUndefined()
    expect(vi.getTimerCount()).toBe(0)
  })
})
