import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { loadSettings, saveSettings, buildCommitMessage, type Settings } from '../src/state/settings'
import { draftKey, saveDraft, loadDraft, clearDraft, saveBackup } from '../src/state/drafts'

const DEFAULTS = {
  token: '',
  repo: '',
  branch: 'main',
  commitTemplate: 'docs: update {path} via HarmonyMD',
}

/** node 环境无 localStorage：用 Map 实现最小接口 */
function makeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k: string, v: string) => {
      map.set(k, v)
    },
    removeItem: (k: string) => {
      map.delete(k)
    },
  }
}

beforeEach(() => {
  vi.stubGlobal('localStorage', makeStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('loadSettings', () => {
  it('无存储值时返回默认值', () => {
    expect(loadSettings()).toEqual(DEFAULTS)
  })
  it('首次运行（无存储值）不产生 console.warn（缺设置不是损坏）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    loadSettings()
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })
  it('saveSettings → loadSettings 往返；原始存储键 harmonymd:settings、值 JSON.stringify(Settings)', () => {
    const s: Settings = { token: 'ghp_x', repo: 'owner/repo', branch: 'dev', commitTemplate: 'c: {path}' }
    saveSettings(s)
    expect(localStorage.getItem('harmonymd:settings')).toBe(JSON.stringify(s))
    expect(loadSettings()).toEqual(s)
  })
  it('字段级默认合并：仅存部分字段时其余回落默认', () => {
    vi.stubGlobal('localStorage', makeStorage({ 'harmonymd:settings': JSON.stringify({ token: 't1' }) }))
    expect(loadSettings()).toEqual({ ...DEFAULTS, token: 't1' })
  })
  it('字段级默认合并：非字符串字段值回落默认（null/数字不炸）', () => {
    vi.stubGlobal('localStorage', makeStorage({ 'harmonymd:settings': '{"token":"t1","repo":null,"branch":42}' }))
    expect(loadSettings()).toEqual({ ...DEFAULTS, token: 't1' })
  })
  it('坏 JSON 回落默认值 + console.warn，不抛错（避免启动即崩）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('localStorage', makeStorage({ 'harmonymd:settings': '{broken json' }))
    let result: Settings | undefined
    expect(() => {
      result = loadSettings()
    }).not.toThrow()
    expect(result).toEqual(DEFAULTS)
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
  it('M-R2：坏 JSON 的 console.warn 用固定文案且不携带 err（SyntaxError 消息会回显存储片段含 token 前缀）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('localStorage', makeStorage({ 'harmonymd:settings': '{"token":"sk-secret-prefix' }))
    loadSettings()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.length).toBe(1) // 只有一个参数：固定文案
    expect(String(warn.mock.calls[0]?.[0])).toBe('HarmonyMD: 设置存储内容不是合法 JSON，已回落默认值')
    warn.mockRestore()
  })
})

describe('buildCommitMessage', () => {
  it('默认模板替换 {path}', () => {
    expect(buildCommitMessage('docs: update {path} via HarmonyMD', 'a/b.md')).toBe(
      'docs: update a/b.md via HarmonyMD',
    )
  })
  it('replaceAll：多处 {path} 全部替换', () => {
    expect(buildCommitMessage('{path} 和 {path}', 'x.md')).toBe('x.md 和 x.md')
  })
})

describe('draftKey', () => {
  it('键形状 harmonymd:draft/{repo}/{branch}/{path}', () => {
    expect(draftKey('myrepo', 'main', 'docs/a.md')).toBe('harmonymd:draft/myrepo/main/docs/a.md')
  })
})

describe('draft 存取', () => {
  it('保存→读取往返，内容原文直存（非 JSON 包装）', () => {
    const k = draftKey('myrepo', 'main', 'docs/a.md')
    saveDraft(k, '# 标题\n\n正文')
    expect(localStorage.getItem(k)).toBe('# 标题\n\n正文')
    expect(loadDraft(k)).toBe('# 标题\n\n正文')
  })
  it('缺键返回 null', () => {
    expect(loadDraft(draftKey('none', 'x', 'y.md'))).toBeNull()
  })
  it('清除后返回 null', () => {
    const k = draftKey('myrepo', 'main', 'a.md')
    saveDraft(k, 'v')
    clearDraft(k)
    expect(loadDraft(k)).toBeNull()
  })
})

describe('saveBackup', () => {
  it('键形状 harmonymd:backup/{repo}/{branch}/{path}', () => {
    saveBackup('myrepo', 'main', 'docs/a.md', '内容', '2026-12-11T10:00:00.000Z')
    expect(localStorage.getItem('harmonymd:backup/myrepo/main/docs/a.md')).not.toBeNull()
  })
  it('值为 JSON {ts, content}', () => {
    saveBackup('myrepo', 'main', 'a.md', '正文', '2026-12-11T10:00:00.000Z')
    const raw = localStorage.getItem('harmonymd:backup/myrepo/main/a.md')
    expect(raw).not.toBeNull()
    expect(JSON.parse(raw as string)).toEqual({ ts: '2026-12-11T10:00:00.000Z', content: '正文' })
  })
})

describe('存储异常自然传播（T4-4，不吞错误）', () => {
  it('setItem 抛错时 saveSettings/saveDraft/saveBackup 原样抛出', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota exceeded')
      },
      removeItem: () => {},
    })
    const s: Settings = { token: '', repo: '', branch: 'main', commitTemplate: 'x' }
    expect(() => saveSettings(s)).toThrow('quota exceeded')
    expect(() => saveDraft('k', 'v')).toThrow('quota exceeded')
    expect(() => saveBackup('r', 'b', 'p.md', 'c', 'ts')).toThrow('quota exceeded')
  })
  it('getItem 抛错时 loadSettings/loadDraft 原样抛出', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('storage blocked')
      },
      setItem: () => {},
      removeItem: () => {},
    })
    expect(() => loadSettings()).toThrow('storage blocked')
    expect(() => loadDraft('k')).toThrow('storage blocked')
  })
})
