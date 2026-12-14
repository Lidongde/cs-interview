/**
 * HarmonyMD 应用壳（Task 7）+ 题目目录（Task 8）。
 *
 * 结构：#sidebar（仓库 .md 树 + 题目目录）+ #main（工具栏 / 设置面板 / 编辑区）。
 *
 * 与上游模块的接口对齐（全部按源码实际导出使用，未杜撰）：
 * - api/github.ts: githubClient(token) → { listTree(repo, branch), getFileRaw(repo, path, ref) }
 * - api/types.ts:  TreeEntry { path, type, size?, sha } / FileDoc { path, sha, content }
 * - state/settings.ts: loadSettings() / saveSettings(s) / Settings
 * - editor/adapter.ts: EditorAdapter { mount(container, markdown), getMarkdown, setMode,
 *   onChange, insertAtCursor, destroy } / EditorMode = 'read' | 'edit'
 * - editor/pick.ts: chosenAdapter（Task 6 复测定案为 'vditor'）
 * - ui/toc.ts（Task 8）: extractTocEntries(markdown) → TocEntry[] /
 *   renderToc(container, entries, jump) / jumpToHeading(editorRoot, text) → boolean
 * - util/debounce.ts: debounce(fn, ms) → () => void（目录刷新 800ms 防抖）
 *
 * 红线（Task 7 验收项）：
 * - 切换文件前必须 destroy() 旧适配器实例，再 mount 新实例；
 * - 只有 edit 态下的用户输入才允许把 dirty 置 true（read 态绝不置 dirty）；
 * - 所有失败都要落成用户可见文案（toast / 树区提示），不允许静默失败。
 *
 * 范围：已含题目目录与锚点跳转（T8）；不含草稿自动保存（T9）、
 * 一键回推（T10）、冲突横幅（T11）。
 */

import { githubClient } from './api/github'
import type { FileDoc } from './api/types'
import type { EditorAdapter, EditorMode } from './editor/adapter'
import { createMilkdownAdapter, createVditorAdapter } from './editor/adapter'
import { chosenAdapter } from './editor/pick'
import { loadSettings, saveSettings } from './state/settings'
import type { Settings } from './state/settings'
import { showToast } from './ui/toast'
import { createSettingsPanel } from './ui/settings'
import type { SettingsPanel } from './ui/settings'
import { pickMarkdownEntries, renderTree } from './ui/tree'
import { extractTocEntries, jumpToHeading, renderToc } from './ui/toc'
import { debounce } from './util/debounce'

/** 应用状态（Task 7 钉死字段，不得改名/改形） */
export interface AppState {
  repo: string
  branch: string
  path: string
  sha: string
  loadedContent: string
  dirty: boolean
  mode: EditorMode
}

/** 应用单例（Task 9–12 依赖此引用） */
export interface AppSingleton {
  state: AppState
  adapter: EditorAdapter | null
  settings: Settings
}

/** 上游 src/state/settings.ts:19-24 的默认值，仅用于空输入兜底 */
const FALLBACK_BRANCH = 'main'
const FALLBACK_COMMIT_TEMPLATE = 'docs: update {path} via HarmonyMD'

/** 编辑器挂载超时兜底：vditor 依赖（如 Lute）从 CDN 加载，可能永不 settle（同探针页 src/probe/main.ts 的做法） */
const MOUNT_TIMEOUT_MS = 30000

function createInitialState(settings: Settings): AppState {
  return {
    repo: settings.repo,
    branch: settings.branch,
    path: '',
    sha: '',
    loadedContent: '',
    dirty: false,
    mode: 'read',
  }
}

/**
 * 模块顶层 readSettingsSafely() 失败时记录的错误文案。
 * 此时 DOM/toast 容器可能尚未就绪，延迟到 bootstrap()（DOMContentLoaded 后）再补 toast（F2）。
 */
let settingsReadError: string | null = null

const initialSettings = readSettingsSafely()

