import { describe, expect, it } from 'vitest'
import { createRenderGate } from '../src/editor/render-gate'

/**
 * 挂载期互斥闸门（perf 修复：防连点放大）的纯逻辑契约：
 * - 同一时刻只允许一个渲染（preview/ir 挂载）在途；
 * - 在途时到达的新请求不并发堆叠，而是排队/覆盖为「待渲染项」（最新获胜）；
 * - 在途渲染结束后由 leave() 取走待渲染项立即接力。
 */
describe('createRenderGate（挂载期互斥闸门）', () => {
  it('空闲时 tryEnter 成功并进入 busy', () => {
    const gate = createRenderGate()
    expect(gate.busy).toBe(false)
    expect(gate.tryEnter()).toBe(true)
    expect(gate.busy).toBe(true)
  })

  it('在途时 tryEnter 失败（同一时刻只允许一个渲染）', () => {
    const gate = createRenderGate()
    gate.tryEnter()
    expect(gate.tryEnter()).toBe(false)
    expect(gate.busy).toBe(true)
  })

  it('在途时 queue 记录待渲染项；新请求覆盖旧请求（最新获胜）', () => {
    const gate = createRenderGate()
    gate.tryEnter()
    gate.queue('a.md')
    gate.queue('b.md')
    expect(gate.pendingPath).toBe('b.md')
  })

  it('leave：无排队项返回 null；有排队项返回之，且两者都复位 busy 并清空排队', () => {
    const gate = createRenderGate()
    gate.tryEnter()
    expect(gate.leave()).toBeNull()
    expect(gate.busy).toBe(false)
    expect(gate.pendingPath).toBeNull()

    gate.tryEnter()
    gate.queue('a.md')
    expect(gate.leave()).toBe('a.md')
    expect(gate.busy).toBe(false)
    expect(gate.pendingPath).toBeNull()
  })

  it('clearPending 丢弃排队项（如设置变更使路径失效）', () => {
    const gate = createRenderGate()
    gate.tryEnter()
    gate.queue('a.md')
    gate.clearPending()
    expect(gate.pendingPath).toBeNull()
    expect(gate.leave()).toBeNull()
    expect(gate.busy).toBe(false)
  })

  it('接力场景：leave 取走排队项后可立即重新 tryEnter', () => {
    const gate = createRenderGate()
    gate.tryEnter()
    gate.queue('b.md')
    const next = gate.leave()
    expect(next).toBe('b.md')
    expect(gate.tryEnter()).toBe(true)
    expect(gate.busy).toBe(true)
  })
})
