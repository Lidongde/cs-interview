/**
 * GitHub REST 客户端（浏览器直连 + fine-grained PAT，无服务端代理）。
 *
 * 设计约束（来自计划全局约束）：
 * - 一切网络访问只经 GitHub REST API；
 * - 一切失败都要落到用户可见的明确文案（不允许"未知错误"），错误分类交给 UI 层：
 *   `ConflictError` = 冲突（可走"备份远端 + 带新 sha 覆盖"流程），其他 `Error` = 一般失败。
 *
 * 重试：网络错误与 403/429 限流按 1s/2s/4s 退避自动重试，最多 3 次；其余 4xx 不重试
 * （重试 4xx 只会把明确的"没权限/参数错"拖成慢速失败）。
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

/** 从 ETag 头里取 blob sha（GitHub 对 raw 内容返回 `"<blob sha>"`） */
function shaFromEtag(etag: string | null): string {
  if (!etag) return ''
  const matched = /^(?:W\/)?"([0-9a-fA-F]{40})"$/.exec(etag.trim())
  return matched ? matched[1] : ''
}

interface RequestOptions {
  method?: string
  headers?: Record<string, string>
  body?: string
}

/**
 * 带重试的 fetch。
 *
 * - 网络异常（fetch reject）与 403/429 走 1s/2s/4s 退避，最多 3 次；
 * - 其余状态码直接返回给调用方做错误映射。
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
    if ((response.status === 403 || response.status === 429) && retried < RETRY_DELAYS_MS.length) {
      await sleep(RETRY_DELAYS_MS[retried])
      retried += 1
      continue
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
    const url = `${API_BASE}/repos/${repoPath(repo)}/git/trees/${encodeURIComponent(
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
    const tree = Array.isArray(body?.tree) ? (body?.tree as TreeEntry[]) : []
    // 只会出现 blob/tree/commit（子模块为 commit）；只保留前两类以符合 TreeEntry 契约
    return tree
      .filter((entry) => entry.type === 'blob' || entry.type === 'tree')
      .map((entry) => ({
        path: entry.path,
        type: entry.type,
        size: entry.size,
        sha: entry.sha,
      }))
  }

  async function getFileRaw(repo: string, path: string, ref: string): Promise<FileDoc> {
    const encodedPath = encodePath(path)
    const url = `${API_BASE}/repos/${repoPath(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`
    const response = await request(token, url, {
      method: 'GET',
      headers: { Accept: 'application/vnd.github.raw' },
    })
    if (!response.ok) throw await toError(response, false)

    const content = await response.text()
    let sha = shaFromEtag(response.headers.get('etag'))
    if (!sha) {
      // ETag 缺失/非 blob sha：补一次元数据请求取 sha（PUT 乐观并发需要它）
      const metaResponse = await request(
        token,
        `${API_BASE}/repos/${repoPath(repo)}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`,
        { method: 'GET', headers: { Accept: 'application/vnd.github+json' } },
      )
      if (metaResponse.ok) {
        const meta = await readJson(metaResponse)
        sha = typeof meta?.sha === 'string' ? meta.sha : ''
      }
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
  ): Promise<CommitResult> {
    const url = `${API_BASE}/repos/${repoPath(repo)}/contents/${encodePath(path)}`
    const payload: Record<string, unknown> = {
      message,
      content: toBase64Utf8(content),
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
    return {
      sha: contentNode?.sha ?? commitNode?.sha ?? (typeof body?.sha === 'string' ? body.sha : ''),
      htmlUrl:
        commitNode?.html_url ?? (typeof body?.html_url === 'string' ? body.html_url : ''),
    }
  }

  return { listTree, getFileRaw, putFile }
}

export type { CommitResult, FileDoc, GitHubClient, TreeEntry } from './types'