/** 全局应用单例：状态 + 当前适配器实例 + 已生效设置 */
export const app: AppSingleton = {
  state: createInitialState(initialSettings),
  adapter: null,
  settings: initialSettings,
}

function readSettingsSafely(): Settings {
  try {
    return loadSettings()
  } catch (err) {
    // 失败不允许只留在 console（红线：所有失败落用户可见文案）。
    // 模块顶层执行时 DOM 可能未就绪，先记录，bootstrap() 里补 toast。
    settingsReadError = errText(err)
    console.warn('HarmonyMD: 读取本地设置失败，使用空设置', err)
    return {
      token: '',
      repo: '',
      branch: FALLBACK_BRANCH,
      commitTemplate: FALLBACK_COMMIT_TEMPLATE,
    }
  }
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

const APP_CSS = `
.harmonymd-root { display: flex; flex-direction: column; height: 100vh; font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; color: #1f2937; }
.harmonymd-banner { padding: 6px 14px; background: #fff7e6; border-bottom: 1px solid #f5e0b3; color: #8a5a00; font-size: 12.5px; }
.harmonymd-layout { display: flex; flex: 1; min-height: 0; }
.harmonymd-sidebar { width: 280px; flex-shrink: 0; display: flex; flex-direction: column; border-right: 1px solid #e5e7eb; min-height: 0; }
.harmonymd-sidebar-head { padding: 10px 12px; border-bottom: 1px solid #f0f1f3; }
.harmonymd-sidebar-title { font-size: 13px; font-weight: 600; margin: 0; }
.harmonymd-tree-meta { font-size: 12px; color: #6b7280; margin: 4px 0 0; word-break: break-all; }
.harmonymd-tree { flex: 1 1 0; overflow: auto; padding: 6px 4px; min-height: 0; }
.harmonymd-tree-message { padding: 8px 12px; font-size: 12.5px; color: #6b7280; line-height: 1.7; }
.harmonymd-tree-list { list-style: none; margin: 0; padding: 0; }
.harmonymd-tree-item { margin: 0; }
.harmonymd-tree-btn { display: block; width: 100%; text-align: left; padding: 6px 8px; border: 0; border-radius: 6px; background: transparent; font-size: 13px; color: #1f2937; cursor: pointer; word-break: break-all; }
.harmonymd-tree-btn:hover { background: #f3f4f6; }
.harmonymd-toc-section { flex: 1 1 0; display: flex; flex-direction: column; min-height: 0; border-top: 1px solid #e5e7eb; }
.harmonymd-toc-head { padding: 8px 12px 0; }
.harmonymd-toc-message { margin: 0; padding: 6px 12px; font-size: 12.5px; color: #6b7280; line-height: 1.7; }
.harmonymd-toc-message:empty { display: none; }
.harmonymd-toc { flex: 1 1 0; overflow: auto; padding: 2px 4px 8px; min-height: 0; }
.harmonymd-toc-list { list-style: none; margin: 0; padding: 0; }
.harmonymd-toc-item { margin: 0; }
.harmonymd-toc-btn { display: block; width: 100%; text-align: left; padding: 4px 8px; border: 0; border-radius: 6px; background: transparent; font-size: 12.5px; line-height: 1.6; color: #1f2937; cursor: pointer; word-break: break-all; }
.harmonymd-toc-btn:hover { background: #f3f4f6; }
.harmonymd-toc-btn.harmonymd-toc-active { background: #e0e7ff; font-weight: 600; }
.harmonymd-toc-lv1 .harmonymd-toc-btn { font-weight: 600; }
.harmonymd-toc-lv2 .harmonymd-toc-btn { padding-left: 18px; }
.harmonymd-toc-lv3 .harmonymd-toc-btn { padding-left: 28px; }
.harmonymd-toc-lv4 .harmonymd-toc-btn { padding-left: 38px; }
.harmonymd-toc-lv5 .harmonymd-toc-btn { padding-left: 48px; }
.harmonymd-toc-lv6 .harmonymd-toc-btn { padding-left: 58px; }
.harmonymd-toc-hit { outline: 2px solid #2563eb; outline-offset: 2px; background: #eff6ff; border-radius: 4px; }
.harmonymd-main { flex: 1; display: flex; flex-direction: column; min-width: 0; }
.harmonymd-toolbar { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid #e5e7eb; flex-wrap: wrap; }
.harmonymd-btn { padding: 5px 12px; border: 1px solid #d1d5db; border-radius: 6px; background: #fff; color: #1f2937; font-size: 13px; cursor: pointer; }
.harmonymd-btn:hover:not(:disabled) { background: #f3f4f6; }
.harmonymd-btn:disabled { opacity: .5; cursor: not-allowed; }
.harmonymd-btn-primary { background: #2563eb; border-color: #2563eb; color: #fff; }
.harmonymd-btn-primary:hover:not(:disabled) { background: #1d4ed8; }
.harmonymd-file-status { margin-left: auto; font-size: 12.5px; color: #6b7280; }
.harmonymd-file-status.harmonymd-dirty { color: #b45309; font-weight: 600; }
.harmonymd-guide { margin: auto; padding: 24px; max-width: 560px; font-size: 14px; line-height: 1.9; color: #4b5563; }
.harmonymd-guide h2 { font-size: 17px; color: #111827; margin: 0 0 12px; }
.harmonymd-guide ul { margin: 8px 0 0; padding-left: 20px; }
.harmonymd-guide li { margin-bottom: 6px; }
.harmonymd-guide .harmonymd-guide-note { margin-top: 16px; padding-top: 12px; border-top: 1px solid #eceef1; font-size: 13px; color: #6b7280; }
.harmonymd-editor { flex: 1; min-height: 0; overflow: auto; padding: 8px 16px 24px; }
.harmonymd-settings-panel { margin: 12px; padding: 14px 16px; border: 1px solid #e5e7eb; border-radius: 8px; }
.harmonymd-settings-title { margin: 0 0 12px; font-size: 15px; }
.harmonymd-settings-field { margin-bottom: 12px; }
.harmonymd-settings-label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 4px; }
.harmonymd-settings-input { width: 100%; box-sizing: border-box; padding: 6px 8px; border: 1px solid #d1d5db; border-radius: 6px; font-size: 13px; }
.harmonymd-settings-hint { margin: 4px 0 0; font-size: 12px; color: #6b7280; }
.harmonymd-settings-actions { display: flex; gap: 8px; }
.harmonymd-toast-container { position: fixed; right: 16px; bottom: 16px; display: flex; flex-direction: column; gap: 8px; z-index: 9999; max-width: 420px; }
.harmonymd-toast-container:empty { display: none; }
.harmonymd-toast { padding: 9px 14px; border-radius: 8px; background: #111827; color: #fff; font-size: 13px; line-height: 1.6; box-shadow: 0 6px 18px rgba(15, 23, 42, .18); }
.harmonymd-toast-success { background: #15803d; }
.harmonymd-toast-error { background: #b91c1c; }
`

interface Elements {
  root: HTMLElement
  sidebar: HTMLElement
  tree: HTMLElement
  treeMessage: HTMLElement
  treeMeta: HTMLElement
  toc: HTMLElement
  tocMessage: HTMLElement
  tocMeta: HTMLElement
  editor: HTMLElement
  guide: HTMLElement
  fileStatus: HTMLElement
  settingsSlot: HTMLElement
  settingsButton: HTMLButtonElement
  modeButton: HTMLButtonElement
  pushButton: HTMLButtonElement
}

let elements: Elements | null = null
let settingsPanel: SettingsPanel | null = null

function requireElement<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id)
  if (!found) throw new Error(`HarmonyMD: 界面骨架缺少元素 #${id}`)
  return found as T
}

