/**
 * GitHub REST 客户端（浏览器直连 + fine-grained PAT，无服务端代理）。
 *
 * 设计约束（来自计划全局约束）：
 * - 一切网络访问只经 GitHub REST API；
 * - 一切失败都要落到用户可见的明确文案（不允许"未知错误"），错误分类交给 UI 层：
 *   `ConflictError` = 冲突（可走"备份远端 + 带新 sha 覆盖"流程），其他 `Error` = 一般失败。
 *
 * 重试：网络错误与限流（429 / 带限流头的 403）按 1s/2s/4s 退避自动重试，最多 3 次；
 * 其余 4xx 不重试（重试 4xx 只会把明确的"没权限/参数错"拖成慢速失败）。
 */

import type { CommitResult, FileDoc, GitHubClient, TreeEntry } from './types'

const API_BASE = 'https://api.github.com'
const API_VERSION = '2022-11-28'

/** 退避序列：1s / 2s / 4s，最多 3 次重试（即最多 4 次请求） */
const RETRY_DELAYS_MS = [1000, 2000, 4000]

/** 冲突：远端文件已被改动，需要重读远端 + 带新 sha 覆盖 */
export class ConflictError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ConflictError'
  }
}

/**
 * 文本 → base64（UTF-8 安全）。
 *
 * 必须先过 TextEncoder：直接 `btoa(中文)` 会因码点 > 0xFF 抛
 * "InvalidCharacterError"，中文文档会直接写不上去。
 * 分块拼接避免长文件触发 `String.fromCharCode(...bytes)` 的参数上限。
 */
export function toBase64Utf8(content: string): string {
  const bytes = new TextEncoder().encode(content)
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

/**
 * 二进制字节 → 裸 base64（无 data: 前缀），GitHub Contents API 的 wire 格式。
 *
 * 与 toBase64Utf8 的区别：字节已经是最终形态，绝不能再过 TextEncoder
 * （那会把图片字节当 UTF-8 文本重新编一遍，GitHub 上就是损坏文件）。
 * 0x8000 分块：整体 spread 超过引擎参数上限会栈溢出，大图必炸。
 */
export function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  const chunkSize = 0x8000
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)))
  }
  return btoa(chunks.join(''))
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** "owner/name" → "owner/name"（各段分别编码，保留分隔符） */
function repoPath(repo: string): string {
  const parts = repo.split('/')
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(`仓库格式必须为 owner/name，当前为：${repo}`)
  }
  return `${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}`
}

/** 仓库内文件路径逐段编码（中文/空格安全），保留目录分隔符 */
function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/')
}

/**
 * ref（分支名/tag/commit）编码：保留 `/`。
 *
 * GitHub 的 git/trees、contents 接口把 ref 当路径的一部分，
 * `feature/x` 编码成 `feature%2Fx` 会让服务端按字面名查找而 404。
 */
function encodeRef(ref: string): string {
  return encodeURIComponent(ref).replace(/%2F/gi, '/')
}

/**
 * base64 → 文本（UTF-8 安全）。
 *
 * GitHub contents 接口的 JSON 信封里 `content` 是 base64（带换行），
 * 解码时必须先过 TextDecoder，否则中文会变成乱码。
 */
