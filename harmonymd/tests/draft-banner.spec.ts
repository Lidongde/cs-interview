import { describe, expect, it, vi } from 'vitest'

// main.ts 的 import 链（vditor/milkdown/@codemirror/view/@vue/runtime-dom）在模块
// 顶层就访问 document：如 @codemirror/view dist/index.js:14 读 documentElement.style、
// @vue/runtime-dom 顶层执行 doc.createElement("template")。node 测试环境没有 DOM，
// 用宽松 Proxy 桩顶住这些模块级求值；readyState 桩成 'loading' 使 main.ts 尾部的
// bootstrap() 只登记 DOMContentLoaded 监听、永不执行——因此本文件只测从 main.ts
// 导出的纯函数，不触发任何真实 UI 构建，也不需要 localStorage。
vi.hoisted(() => {
  const g = globalThis as unknown as { document?: unknown }

  function makeAnything(): any {
    const target: any = function () {}
    return new Proxy(target, {
      get(t: any, prop) {
        if (prop === 'then') return undefined
        if (prop === Symbol.toPrimitive) return () => ''
        if (!(prop in t)) t[prop] = makeAnything()
        return t[prop]
      },
      apply() {
        return makeAnything()
      },
      has() {
        return true
      },
    })
  }

  if (!g.document) {
    const doc: any = makeAnything()
    doc.readyState = 'loading'
    doc.documentElement = { style: {} }
    g.document = doc
  }
})

import { shouldShowDraftBanner } from '../src/main'

describe('shouldShowDraftBanner（Task 9 横幅判定）', () => {
  it('draft 为 null（无草稿）→ 不显示', () => {
    expect(shouldShowDraftBanner(null, 'remote content')).toBe(false)
  })

  it('draft 为空字符串 → 视同无草稿，不显示', () => {
    expect(shouldShowDraftBanner('', 'remote content')).toBe(false)
  })

  it('draft 与远端内容一致 → 不显示', () => {
    expect(shouldShowDraftBanner('same content', 'same content')).toBe(false)
  })

  it('draft 与远端内容不同 → 显示', () => {
    expect(shouldShowDraftBanner('local edits', 'remote content')).toBe(true)
  })

  it('仅尾部空白差异也算不同 → 显示', () => {
    expect(shouldShowDraftBanner('remote content ', 'remote content')).toBe(true)
  })
})