/**
 * 创建侧栏的「题目目录」区（Task 8）。
 *
 * 与文件树一样是运行时拼装的动态区（内容随打开的文件变化），
 * 沿用 ui/settings.ts 的纯 DOM 风格；样式在 APP_CSS 里。
 */
function createTocSection(): {
  section: HTMLElement
  list: HTMLElement
  message: HTMLElement
  meta: HTMLElement
} {
  const section = document.createElement('section')
  section.className = 'harmonymd-toc-section'
  section.setAttribute('aria-label', '题目目录')

  const head = document.createElement('div')
  head.className = 'harmonymd-toc-head'

  const title = document.createElement('p')
  title.className = 'harmonymd-sidebar-title'
  title.textContent = '题目目录'

  const meta = document.createElement('p')
  meta.className = 'harmonymd-tree-meta'
  meta.textContent = ''

  head.appendChild(title)
  head.appendChild(meta)

  const list = document.createElement('div')
  list.className = 'harmonymd-toc'
  list.id = 'harmonymd-toc'

  const message = document.createElement('p')
  message.className = 'harmonymd-toc-message'
  message.textContent = '打开文件后显示本文档的标题目录。'

  section.appendChild(head)
  section.appendChild(message)
  section.appendChild(list)
  return { section, list, message, meta }
}

