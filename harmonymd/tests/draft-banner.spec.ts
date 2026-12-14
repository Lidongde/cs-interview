import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditorAdapter } from '../src/editor/adapter'
import { app, flushDraftSave, requestDraftSave, shouldShowDraftBanner } from '../src/main'

// main.ts 的 import 链（vditor/milkdown/@codemirror/view/@vue/runtime-dom）在模块
// 顶层就访问 document：如 @codemirror/view dist/index.js:14 读 documentElement.style、
// @vue/runtime-dom 顶层执行 doc.createElement("template")。node 测试环境没有 DOM，
// 用宽松 Proxy 桩顶住这些模块级求值；readyState 桩成 'loading' 使 main.ts 尾部的
// bootstrap() 只登记 DOMContentLoaded 监听、永不执行。注意：桩只保证模块可加载、
// 不模拟行为——本文件只测从 main.ts 导出的纯函数与草稿保存快照流程，
// localStorage 用 Map 桩、防抖用 fake timers，不依赖任何真实 UI。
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

  it('draft 为纯空白（非空字符串）→ 显示', () => {
    expect(shouldShowDraftBanner(' ', 'remote content')).toBe(true)
  })

  it('loadedContent 为空串且 draft 非空 → 显示', () => {
    expect(shouldShowDraftBanner('new file first draft', '')).toBe(true)
  })
})

describe('草稿保存快照流程（I-1/M-1：登记快照 → 适配器失效仍可落盘）', () => {
  const KEY_A = 'harmonymd:draft/repo-a/main/docs/a.md'
  const KEY_B = 'harmonymd:draft/repo-a/main/docs/b.md'
  let stored: Map<string, string>

  function makeAdapter(content: string): EditorAdapter {
    return { getMarkdown: () => content } as unknown as EditorAdapter
  }

  beforeEach(() => {
    stored = new Map()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (stored.has(k) ? (stored.get(k) as string) : null),
      setItem: (k: string, v: string) => void stored.set(k, String(v)),
      removeItem: (k: string) => void stored.delete(k),
      clear: () => void stored.clear(),
    })
    app.state.repo = 'repo-a'
    app.state.branch = 'main'
    app.state.path = 'docs/a.md'
    app.state.sha = ''
    app.state.loadedContent = 'remote'
    app.state.dirty = false
    app.state.mode = 'edit'
    app.adapter = null
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    app.adapter = null
  })

  it('登记请求 → 适配器被销毁 → 防抖到期仍写快照（I-1 丢写窗口补救）', () => {
    vi.useFakeTimers()
    app.adapter = makeAdapter('typed content')
    requestDraftSave()
    // 等价于 fetch 窗口内末次击键后 mountDocument 已 destroyAdapter()
    app.adapter = null
    vi.advanceTimersByTime(800)
    expect(stored.get(KEY_A)).toBe('typed content')
  })

  it('flush 在适配器失效后仍写登记时的快照，不读活动适配器、不串新文件键', () => {
    app.adapter = makeAdapter('typed content')
    requestDraftSave()
    // 模拟期间已切到文件 b（新适配器、新 path）
    app.adapter = makeAdapter('SHOULD-NOT-BE-READ')
    app.state.path = 'docs/b.md'
    flushDraftSave()
    expect(stored.get(KEY_A)).toBe('typed content')
    expect(stored.has(KEY_B)).toBe(false)
  })

  it('防抖迟到写入不串键：改 repo/path 后快照仍落在登记时的键（M-1）', () => {
    vi.useFakeTimers()
    app.adapter = makeAdapter('content of a')
    requestDraftSave()
    // 模拟期间改设置换了仓库与文件
    app.state.repo = 'repo-b'
    app.state.path = 'docs/b.md'
    vi.advanceTimersByTime(800)
    expect(stored.get(KEY_A)).toBe('content of a')
    expect(stored.has('harmonymd:draft/repo-b/main/docs/b.md')).toBe(false)
  })

  it('适配器缺失时不登记，flush 无请求可写', () => {
    app.adapter = null
    requestDraftSave()
    flushDraftSave()
    expect(stored.size).toBe(0)
  })
})
