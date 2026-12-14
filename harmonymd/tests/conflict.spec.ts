import './helpers/stub-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditorAdapter } from '../src/editor/adapter'
import { githubClient, ConflictError } from '../src/api/github'
import { app, formatConflictBanner, handleConflict } from '../src/main'
import { draftKey } from '../src/state/drafts'

// DOM 桩说明见 tests/helpers/stub-dom.ts。本文件测 Task 11 冲突兜底：
// mock fetch 钉死「PUT 409 → GET raw → PUT 200」序列（计划 Task 11 Step 1），
// localStorage 用 Map 桩；toast 文案不做断言（stub DOM 读不回文本），失败路径
// 以「调用序列长度 / 备份是否写入 / state 是否被触碰」为行为证据。

const TOKEN = 'test-token'
const REPO = 'owner/name'
const BRANCH = 'main'
const PATH = 'docs/a.md'
const SHA_OLD = 'a'.repeat(40)
const SHA_REMOTE = 'b'.repeat(40)
const SHA_AFTER = 'c'.repeat(40)
const SHA_B = 'e'.repeat(40)
const LOCAL = '# 本地新内容\n'
const REMOTE = '# 远端新内容\n'
const MESSAGE = 'docs: update docs/a.md'
const PATH_B = 'docs/b.md'
const BACKUP_KEY = `harmonymd:backup/${REPO}/${BRANCH}/${PATH}`

type Call = { url: string; init: Record<string, any> }
let calls: Call[] = []
let stored: Map<string, string>
/** 第二次 PUT 执行瞬间备份是否已在 localStorage（断言①的时序证据） */
let backupAtSecondPut: string | null

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/**
 * 钉死序列：PUT#1 409（冲突）→ GET raw（带 ETag 的远端新内容）→ PUT#2 200。
 * opts.duringSecondPut：在 PUT#2 执行瞬间注入副作用（模拟在途窗口内用户切文件，
 * 评审 I-1）；opts.put2Status：覆盖第二次 PUT 的响应状态码（409=双冲突、500=一般失败）。
 */
function stubConflictFetch(
  opts: { duringSecondPut?: () => void; put2Status?: number } = {},
): void {
  calls = []
  backupAtSecondPut = null
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: any, init: any) => {
      calls.push({ url: String(url), init: init ?? {} })
      const i = calls.length - 1
      if (i === 0) return jsonResponse({ message: 'conflict' }, 409)
      if (i === 1) {
        return new Response(REMOTE, { status: 200, headers: { etag: `"${SHA_REMOTE}"` } })
      }
      backupAtSecondPut = stored.get(BACKUP_KEY) ?? null
      opts.duringSecondPut?.()
      const status = opts.put2Status ?? 200
      if (status !== 200) return jsonResponse({ message: status === 409 ? 'conflict' : 'boom' }, status)
      return jsonResponse({
        content: { sha: SHA_AFTER, html_url: 'https://example.com/x' },
        commit: { sha: 'd'.repeat(40) },
      })
    }),
  )
}