function buildDom(): void {
  // 静态骨架在 index.html 里（首屏无闪烁、dev server 直接返回可核对结构）；
  // 这里只做三件事：注入样式、确认骨架元素齐备并取引用、拼装动态的目录区。
  if (!document.getElementById('harmonymd-style')) {
    const style = document.createElement('style')
    style.id = 'harmonymd-style'
    style.textContent = APP_CSS
    document.head.appendChild(style)
  }

  const sidebar = requireElement<HTMLElement>('harmonymd-sidebar')
  const toc = createTocSection()
  sidebar.appendChild(toc.section)

  elements = {
    root: requireElement<HTMLElement>('harmonymd-root'),
    sidebar,
    tree: requireElement<HTMLElement>('harmonymd-tree'),
    treeMessage: requireElement<HTMLElement>('harmonymd-tree-message'),
    treeMeta: requireElement<HTMLElement>('harmonymd-tree-meta'),
    toc: toc.list,
    tocMessage: toc.message,
    tocMeta: toc.meta,
    editor: requireElement<HTMLElement>('harmonymd-editor'),
    guide: requireElement<HTMLElement>('harmonymd-guide'),
    fileStatus: requireElement<HTMLElement>('harmonymd-file-status'),
    settingsSlot: requireElement<HTMLElement>('harmonymd-settings-slot'),
    settingsButton: requireElement<HTMLButtonElement>('harmonymd-btn-settings'),
    modeButton: requireElement<HTMLButtonElement>('harmonymd-btn-mode'),
    pushButton: requireElement<HTMLButtonElement>('harmonymd-btn-push'),
  }
}

function setTreeMessage(message: string): void {
  if (!elements) return
  elements.treeMessage.textContent = message
}

function setTreeMeta(text: string): void {
  if (!elements) return
  elements.treeMeta.textContent = text
}

function showGuide(): void {
  if (!elements) return
  elements.guide.style.display = 'block'
  elements.editor.style.display = 'none'
}

function hideGuide(): void {
  if (!elements) return
  elements.guide.style.display = 'none'
  elements.editor.style.display = 'block'
}

function updateFileStatus(): void {
  if (!elements) return
  const { path, dirty } = app.state
  if (!path) {
    elements.fileStatus.textContent = '未打开文件'
    elements.fileStatus.classList.remove('harmonymd-dirty')
    return
  }
  elements.fileStatus.textContent = dirty ? `${path} ● 未保存` : path
  elements.fileStatus.classList.toggle('harmonymd-dirty', dirty)
}

