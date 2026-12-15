/**
 * 【诊断专用】GitHub API fetch 假实现：让真实 app（/src/main.ts 全流程）在无 token、
 * 无网络的条件下跑通「树 → 打开文件 → vditor ir 读态挂载」，用于复现读态滚动卡死。
 *
 * 不修改任何生产代码：本模块只被诊断入口 app-mock.html 引入，
 * 通过 monkeypatch window.fetch 拦截 api.github.com 请求，其余请求走原 fetch。
 */

const MOCK_ETAG_BIG = '"' + 'a'.repeat(40) + '"'
const MOCK_ETAG_SMALL = '"' + 'b'.repeat(40) + '"'
const MANIFEST_URL = '/repro-mock/manifest.json'

let manifestCache: { sha: string; truncated: boolean; tree: Array<Record<string, unknown>> } | null =
  null

/** 原生 fetch（安装前捕获）：shim 内部取静态资源必须走它，否则自我递归 */
let originalFetch: typeof window.fetch = window.fetch.bind(window)

async function loadManifest(): Promise<Record<string, unknown>> {
  if (manifestCache === null) {
    const res = await originalFetch(MANIFEST_URL)
    manifestCache = (await res.json()) as typeof manifestCache
  }
  return manifestCache as unknown as Record<string, unknown>
}

function jsonResponse(payload: unknown, etag = ''): Response {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (etag) headers.etag = etag
  return new Response(JSON.stringify(payload), { status: 200, headers })
}

/** 内容路径解码：/contents/{path}?ref=main → path（github.ts encodePath 的逆操作近似） */
function contentPathFromUrl(url: string): string {
  const rest = url.split('/contents/')[1] ?? ''
  const raw = rest.split('?')[0]
  return raw
    .split('/')
    .map((seg) => decodeURIComponent(seg))
    .join('/')
}

/** 安装拦截 + 预置设置（同步，必须在 import /src/main.ts 之前调用） */
export function installMockGithub(): void {
  originalFetch = window.fetch.bind(window)

  // 预置设置：main.ts bootstrap → refreshTree 直接用 token+repo 拉树，跳过登录页
  localStorage.setItem(
    'harmonymd:settings',
    JSON.stringify({
      token: 'mock-token-for-diagnosis',
      repo: 'mock/cs-interview',
      branch: 'main',
      commitTemplate: 'docs: mock',
    }),
  )

  window.fetch = (async (input: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

    if (url.includes('/git/trees/')) {
      const tree = await loadManifest()
      return jsonResponse(tree)
    }

    if (url.includes('/contents/')) {
      const path = contentPathFromUrl(url)
      // 任一真实文件：public/repro-mock/ 有同名副本就原文返回（如 Java-03.md 525KB）。
      // 用 content-type 区分：vite 对缺失路径回退 index.html（text/html），真实 .md 是 text/markdown
      const maybeReal = await originalFetch('/repro-mock/' + path.split('/').pop())
      const ctype = maybeReal.headers.get('content-type') ?? ''
      if (maybeReal.ok && ctype.includes('markdown')) {
        const text = await maybeReal.text()
        return new Response(text, { status: 200, headers: { etag: MOCK_ETAG_BIG } })
      }
      return new Response(`# ${path}\n\n占位内容（诊断 mock）。\n`, {
        status: 200,
        headers: { etag: MOCK_ETAG_SMALL },
      })
    }

    return jsonResponse({ login: 'mock-user', ok: true })
  }) as typeof window.fetch

  console.info('[mock-github] 已安装：api.github.com 请求全部本地化')
}
