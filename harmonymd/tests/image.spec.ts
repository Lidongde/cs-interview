import './helpers/stub-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditorAdapter } from '../src/editor/adapter'
import { arrayBufferToBase64 } from '../src/api/github'
import { app, dirAssetsPath, sanitizeImageName, uploadImageFiles } from '../src/main'

// Task 12 图片上传入库。stub-dom 说明见 tests/helpers/stub-dom.ts。
// 编排用例沿 conflict.spec 的 mock fetch 基建：只测「PUT 目标 / 内容 / sha 省略 /
// message / insertAtCursor」，paste/drop 监听接线以代码审查为准（stub DOM 不派发事件）。

const TOKEN = 'test-token'
const REPO = 'owner/name'
const BRANCH = 'main'
const PATH = 'docs/a.md'
/** PNG magic 8 字节：含 >0x7F 字节，验证二进制不被 UTF-8 误编码 */
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const IMAGE_MESSAGE = 'docs: add image via HarmonyMD'
/** 固定 Date.now（vi.setSystemTime），文件名时间戳可精确断言 */
const FIXED_NOW = 1734163200000

type Call = { url: string; init: Record<string, any> }
let calls: Call[] = []
let stored: Map<string, string>

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function stubImageFetch(status = 200): void {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: any, init: any) => {
      calls.push({ url: String(url), init: init ?? {} })
      if (status !== 200) return jsonResponse({ message: 'boom' }, status)
      return jsonResponse({
        content: { sha: 'f'.repeat(40), html_url: 'https://example.com/img' },
        commit: { sha: 'd'.repeat(40) },
      })
    }),
  )
}

function primeState(): void {
  app.state.repo = REPO
  app.state.branch = BRANCH
  app.state.path = PATH
  app.state.sha = 'a'.repeat(40)
  app.state.loadedContent = '# doc\n'
  app.state.dirty = false
  app.state.mode = 'edit'
  app.settings = { ...app.settings, token: TOKEN, repo: REPO, branch: BRANCH }
}

function pngFile(name: string): File {
  return new File([new Uint8Array(PNG_MAGIC)], name, { type: 'image/png' })
}

beforeEach(() => {
  stored = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (stored.has(k) ? (stored.get(k) as string) : null),
    setItem: (k: string, v: string) => void stored.set(k, String(v)),
    removeItem: (k: string) => void stored.delete(k),
    clear: () => void stored.clear(),
  })
  primeState()
  vi.setSystemTime(FIXED_NOW)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('arrayBufferToBase64（二进制 → 裸 base64）', () => {
  it('ASCII 已知向量：Hello → SGVsbG8=', () => {
    const buf = new Uint8Array([0x48, 0x65, 0x6c, 0x6c, 0x6f]).buffer
    expect(arrayBufferToBase64(buf)).toBe('SGVsbG8=')
  })

  it('含 >0x7F 字节的向量不被 UTF-8 误编码（PNG magic）', () => {
    const buf = new Uint8Array(PNG_MAGIC).buffer
    expect(arrayBufferToBase64(buf)).toBe('iVBORw0KGgo=')
  })

  it('1MB 随机字节分块往返一致', () => {
    const bytes = new Uint8Array(1024 * 1024)
    let seed = 42
    for (let i = 0; i < bytes.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      bytes[i] = seed & 0xff
    }
    const b64 = arrayBufferToBase64(bytes.buffer)
    const decoded = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    expect(decoded.length).toBe(bytes.length)
    let same = true
    for (let i = 0; i < bytes.length; i++) {
      if (decoded[i] !== bytes[i]) {
        same = false
        break
      }
    }
    expect(same).toBe(true)
  })
})

describe('sanitizeImageName / dirAssetsPath（纯函数边界）', () => {
  it('中文与空格非法字符 → -，扩展名保留', () => {
    expect(sanitizeImageName('截图 2024.png')).toBe('截图-2024.png')
  })

  it('多重扩展名整段保留', () => {
    expect(sanitizeImageName('a.b.png')).toBe('a.b.png')
  })

  it('去目录（/ 与 \\ 两种分隔符）', () => {
    expect(sanitizeImageName('deep/dir/我 的图.jpg')).toBe('我-的图.jpg')
    expect(sanitizeImageName('C:\\tmp\\pic.gif')).toBe('pic.gif')
  })

  it('空名兜底 image', () => {
    expect(sanitizeImageName('')).toBe('image')
  })

  it('无扩展名中文名保留', () => {
    expect(sanitizeImageName('图像')).toBe('图像')
  })

  it('dirAssetsPath：深层路径 / 根文档', () => {
    expect(dirAssetsPath('docs/a.md')).toBe('docs/assets')
    expect(dirAssetsPath('a/b/c.md')).toBe('a/b/assets')
    expect(dirAssetsPath('a.md')).toBe('assets')
  })
})

describe('uploadImageFiles（上传编排）', () => {
  it('粘贴图片 → PUT {dir}/assets/{名}（sha 省略=新建、裸 base64 可解回原字节、message 固定）→ 插入引用', async () => {
    stubImageFetch()
    const insert = vi.fn()
    app.adapter = { insertAtCursor: insert } as unknown as EditorAdapter
    try {
      await uploadImageFiles([pngFile('截图 test.png')])
    } finally {
      app.adapter = null
    }

    const expectedName = `${FIXED_NOW}-截图-test.png`
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toContain(`/contents/docs/assets/${encodeURIComponent(expectedName)}`)
    expect(calls[0].init.method).toBe('PUT')
    const payload = JSON.parse(calls[0].init.body) as Record<string, string>
    expect(payload.message).toBe(IMAGE_MESSAGE)
    expect(payload.branch).toBe(BRANCH)
    expect(payload.sha).toBeUndefined() // sha 置空 = 新建：整个省略
    const decoded = Uint8Array.from(atob(payload.content), (c) => c.charCodeAt(0))
    expect(Array.from(decoded)).toEqual(PNG_MAGIC) // 裸 base64，解回即原字节
    expect(insert).toHaveBeenCalledTimes(1)
    expect(insert).toHaveBeenCalledWith(`![](assets/${expectedName})`)
  })

  it('上传失败（500）→ 只中止该文件：不插入引用', async () => {
    stubImageFetch(500)
    const insert = vi.fn()
    app.adapter = { insertAtCursor: insert } as unknown as EditorAdapter
    try {
      await uploadImageFiles([pngFile('pic.png')])
    } finally {
      app.adapter = null
    }

    expect(calls).toHaveLength(1)
    expect(insert).not.toHaveBeenCalled()
  })

  it('上传中切换文档（seq 失配）→ 图片已入库但不插入', async () => {
    stubImageFetch()
    const insert = vi.fn()
    app.adapter = { insertAtCursor: insert } as unknown as EditorAdapter
    try {
      await uploadImageFiles([pngFile('pic.png')], 999)
    } finally {
      app.adapter = null
    }

    expect(calls).toHaveLength(1) // PUT 已发生（图片在远端）
    expect(insert).not.toHaveBeenCalled() // 但不写入已切换的文档
  })
})