function updateChrome(): void {
  if (!elements) return
  const { mode } = app.state
  elements.modeButton.disabled = !app.adapter
  elements.modeButton.textContent = mode === 'read' ? '切换到编辑' : '切换到阅读'
  elements.modeButton.title = `当前模式：${mode === 'read' ? '阅读（只读）' : '编辑'}`
  // 计划 Step 1 原文：推送按钮「仅 dirty 时可用」，Task 7 只做门控占位，
  // 真实推送由 Task 10 接入（wireToolbar 里的占位 toast 保留）
  elements.pushButton.disabled = !app.state.dirty
  elements.pushButton.title = app.state.dirty
    ? '存在未保存修改（推送功能由后续任务提供，当前点击仅提示）'
    : '无未保存修改：编辑内容后此处可用（推送功能由后续任务提供）'
  updateFileStatus()
}

function destroyAdapter(): void {
  if (app.adapter) {
    app.adapter.destroy()
    app.adapter = null
  }
}

function setMode(next: EditorMode): void {
  if (!app.adapter) return
  try {
    app.adapter.setMode(next)
    app.state.mode = next
  } catch (err) {
    showToast(`切换模式失败：${errText(err)}`, 'error')
    return
  }
  updateChrome()
}

/* ---------------- 题目目录（Task 8） ---------------- */

/** 目录刷新防抖时长（与草稿保存同一约定，见 util/debounce.ts） */
const TOC_REFRESH_DEBOUNCE_MS = 800

/**
 * 目录状态序号：切换文件（resetToc）时自增。
 *
 * 作用：丢弃切换文件前排下、切换后才触发的防抖刷新任务，
 * 避免旧文件的目录覆盖新文件的目录（util/debounce.ts 的 debounce 不支持 cancel，
 * 因此用序号做失效判定）。
 */
let tocSeq = 0

/** 最近一次排队的目录刷新请求（防抖任务触发时读取） */
let tocRefreshRequest: { seq: number; adapter: EditorAdapter | null } | null = null

/** 清空目录（切换文件时先清旧目录，避免旧目录与新文件并存） */
function resetToc(message: string): void {
  tocSeq += 1
  tocRefreshRequest = null
  if (!elements) return
  elements.toc.replaceChildren()
  elements.tocMeta.textContent = ''
  elements.tocMessage.textContent = message
}

/** 用给定 markdown 渲染目录；一个标题都没有时给一句提示 */
function renderTocFor(markdown: string, label: string): void {
  if (!elements) return
  const entries = extractTocEntries(markdown)
  renderToc(elements.toc, entries, handleTocJump)
  elements.tocMeta.textContent =
    entries.length > 0 ? `${label} · ${entries.length} 个标题` : label
  elements.tocMessage.textContent = entries.length > 0 ? '' : '本文档没有标题'
}

/** 点击目录项 → 在编辑器里跳到该标题并高亮；未命中给用户可见提示 */
function handleTocJump(text: string): void {
  if (!elements) return
  const hit = jumpToHeading(elements.editor, text)
  if (!hit) {
    showToast(`未找到标题：${text}`, 'error')
  }
}

/**
 * 编辑态下内容变动 → 防抖刷新目录（重新 extractTocEntries(getMarkdown())）。
 *
 * 注意：onChange 回调只在 mountDocument 里注册一次（adapter.onChange(handleEditorChange)），
 * 这里只是在该回调内部排一个防抖任务，不会重复注册监听。
 */
const scheduleTocRefresh = debounce(() => {
  const req = tocRefreshRequest
  tocRefreshRequest = null
  // 序号变了 = 期间切换过文件 → 丢弃这次刷新
  if (!req || req.seq !== tocSeq) return
  const adapter = req.adapter
  // 适配器实例已换（重新挂载了新文档）→ 丢弃
  if (!adapter || app.adapter !== adapter || !app.state.path) return
  try {
    renderTocFor(adapter.getMarkdown(), app.state.path)
  } catch (err) {
    showToast(`目录刷新失败：${errText(err)}`, 'error')
  }
}, TOC_REFRESH_DEBOUNCE_MS)