/** 把 app 状态摆成「已打开 PATH、dirty、基线 sha=SHA_OLD」 */
function primeState(): void {
  app.state.repo = REPO
  app.state.branch = BRANCH
  app.state.path = PATH
  app.state.sha = SHA_OLD
  app.state.loadedContent = REMOTE
  app.state.dirty = true
  app.state.mode = 'edit'
  app.settings = { ...app.settings, token: TOKEN, repo: REPO, branch: BRANCH }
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
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/**
 * 走完整冲突流：PUT#1 撞 409（= handlePushButton catch 里 instanceof
 * ConflictError 的分发点，测试中显式模拟）→ handleConflict 兜底。
 */
async function runConflictFlow(localContent: string, seqAtPush = 0): Promise<void> {
  let conflict: unknown = null
  try {
    await githubClient(TOKEN).putFile(REPO, PATH, localContent, SHA_OLD, MESSAGE, BRANCH)
  } catch (err) {
    conflict = err
  }
  expect(conflict).toBeInstanceOf(ConflictError)
  await handleConflict({
    repo: REPO,
    branch: BRANCH,
    path: PATH,
    sha: SHA_OLD,
    localContent,
    message: MESSAGE,
    seqAtPush,
  })
}

describe('handleConflict（冲突兜底编排）', () => {
  it('409 → 先备份远端内容 → 带远端新 sha 覆盖为本地内容（本地获胜）', async () => {
    stubConflictFetch()
    await runConflictFlow(LOCAL)

    expect(calls).toHaveLength(3)
    expect(calls[1].url).toContain(`/contents/${PATH}?ref=${BRANCH}`)
    // ① 备份先于第二次 PUT：PUT#2 执行瞬间备份已在 localStorage，
    //    内容 == 远端新内容、ts == isoTs
    expect(backupAtSecondPut).not.toBeNull()
    const backup = JSON.parse(backupAtSecondPut as string) as { ts: string; content: string }
    expect(backup.content).toBe(REMOTE)
    expect(new Date(backup.ts).toISOString()).toBe(backup.ts)
    // ② 第二次 PUT：sha == 远端新 sha、content == 本地内容（base64 解回校验）、
    //    复用同一条 commit message
    const putBody = JSON.parse(calls[2].init.body) as Record<string, string>
    expect(putBody.sha).toBe(SHA_REMOTE)
    expect(putBody.message).toBe(MESSAGE)
    expect(putBody.branch).toBe(BRANCH)
    const decoded = new TextDecoder().decode(
      Uint8Array.from(atob(putBody.content), (c) => c.charCodeAt(0)),
    )
    expect(decoded).toBe(LOCAL)
  })

  it('编辑器不可读（adapter 为空）时保守：只同步 sha，不动 loadedContent/dirty/草稿', async () => {
    stubConflictFetch()
    stored.set(draftKey(REPO, BRANCH, PATH), '未推送草稿')
    await runConflictFlow(LOCAL)

    expect(app.state.sha).toBe(SHA_AFTER) // syncSha 分支（fd98bf9 语义）
    expect(app.state.loadedContent).toBe(REMOTE) // 未被覆盖为本地内容
    expect(app.state.dirty).toBe(true)
    expect(stored.get(draftKey(REPO, BRANCH, PATH))).toBe('未推送草稿')
  })

  it('编辑器无增量时：清草稿 + dirty=false + loadedContent=本地内容 + sha=新 sha', async () => {
    stubConflictFetch()
    stored.set(draftKey(REPO, BRANCH, PATH), '旧草稿')
    app.adapter = { getMarkdown: () => LOCAL } as unknown as EditorAdapter
    try {
      await runConflictFlow(LOCAL)
    } finally {
      app.adapter = null
    }

    expect(stored.has(draftKey(REPO, BRANCH, PATH))).toBe(false)
    expect(app.state.dirty).toBe(false)
    expect(app.state.loadedContent).toBe(LOCAL)
    expect(app.state.sha).toBe(SHA_AFTER)
  })

  it('推送期间已切换文件（seq 失配）→ 备份仍写，但不执行覆盖 PUT、不碰 state', async () => {
    stubConflictFetch()
    await runConflictFlow(LOCAL, 999)

    expect(calls).toHaveLength(2) // GET 之后中止，没有第二次 PUT
    const backup = JSON.parse(stored.get(BACKUP_KEY) as string) as { content: string }
    expect(backup.content).toBe(REMOTE) // 备份已保全远端现状
    expect(app.state.sha).toBe(SHA_OLD)
    expect(app.state.dirty).toBe(true)
  })

  it('PUT#2 在途期间切换文件 → 复检失配：不落位、新文件 sha 未被污染、备份与 A 草稿保留', async () => {
    stubConflictFetch({
      // 模拟 openFile(B) 在 PUT#2 在途窗口内改写 state（评审 I-1 场景）
      duringSecondPut: () => {
        app.state.path = PATH_B
        app.state.sha = SHA_B
        app.state.dirty = false
        app.state.loadedContent = '# B 的内容\n'
      },
    })
    stored.set(draftKey(REPO, BRANCH, PATH), 'A 的未推送草稿')
    app.adapter = { getMarkdown: () => LOCAL } as unknown as EditorAdapter
    try {
      await runConflictFlow(LOCAL)
    } finally {
      app.adapter = null
    }

    expect(calls).toHaveLength(3) // 覆盖已发生，但落位被 ④′ 复检拦下
    expect(app.state.path).toBe(PATH_B)
    expect(app.state.sha).toBe(SHA_B) // 关键：未被写成 SHA_AFTER（评审 :1033-1035 污染点）
    expect(app.state.loadedContent).toBe('# B 的内容\n') // A 的落位不写入 B
    expect(stored.get(draftKey(REPO, BRANCH, PATH))).toBe('A 的未推送草稿') // A 的草稿不被误清
    expect(stored.get(BACKUP_KEY)).not.toBeNull() // 备份保留
  })

  it('双冲突（PUT#2 再 409）→ 不递归：fetch 停在 3 次、备份保留、state 不动', async () => {
    stubConflictFetch({ put2Status: 409 })
    await runConflictFlow(LOCAL)

    expect(calls).toHaveLength(3) // PUT#1 + GET + PUT#2，无第二次 getFileRaw（不递归）
    const backup = JSON.parse(stored.get(BACKUP_KEY) as string) as { content: string }
    expect(backup.content).toBe(REMOTE) // ② 的备份未被后续流程覆盖
    expect(app.state.sha).toBe(SHA_OLD)
    expect(app.state.dirty).toBe(true)
  })

  it('PUT#2 抛非 ConflictError（500）→ 中止：不递归、备份保留、草稿与 dirty 保持', async () => {
    stubConflictFetch({ put2Status: 500 })
    stored.set(draftKey(REPO, BRANCH, PATH), '未推送草稿')
    await runConflictFlow(LOCAL)

    expect(calls).toHaveLength(3) // putFile 单发无重试，中止后无后续调用
    expect(stored.get(BACKUP_KEY)).not.toBeNull() // 备份已存的事实写进文案
    expect(stored.get(draftKey(REPO, BRANCH, PATH))).toBe('未推送草稿')
    expect(app.state.sha).toBe(SHA_OLD)
    expect(app.state.dirty).toBe(true)
  })

  it('读取远端失败 → 中止：不备份、不覆盖、state 不动', async () => {
    calls = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: any, init: any) => {
        calls.push({ url: String(url), init: init ?? {} })
        if (calls.length === 1) return jsonResponse({ message: 'conflict' }, 409)
        return new Response('boom', { status: 500 })
      }),
    )
    let conflict: unknown = null
    try {
      await githubClient(TOKEN).putFile(REPO, PATH, LOCAL, SHA_OLD, MESSAGE, BRANCH)
    } catch (err) {
      conflict = err
    }
    expect(conflict).toBeInstanceOf(ConflictError)
    await handleConflict({
      repo: REPO,
      branch: BRANCH,
      path: PATH,
      sha: SHA_OLD,
      localContent: LOCAL,
      message: MESSAGE,
      seqAtPush: 0,
    })

    expect(calls).toHaveLength(2) // GET 失败后没有第二次 PUT
    expect(stored.has(BACKUP_KEY)).toBe(false)
    expect(app.state.sha).toBe(SHA_OLD)
    expect(app.state.dirty).toBe(true)
  })

  it('备份写入失败（quota）→ 中止覆盖：第二次 PUT 不发生', async () => {
    calls = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: any, init: any) => {
        calls.push({ url: String(url), init: init ?? {} })
        if (calls.length === 1) return jsonResponse({ message: 'conflict' }, 409)
        return new Response(REMOTE, { status: 200, headers: { etag: `"${SHA_REMOTE}"` } })
      }),
    )
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (stored.has(k) ? (stored.get(k) as string) : null),
      setItem: () => {
        throw new Error('quota exceeded')
      },
      removeItem: (k: string) => void stored.delete(k),
      clear: () => void stored.clear(),
    })
    let conflict: unknown = null
    try {
      await githubClient(TOKEN).putFile(REPO, PATH, LOCAL, SHA_OLD, MESSAGE, BRANCH)
    } catch (err) {
      conflict = err
    }
    expect(conflict).toBeInstanceOf(ConflictError)
    await handleConflict({
      repo: REPO,
      branch: BRANCH,
      path: PATH,
      sha: SHA_OLD,
      localContent: LOCAL,
      message: MESSAGE,
      seqAtPush: 0,
    })

    expect(calls).toHaveLength(2) // 备份失败即中止，没有第二次 PUT
    expect(app.state.sha).toBe(SHA_OLD)
    expect(app.state.dirty).toBe(true)
  })
})

describe('formatConflictBanner（冲突横幅文案）', () => {
  it('含「已覆盖」「备份」与备份时间', () => {
    const ts = '2026-12-14T12:00:00.000Z'
    const text = formatConflictBanner(ts)
    expect(text).toContain('已覆盖')
    expect(text).toContain('备份')
    expect(text).toContain(ts)
  })
})