function decodeBase64Utf8(base64: string): string {
  const binary = atob(base64.replace(/\s+/g, ''))
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

/**
 * 识别 contents 接口的 JSON 信封。
 *
 * 正常情况我们用 `Accept: application/vnd.github.raw` 拿纯文本；
 * 但只要服务端没按 raw 协商（例如中间有代理改写 Accept），返回的就是
 * `{ content: "<base64>", encoding: "base64", sha }` 信封——
 * 不识别就会把整段 JSON 当成 Markdown 内容返回。
 * 只认 `encoding === 'base64'` 且 content/sha 是字符串的信封，普通 JSON 文档不受影响。
 */
function parseContentEnvelope(text: string): { content: string; sha: string } | null {
  const trimmed = text.trimStart()
  if (!trimmed.startsWith('{')) return null
  try {
    const parsed = JSON.parse(text) as {
      encoding?: unknown
      content?: unknown
      sha?: unknown
    }
    if (parsed?.encoding !== 'base64' || typeof parsed.content !== 'string') return null
    return {
      content: parsed.content,
      sha: typeof parsed.sha === 'string' ? parsed.sha : '',
    }
  } catch {
    return null
  }
}

/** 从 ETag 头里取 blob sha（GitHub 对 raw 内容返回 `"<blob sha>"`） */
function shaFromEtag(etag: string | null): string {
  if (!etag) return ''
  const matched = /^(?:W\/)?"([0-9a-fA-F]{40})"$/.exec(etag.trim())
  return matched ? matched[1] : ''
}

/**
 * 树条目守卫：挡住 null / 畸形条目。
 *
 * GitHub 树接口正常只会给 blob/tree（子模块为 commit），但直接 `entry.type`
 * 读一个 null 元素会抛裸 `TypeError: Cannot read properties of null`，
 * 用户看到的是崩溃而不是可读文案。
 */
function isTreeEntry(value: unknown): value is TreeEntry {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as { path?: unknown; type?: unknown; sha?: unknown }
  return (
    typeof entry.path === 'string' &&
    typeof entry.sha === 'string' &&
    (entry.type === 'blob' || entry.type === 'tree')
  )
}

interface RequestOptions {
  method?: string
  headers?: Record<string, string>
  body?: string
}

/**
 * 是否属于"限流"，值得退避重试。
 *
 * GitHub 的 403 有两类，必须区分（否则权限类 403 会白等 1+2+4=7 秒）：
 * - 限流 403：主限流带 `x-ratelimit-remaining: 0`，次级/abuse 限流带 `retry-after`；
 * - 权限 403：PAT 缺 `Contents: Write`、`Resource not accessible by integration`、
 *   SAML/组织策略拒绝等，两个头都没有 → 属于"4xx 其他错误"，立即失败不重试。
 *
 * 只读响应头，不消费 body（422 的 body 读取路径不受影响）。
 */
function isRateLimited(response: Response): boolean {
  if (response.status === 429) return true
  if (response.status !== 403) return false
  return (
    response.headers.get('x-ratelimit-remaining') === '0' ||
    response.headers.get('retry-after') !== null
  )
}

/**
 * 带重试的 fetch。
 *
 * - 网络异常（fetch reject）与限流（429 / 带限流头的 403）走 1s/2s/4s 退避，最多 3 次；
 * - 其余状态码（含权限类 403）直接返回给调用方做错误映射。
 */
async function request(token: string, url: string, options: RequestOptions = {}): Promise<Response> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': API_VERSION,
    ...(options.headers ?? {}),
  }
  const init: RequestInit = { method: options.method ?? 'GET', headers }
  if (options.body !== undefined) init.body = options.body

  let retried = 0
  for (;;) {
    let response: Response
    try {
      response = await fetch(url, init)
    } catch (err) {
      if (retried < RETRY_DELAYS_MS.length) {
        await sleep(RETRY_DELAYS_MS[retried])
        retried += 1
        continue
      }
      const reason = err instanceof Error ? err.message : String(err)
      throw new Error(`网络请求失败：${reason}`)
    }
    if (isRateLimited(response)) {
      if (retried < RETRY_DELAYS_MS.length) {
        await sleep(RETRY_DELAYS_MS[retried])
        retried += 1
        continue
      }
      // 重试预算耗尽仍是限流：必须给出能直接展示给用户的文案，
      // 不能只丢一个 "Forbidden 403" 让用户误以为是权限问题。
      throw new Error(
        `触发 GitHub 限流（${response.status}），已重试 ${RETRY_DELAYS_MS.length} 次仍失败，请稍后再试`,
      )
    }
    return response
  }
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const data = await response.json()
    return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * 非 2xx → Error。
 *
 * - 409 / 422 + "does not match" → ConflictError（冲突，可走覆盖流程）；
 * - 其余 → Error(statusText + status)，文案明确可展示给用户。
 */
async function toError(response: Response, withConflict: boolean): Promise<Error> {
  const status = response.status
  if (withConflict && status === 409) {
    return new ConflictError('推送冲突（409）：远端文件已被修改，需重新读取远端版本后再提交')
  }
  if (withConflict && status === 422) {
    const body = await readJson(response)
    const message = typeof body?.message === 'string' ? body.message : ''
    if (message.includes('does not match')) {
      return new ConflictError(`推送冲突（422 ${message}）：sha 与远端不匹配，需重新读取远端版本后再提交`)
    }
  }
  const label = [response.statusText, status].filter(Boolean).join(' ')
  return new Error(label || `HTTP ${status}`)
}

/**
 * 创建 GitHub 客户端。
 *
 * @param token fine-grained PAT（原型期存 localStorage，Phase 3 迁 Asset Store Kit）
 */