/** 由 handleEditorChange 调用：登记本次刷新请求并排防抖任务 */
function requestTocRefresh(): void {
  tocRefreshRequest = { seq: tocSeq, adapter: app.adapter }
  scheduleTocRefresh()
}

function handleEditorChange(): void {
  // 红线：只有 edit 态下的用户输入才允许置 dirty；read 态绝不置 dirty
  if (app.state.mode !== 'edit') return
  if (!app.state.dirty) {
    app.state.dirty = true
    updateChrome()
  }
  // Task 8：edit 态下用户可能新增/修改标题 → 防抖刷新目录
  requestTocRefresh()
}

let treeSeq = 0
let openSeq = 0

async function refreshTree(): Promise<void> {
  const { token, repo, branch } = app.settings
  if (!token || !repo) {
    // 让在途中的树请求失效，避免清空设置后旧响应又把树画回来
    treeSeq += 1
    showGuide()
    setTreeMeta('')
    setTreeMessage('尚未配置 token 与仓库：保存设置后此处显示仓库中的 .md 文件。')
    elements?.tree.replaceChildren()
    return
  }
  hideGuide()
  const seq = ++treeSeq
  setTreeMessage('正在加载仓库树…')
  setTreeMeta(`${repo}@${branch}`)
  try {
    const entries = await githubClient(token).listTree(repo, branch)
    if (seq !== treeSeq) return
    const mdFiles = pickMarkdownEntries(entries)
    if (!elements) return
    if (mdFiles.length === 0) {
      elements.tree.replaceChildren()
      setTreeMessage(`该仓库分支 ${branch} 下没有 .md 文件。`)
      setTreeMeta(`${repo}@${branch} · 0 个 .md`)
      return
    }
    renderTree(elements.tree, mdFiles, (path) => {
      void openFile(path)
    })
    setTreeMessage('')
    setTreeMeta(`${repo}@${branch} · ${mdFiles.length} 个 .md`)
  } catch (err) {
    if (seq !== treeSeq) return
    const message = errText(err)
    elements?.tree.replaceChildren()
    setTreeMessage(`仓库树加载失败：${message}`)
    showToast(`仓库树加载失败：${message}`, 'error')
  }
}

async function openFile(path: string): Promise<void> {
  const { token, repo, branch } = app.settings
  if (!token || !repo) {
    showToast('尚未配置 token 与仓库，无法打开文件', 'error')
    return
  }
  const seq = ++openSeq
  if (elements) elements.fileStatus.textContent = `正在加载 ${path} …`
  // 切换文件时先清空旧目录，再渲染新目录
  resetToc('正在加载文档…')
  try {
    const doc = await githubClient(token).getFileRaw(repo, path, branch)
    if (seq !== openSeq) return
    await mountDocument(doc, seq)
  } catch (err) {
    if (seq !== openSeq) return
    resetToc('文档加载失败，未生成目录。')
    showToast(`打开文件失败：${errText(err)}`, 'error')
    updateChrome()
  }
}

