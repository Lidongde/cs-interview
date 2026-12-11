import { describe, it, expect, vi, afterEach } from 'vitest'
import { githubClient, toBase64Utf8, ConflictError } from '../src/api/github'

const TOKEN = 'test-token'
const REPO = 'owner/name'
const SHA40 = 'a'.repeat(40)

type Call = { url: string; init: any }

function stubFetch(
  handler: (url: string, init: any, index: number) => Response | Promise<Response>,
): Call[] {
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: any, init: any) => {
      calls.push({ url: String(url), init: init ?? {} })
      return handler(String(url), init ?? {}, calls.length - 1)
    }),
  )
  return calls
}

function json(
  body: unknown,
  status = 200,
  statusText = '',
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

/** 推进假时钟：先 flush 微任务让 setTimeout 注册，再推进指定毫秒 */
async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(0)
  await vi.advanceTimersByTimeAsync(ms)
  // 尾部 flush：让"本次重试 → 注册下一次 sleep"这段微任务跑完
  await vi.advanceTimersByTimeAsync(0)
}

afterEach(() => {
  // 先恢复 spy 再切回真实计时器，避免把假 setTimeout 还原回去
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('toBase64Utf8', () => {
  it('中文内容经 atob + TextDecoder 还原相等', () => {
    const b64 = toBase64Utf8('中文a')
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    expect(new TextDecoder().decode(bytes)).toBe('中文a')
  })

  it('纯 ASCII 与 btoa 结果一致', () => {
    expect(toBase64Utf8('hello')).toBe(btoa('hello'))
  })

  it('长内容（> 单次栈上限）不炸', () => {
    const long = '中文'.repeat(20000)
    const bytes = Uint8Array.from(atob(toBase64Utf8(long)), (c) => c.charCodeAt(0))
    expect(new TextDecoder().decode(bytes)).toBe(long)
  })
})

describe('githubClient.listTree', () => {
  it('解析 data.tree 为 TreeEntry 列表', async () => {
    const calls = stubFetch(() =>
      json({
        sha: SHA40,
        truncated: false,
        tree: [
          { path: 'RAG.md', type: 'blob', size: 231000, sha: 'sha1' },
          { path: 'dir', type: 'tree', sha: 'sha2' },
        ],
      }),
    )

    const entries = await githubClient(TOKEN).listTree(REPO, 'main')

    expect(entries).toEqual([
      { path: 'RAG.md', type: 'blob', size: 231000, sha: 'sha1' },
      { path: 'dir', type: 'tree', size: undefined, sha: 'sha2' },
    ])
    expect(calls[0].url).toBe('https://api.github.com/repos/owner/name/git/trees/main?recursive=1')
  })

  it('请求头带 Bearer 与 API 版本号', async () => {
    const calls = stubFetch(() => json({ tree: [] }))
    await githubClient(TOKEN).listTree(REPO, 'main')

    const headers = calls[0].init.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer test-token')
    expect(headers['X-GitHub-Api-Version']).toBe('2022-11-28')
  })

  it('分支名含斜杠时保留斜杠（不被编码成 %2F），空格仍编码', async () => {
    const calls = stubFetch(() => json({ tree: [] }))
    await githubClient(TOKEN).listTree(REPO, 'feature/docs')
    await githubClient(TOKEN).listTree(REPO, 'my branch')

    expect(calls[0].url).toBe(
      'https://api.github.com/repos/owner/name/git/trees/feature/docs?recursive=1',
    )
    expect(calls[1].url).toBe(
      'https://api.github.com/repos/owner/name/git/trees/my%20branch?recursive=1',
    )
  })

  it('子模块（type=commit）条目被过滤，只留 blob/tree', async () => {
    stubFetch(() =>
      json({
        tree: [
          { path: 'a.md', type: 'blob', sha: 's1' },
          { path: 'submodule', type: 'commit', sha: 's2' },
        ],
      }),
    )

    const entries = await githubClient(TOKEN).listTree(REPO, 'main')

    expect(entries).toEqual([{ path: 'a.md', type: 'blob', size: undefined, sha: 's1' }])
  })

  it('树条目畸形（null / 缺 path）被丢弃，不抛裸 TypeError', async () => {
    stubFetch(() =>
      json({
        tree: [
          null,
          { path: 'a.md', type: 'blob', sha: 's1' },
          { type: 'blob', sha: 's2' },
        ],
      }),
    )

    const entries = await githubClient(TOKEN).listTree(REPO, 'main')

    expect(entries).toEqual([{ path: 'a.md', type: 'blob', size: undefined, sha: 's1' }])
  })

  it('truncated=true 时抛错（不返回半截树）', async () => {
    stubFetch(() => json({ truncated: true, tree: [{ path: 'a.md', type: 'blob', sha: 's' }] }))

    await expect(githubClient(TOKEN).listTree(REPO, 'main')).rejects.toThrow(/截断|truncated/i)
  })

  it('非 2xx 抛 Error(statusText + status)，不重试', async () => {
    const calls = stubFetch(() => json({ message: 'Not Found' }, 404, 'Not Found'))

    await expect(githubClient(TOKEN).listTree(REPO, 'main')).rejects.toThrow('Not Found 404')
    expect(calls.length).toBe(1)
  })
})

describe('githubClient.getFileRaw', () => {
  it('返回 {path, sha, content}，sha 取自 ETag', async () => {
    const calls = stubFetch(
      () => new Response('# 标题\n正文\n', { status: 200, headers: { etag: `"${SHA40}"` } }),
    )

    const doc = await githubClient(TOKEN).getFileRaw(REPO, 'RAG.md', 'main')

    expect(doc).toEqual({ path: 'RAG.md', sha: SHA40, content: '# 标题\n正文\n' })
    expect(calls[0].url).toBe('https://api.github.com/repos/owner/name/contents/RAG.md?ref=main')
    expect((calls[0].init.headers as Record<string, string>).Accept).toBe(
      'application/vnd.github.raw',
    )
  })

  it('ref 含斜杠时保留斜杠', async () => {
    const calls = stubFetch(
      () => new Response('# 标题\n', { status: 200, headers: { etag: `"${SHA40}"` } }),
    )

    await githubClient(TOKEN).getFileRaw(REPO, 'RAG.md', 'feature/docs')

    expect(calls[0].url).toBe(
      'https://api.github.com/repos/owner/name/contents/RAG.md?ref=feature/docs',
    )
  })

  it('服务端返回 JSON 信封（未按 raw 协商）时解码 base64 内容并取 sha', async () => {
    const calls = stubFetch(() =>
      json({
        path: 'RAG.md',
        sha: SHA40,
        encoding: 'base64',
        content: toBase64Utf8('# 标题\n正文\n'),
      }),
    )

    const doc = await githubClient(TOKEN).getFileRaw(REPO, 'RAG.md', 'main')

    expect(doc).toEqual({ path: 'RAG.md', sha: SHA40, content: '# 标题\n正文\n' })
    expect(calls.length).toBe(1)
  })

  it('普通 JSON 文档不被误判为信封', async () => {
    stubFetch(
      () =>
        new Response('{"hello":"world"}\n', {
          status: 200,
          headers: { etag: `"${SHA40}"` },
        }),
    )

    const doc = await githubClient(TOKEN).getFileRaw(REPO, 'RAG.md', 'main')

    expect(doc.content).toBe('{"hello":"world"}\n')
  })

  it('ETag 缺失时回落到 JSON 元数据请求取 sha', async () => {
    const calls = stubFetch((_url, _init, index) =>
      index === 0
        ? new Response('内容\n', { status: 200 })
        : json({ path: 'RAG.md', sha: SHA40, encoding: 'base64' }),
    )

    const doc = await githubClient(TOKEN).getFileRaw(REPO, 'RAG.md', 'main')

    expect(doc.sha).toBe(SHA40)
    expect(doc.content).toBe('内容\n')
    expect(calls.length).toBe(2)
  })

  it('ETag 缺失且元数据请求失败时明确报错（不再静默返回 sha:""）', async () => {
    const calls = stubFetch((_url, _init, index) =>
      index === 0
        ? new Response('内容\n', { status: 200 })
        : json({ message: 'Forbidden' }, 403, 'Forbidden'),
    )

    await expect(githubClient(TOKEN).getFileRaw(REPO, 'RAG.md', 'main')).rejects.toThrow(
      /读取远端文件 sha 失败/,
    )
    expect(calls.length).toBe(2)
  })

  it('ETag 缺失且元数据里没有 sha 时明确报错', async () => {
    stubFetch((_url, _init, index) =>
      index === 0 ? new Response('内容\n', { status: 200 }) : json({ path: 'RAG.md' }),
    )

    await expect(githubClient(TOKEN).getFileRaw(REPO, 'RAG.md', 'main')).rejects.toThrow(
      /读取远端文件 sha 失败/,
    )
  })

  it('非 2xx 抛 Error(statusText + status)', async () => {
    stubFetch(() => json({ message: 'Bad credentials' }, 401, 'Unauthorized'))

    await expect(githubClient(TOKEN).getFileRaw(REPO, 'RAG.md', 'main')).rejects.toThrow(
      'Unauthorized 401',
    )
  })
})

describe('githubClient.putFile', () => {
  it('请求体含 base64 内容，sha 与 branch，结果映射 sha/html_url→htmlUrl', async () => {
    const calls = stubFetch(() =>
      json({
        content: { sha: 'newsha', path: 'RAG.md' },
        commit: { sha: 'commitsha', html_url: 'https://github.com/owner/name/commit/commitsha' },
      }),
    )

    const result = await githubClient(TOKEN).putFile(
      REPO,
      'RAG.md',
      '中文正文',
      'oldsha',
      'docs: update RAG.md via HarmonyMD',
      'main',
    )

    expect(result).toEqual({
      sha: 'newsha',
      htmlUrl: 'https://github.com/owner/name/commit/commitsha',
    })

    expect(calls[0].url).toBe('https://api.github.com/repos/owner/name/contents/RAG.md')
    expect(calls[0].init.method).toBe('PUT')
    const body = JSON.parse(calls[0].init.body as string)
    expect(body).toEqual({
      message: 'docs: update RAG.md via HarmonyMD',
      content: toBase64Utf8('中文正文'),
      sha: 'oldsha',
      branch: 'main',
    })
  })

  it('sha 为空字符串时省略 sha 字段（新建文件）', async () => {
    const calls = stubFetch(() => json({ content: { sha: 'newsha' }, commit: { html_url: 'u' } }))

    await githubClient(TOKEN).putFile(REPO, 'assets/a.png', 'x', '', 'docs: add image', 'main')

    const body = JSON.parse(calls[0].init.body as string)
    expect('sha' in body).toBe(false)
    expect(body.branch).toBe('main')
  })

  it('409 → ConflictError', async () => {
    stubFetch(() => json({ message: 'Conflict' }, 409, 'Conflict'))

    await expect(
      githubClient(TOKEN).putFile(REPO, 'RAG.md', 'x', 'oldsha', 'm', 'main'),
    ).rejects.toBeInstanceOf(ConflictError)
  })

  it('422 且 message 含 does not match → ConflictError', async () => {
    stubFetch(() => json({ message: 'sha does not match' }, 422, 'Unprocessable Entity'))

    await expect(
      githubClient(TOKEN).putFile(REPO, 'RAG.md', 'x', 'oldsha', 'm', 'main'),
    ).rejects.toBeInstanceOf(ConflictError)
  })

  it('422 其他原因不是 ConflictError，而是 Error(statusText + status)', async () => {
    stubFetch(() => json({ message: 'Invalid request' }, 422, 'Unprocessable Entity'))

    const err = await githubClient(TOKEN)
      .putFile(REPO, 'RAG.md', 'x', 'oldsha', 'm', 'main')
      .catch((e: unknown) => e)

    expect(err).toBeInstanceOf(Error)
    expect(err).not.toBeInstanceOf(ConflictError)
    expect((err as Error).message).toBe('Unprocessable Entity 422')
  })

  it('200 但响应体不是预期 JSON 时明确报错（不返回空 sha）', async () => {
    stubFetch(() => new Response('not json', { status: 200 }))

    await expect(
      githubClient(TOKEN).putFile(REPO, 'RAG.md', 'x', 'oldsha', 'm', 'main'),
    ).rejects.toThrow(/缺少 sha/)
  })

  it('其他非 2xx → Error(statusText + status)', async () => {
    const calls = stubFetch(() => json({ message: 'nope' }, 500, 'Internal Server Error'))

    await expect(
      githubClient(TOKEN).putFile(REPO, 'RAG.md', 'x', 'oldsha', 'm', 'main'),
    ).rejects.toThrow('Internal Server Error 500')
    expect(calls.length).toBe(1)
  })
})

describe('githubClient 重试策略', () => {
  it('429 限流按 1s/2s/4s 退避重试，最多 3 次后成功', async () => {
    vi.useFakeTimers()
    const delaySpy = vi.spyOn(globalThis, 'setTimeout')
    const calls = stubFetch((_url, _init, index) =>
      index < 3
        ? json({ message: 'rate limited' }, 429, 'Too Many Requests')
        : json({ tree: [{ path: 'a.md', type: 'blob', sha: 's' }] }),
    )

    const pending = githubClient(TOKEN).listTree(REPO, 'main')
    await advance(1000)
    await advance(2000)
    await advance(4000)
    const entries = await pending

    expect(entries).toHaveLength(1)
    expect(calls.length).toBe(4)
    expect(delaySpy.mock.calls.map((c) => c[1])).toEqual([1000, 2000, 4000])
  })

  it('限流 403（带 x-ratelimit-remaining: 0）走退避重试', async () => {
    vi.useFakeTimers()
    const calls = stubFetch((_url, _init, index) =>
      index === 0
        ? json({ message: 'rate limited' }, 403, 'Forbidden', { 'x-ratelimit-remaining': '0' })
        : json({ tree: [] }),
    )

    const pending = githubClient(TOKEN).listTree(REPO, 'main')
    await advance(1000)
    const entries = await pending

    expect(entries).toEqual([])
    expect(calls.length).toBe(2)
  })

  it('次级限流 403（带 retry-after）也走退避重试', async () => {
    vi.useFakeTimers()
    const calls = stubFetch((_url, _init, index) =>
      index === 0
        ? json({ message: 'secondary limit' }, 403, 'Forbidden', { 'retry-after': '60' })
        : json({ tree: [] }),
    )

    const pending = githubClient(TOKEN).listTree(REPO, 'main')
    await advance(1000)
    const entries = await pending

    expect(entries).toEqual([])
    expect(calls.length).toBe(2)
  })

  it('限流重试预算耗尽后给出明确的限流文案（不返回裸 403）', async () => {
    vi.useFakeTimers()
    const calls = stubFetch(() => json({ message: 'rate limited' }, 429, 'Too Many Requests'))

    const pending = githubClient(TOKEN).listTree(REPO, 'main')
    const settled = pending.then(
      () => null,
      (err: unknown) => err,
    )
    await advance(1000)
    await advance(2000)
    await advance(4000)

    const err = await settled
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toMatch(/限流/)
    expect((err as Error).message).not.toMatch(/Too Many Requests/)
    expect(calls.length).toBe(4)
  })

  it('权限类 403（无限流头）不重试，立即失败', async () => {
    vi.useFakeTimers()
    const calls = stubFetch(() =>
      json({ message: 'Resource not accessible by integration' }, 403, 'Forbidden'),
    )

    await expect(githubClient(TOKEN).listTree(REPO, 'main')).rejects.toThrow('Forbidden 403')
    expect(calls.length).toBe(1)
  })

  it('网络错误重试 3 次后抛出明确文案', async () => {
    vi.useFakeTimers()
    const calls = stubFetch(() => {
      throw new TypeError('fetch failed')
    })

    // 立刻挂上 settle handler，避免"拒绝后才 catch"触发 unhandled rejection 警告
    const pending = githubClient(TOKEN).listTree(REPO, 'main').then(
      (value) => ({ value, error: undefined as unknown }),
      (error: unknown) => ({ value: undefined, error }),
    )
    await advance(1000)
    await advance(2000)
    await advance(4000)
    const result = await pending

    expect(calls.length).toBe(4)
    expect(String((result.error as Error).message)).toContain('网络请求失败')
    expect(String((result.error as Error).message)).toContain('fetch failed')
  })

  it('4xx（除限流 403/429）不重试', async () => {
    vi.useFakeTimers()
    const calls = stubFetch(() => json({ message: 'nope' }, 422, 'Unprocessable Entity'))

    await expect(githubClient(TOKEN).listTree(REPO, 'main')).rejects.toThrow(
      'Unprocessable Entity 422',
    )
    expect(calls.length).toBe(1)
  })
})

describe('仓库路径参数', () => {
  it('repo 必须是 owner/name 格式', async () => {
    stubFetch(() => json({ tree: [] }))

    await expect(githubClient(TOKEN).listTree('owner', 'main')).rejects.toThrow(/owner\/name/)
  })

  it('路径中的中文与空格被正确编码', async () => {
    const calls = stubFetch(() => new Response('x', { status: 200, headers: { etag: `"${SHA40}"` } }))

    await githubClient(TOKEN).getFileRaw(REPO, '资料/我的 卷.md', 'main')

    expect(calls[0].url).toBe(
      'https://api.github.com/repos/owner/name/contents/%E8%B5%84%E6%96%99/%E6%88%91%E7%9A%84%20%E5%8D%B7.md?ref=main',
    )
  })
})