export function githubClient(token: string): GitHubClient {
  async function listTree(repo: string, branch: string): Promise<TreeEntry[]> {
    const url = `${API_BASE}/repos/${repoPath(repo)}/git/trees/${encodeRef(
      branch,
    )}?recursive=1`
    const response = await request(token, url, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github+json' },
    })
    if (!response.ok) throw await toError(response, false)

    const body = await readJson(response)
    if (body?.truncated === true) {
      throw new Error('仓库树被 GitHub 截断（truncated=true），目录不完整，无法渲染完整仓库树')
    }
    const rawTree = Array.isArray(body?.tree) ? (body?.tree as unknown[]) : []
    // 畸形条目（null、缺 path/sha）与子模块（type=commit）一律丢弃，
    // 既守住 TreeEntry 契约，也避免读 null 属性时抛裸 TypeError
    return rawTree.filter(isTreeEntry).map((entry) => ({
      path: entry.path,
      type: entry.type,
      size: typeof entry.size === 'number' ? entry.size : undefined,
      sha: entry.sha,
    }))
  }

  async function getFileRaw(repo: string, path: string, ref: string): Promise<FileDoc> {
    const encodedPath = encodePath(path)
    const url = `${API_BASE}/repos/${repoPath(repo)}/contents/${encodedPath}?ref=${encodeRef(ref)}`
    const response = await request(token, url, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github.raw' },
    })
    if (!response.ok) throw await toError(response, false)

    const rawText = await response.text()
    let content = rawText
    let sha = shaFromEtag(response.headers.get('etag'))

    // 服务端没按 raw 协商时返回 JSON 信封：解出真实内容与 sha（一次请求拿全）
    const envelope = parseContentEnvelope(rawText)
    if (envelope) {
      content = decodeBase64Utf8(envelope.content)
      if (!sha) sha = envelope.sha
    }

    if (!sha) {
      // ETag 缺失/非 blob sha：补一次元数据请求取 sha（PUT 乐观并发需要它）。
      // 取不到必须明确失败：静默返回 sha:'' 会让后续 PUT 退化成"新建文件"语义，
      // 把真实问题伪装成 "Unprocessable Entity 422"。
      const metaResponse = await request(
        token,
        `${API_BASE}/repos/${repoPath(repo)}/contents/${encodedPath}?ref=${encodeRef(ref)}`,
        { method: 'GET', headers: { Accept: 'application/vnd.github+json' } },
      )
      if (!metaResponse.ok) {
        const label = [metaResponse.statusText, metaResponse.status].filter(Boolean).join(' ')
        throw new Error(`读取远端文件 sha 失败：${label || `HTTP ${metaResponse.status}`}`)
      }
      const meta = await readJson(metaResponse)
      const metaSha = typeof meta?.sha === 'string' ? meta.sha : ''
      if (!metaSha) {
        throw new Error('读取远端文件 sha 失败：GitHub 返回的元数据中没有 sha')
      }
      sha = metaSha
    }
    return { path, sha, content }
  }

  async function putFile(
    repo: string,
    path: string,
    content: string,
    sha: string,
    message: string,
    branch: string,
    opts?: { rawContentBase64?: boolean },
  ): Promise<CommitResult> {
    const url = `${API_BASE}/repos/${repoPath(repo)}/contents/${encodePath(path)}`
    const payload: Record<string, unknown> = {
      message,
      // 默认 content 是 UTF-8 文本，过 toBase64Utf8 编码；
      // 二进制（图片）场景由调用方先 arrayBufferToBase64，走 rawContentBase64 原样上线，
      // 否则裸 base64 会被再编码一层，GitHub 上就是损坏文件。
      content: opts?.rawContentBase64 ? content : toBase64Utf8(content),
      branch,
    }
    // sha 为空字符串 = 新建文件：GitHub 拒绝带空 sha 的请求，必须整个省略
    if (sha) payload.sha = sha

    const response = await request(token, url, {
      method: 'PUT',
      headers: { Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!response.ok) throw await toError(response, true)

    const body = await readJson(response)
    const contentNode = body?.content as { sha?: string } | undefined
    const commitNode = body?.commit as { sha?: string; html_url?: string } | undefined
    // content.sha 才是文件 blob 的新 sha（后续 PUT 乐观并发的凭据）；
    // 缺失时不能兜底成空串——空串会被当成"新建文件"，下次推送就退化了。
    const newSha = contentNode?.sha
    if (typeof newSha !== 'string' || !newSha) {
      throw new Error('GitHub 返回的提交结果缺少 sha，无法确认推送结果')
    }
    return {
      sha: newSha,
      htmlUrl: commitNode?.html_url ?? (typeof body?.html_url === 'string' ? body.html_url : ''),
    }
  }

  return { listTree, getFileRaw, putFile }
}

export type { CommitResult, FileDoc, GitHubClient, TreeEntry } from './types'