async function mountDocument(doc: FileDoc, seq: number): Promise<void> {
  // 切换文件前必须先销毁旧适配器实例（否则 vditor 会残留上一次的 DOM 与监听）
  destroyAdapter()
  if (!elements) return
  // 入口清空共享容器：语义=开始打开新文件，顺带清掉任何孤儿 host
  elements.editor.replaceChildren()

  // per-mount host（修复挂载竞态，同探针页 src/probe/main.ts 的做法）：
  // 本次挂载的 DOM 全部落在这个独立节点上。vditor 渲染是直接写传入容器（库行为，改不了），
  // 挂载慢的旧文件（A）迟到 initUI 时，清空/注入的都只是自己的 host，
  // 不会碰先挂载完成的新文件（C）的 DOM。
  const host = document.createElement('div')
  elements.editor.appendChild(host)

  const adapter =
    chosenAdapter === 'vditor' ? createVditorAdapter() : createMilkdownAdapter()

  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new Error(
          `挂载超时（${MOUNT_TIMEOUT_MS / 1000}s）：编辑器异步初始化未在时限内 settle，请重新打开文件重试`,
        ),
      )
    }, MOUNT_TIMEOUT_MS)
  })

  try {
    const mountPromise = adapter.mount(host, doc.content)
    // 超时兜底后若 mount 迟到 reject，不允许变成 unhandled rejection：
    // 给原始 promise 预挂 no-op catch（race 仍监听原始 promise，语义不变）
    void mountPromise.catch(() => {})
    await Promise.race([mountPromise, timeout]).finally(() => {
      if (timer !== undefined) clearTimeout(timer)
    })
  } catch (err) {
    // 失败只清理自己：销毁自己的实例 + 移除自己的 host，
    // 绝不 replaceChildren 共享容器（可能装着竞态中先挂载完成的别的文件）
    adapter.destroy()
    host.remove()
    if (seq !== openSeq) return
    // 旧实例已销毁，状态不能还指着旧文件：清空，避免状态与界面不一致
    app.state.path = ''
    app.state.sha = ''
    app.state.loadedContent = ''
    app.state.dirty = false
    resetToc('编辑器挂载失败，未生成目录。')
    showToast(`编辑器挂载失败：${errText(err)}`, 'error')
    updateChrome()
    return
  }
  if (seq !== openSeq) {
    // 挂载期间又打开了别的文件：只销毁这个过期实例并移除自己的 host，
    // 不碰共享容器（里面是当前文件正在使用的 DOM）
    adapter.destroy()
    host.remove()
    return
  }
  // vditor 挂载后默认 edit 态，这里显式对齐当前模式（首次打开为 read）
  adapter.setMode(app.state.mode)
  adapter.onChange(handleEditorChange)
  app.adapter = adapter
  app.state.path = doc.path
  app.state.sha = doc.sha
  app.state.loadedContent = doc.content
  app.state.dirty = false
  hideGuide()
  updateChrome()
  // Task 8：目录用打开时取到的 doc.content 生成（与编辑器渲染的是同一份内容）
  renderTocFor(doc.content, doc.path)
}

function handleSaveSettings(next: Settings): void {
  const cleaned: Settings = {
    token: next.token.trim(),
    repo: next.repo.trim(),
    branch: next.branch.trim() || FALLBACK_BRANCH,
    commitTemplate: next.commitTemplate.trim() || FALLBACK_COMMIT_TEMPLATE,
  }
  if (cleaned.repo && !/^[^/\s]+\/[^/\s]+$/.test(cleaned.repo)) {
    showToast('仓库格式必须为 owner/name（例如 owner/repository）', 'error')
    return
  }
  try {
    saveSettings(cleaned)
  } catch (err) {
    showToast(`保存设置失败：${errText(err)}`, 'error')
    return
  }
  app.settings = cleaned
  app.state.repo = cleaned.repo
  app.state.branch = cleaned.branch
  settingsPanel?.setValues(cleaned)
  settingsPanel?.close()
  showToast('设置已保存', 'success')
  void refreshTree()
}

function wireToolbar(): void {
  if (!elements) return
  elements.settingsButton.addEventListener('click', () => settingsPanel?.toggle())
  elements.modeButton.addEventListener('click', () => {
    setMode(app.state.mode === 'read' ? 'edit' : 'read')
  })
  elements.pushButton.addEventListener('click', () => {
    showToast('推送功能尚未实现（后续任务提供）', 'info')
  })
}

function bootstrap(): void {
  buildDom()
  // F2：模块顶层读设置失败不允许只留 console——此时 DOM 已就绪，补一条用户可见 toast
  if (settingsReadError) {
    showToast(`本地设置读取失败，已使用空设置：${settingsReadError}`, 'error')
    settingsReadError = null
  }
  settingsPanel = createSettingsPanel(app.settings, handleSaveSettings)
  elements?.settingsSlot.appendChild(settingsPanel.element)
  wireToolbar()
  updateChrome()
  void refreshTree()
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap)
} else {
  bootstrap()
}
