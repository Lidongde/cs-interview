/**
 * HarmonyMD 应用壳（Task 7）+ 题目目录（Task 8）。
 *
 * 结构：#sidebar（仓库 .md 树 + 题目目录）+ #main（工具栏 / 设置面板 / 编辑区）。
 *
 * 与上游模块的接口对齐（全部按源码实际导出使用，未杜撰）：
 * - api/github.ts: githubClient(token) → { listTree(repo, branch), getFileRaw(repo, path, ref),
 *   putFile(repo, path, content, sha, message, branch) → { sha, htmlUrl } }
 * - api/types.ts:  TreeEntry { path, type, size?, sha } / FileDoc { path, sha, content }
 * - state/settings.ts: loadSettings() / saveSettings(s) / Settings
 * - state/drafts.ts: draftKey(repo, branch, path) / saveDraft(k, content) /
 *   loadDraft(k) → string | null（null=无草稿）/ clearDraft(k)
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
 * 范围：已含题目目录与锚点跳转（T8）、草稿自动保存与恢复横幅（T9）、
 * 一键回推与变更摘要（T10）；不含冲突横幅（T11）。
 */

import { githubClient, ConflictError, arrayBufferToBase64 } from './api/github'
import type { CommitResult, FileDoc } from './api/types'
import type { EditorAdapter, EditorMode } from './editor/adapter'
import { createMilkdownAdapter, createVditorAdapter } from './editor/adapter'
import { chosenAdapter } from './editor/pick'
import {
  mountStaticPreview,
  nextDetailsOpenState,
  setAllDetailsOpen,
} from './editor/preview'
import { createRenderGate } from './editor/render-gate'
import { escapeMathBlockDelimiters } from './markdown/sanitize'
import { buildCommitMessage, loadSettings, saveSettings } from './state/settings'
import type { Settings } from './state/settings'
import { clearDraft, draftKey, loadDraft, saveBackup, saveDraft } from './state/drafts'
import { showToast } from './ui/toast'
import { warnIfRenderIncomplete } from './ui/render-check'
import { createSettingsPanel } from './ui/settings'
import type { SettingsPanel } from './ui/settings'
import { pickMarkdownEntries, renderTree } from './ui/tree'
import { extractTocEntries, jumpToHeading, renderToc } from './ui/toc'
import { debounce } from './util/debounce'
import { countLineChanges } from './util/lineDelta'
import { normalizeEol } from './util/eol'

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
.harmonymd-draft-banner { display: none; align-items: center; gap: 8px; padding: 8px 12px; background: #fff7e6; border-bottom: 1px solid #f5e0b3; color: #8a5a00; font-size: 12.5px; flex-wrap: wrap; }
.harmonymd-draft-banner.harmonymd-visible { display: flex; }
.harmonymd-draft-banner-text { flex: 1 1 auto; min-width: 220px; line-height: 1.6; }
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
.harmonymd-tree-dir-btn { font-weight: 600; color: #374151; }
.harmonymd-tree-sublist { margin-left: 14px; padding-left: 2px; border-left: 1px solid #e5e7eb; }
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
.harmonymd-render-status { font-size: 12.5px; color: #2563eb; font-weight: 600; display: none; }
.harmonymd-render-status.harmonymd-rendering { display: inline; }
.harmonymd-tree-busy { pointer-events: none; opacity: .55; }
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
  draftBanner: HTMLElement
  draftBannerMessage: HTMLElement
  conflictBanner: HTMLElement
  conflictBannerMessage: HTMLElement
  editor: HTMLElement
  guide: HTMLElement
  fileStatus: HTMLElement
  settingsSlot: HTMLElement
  settingsButton: HTMLButtonElement
  modeButton: HTMLButtonElement
  pushButton: HTMLButtonElement
  /** 读态一键展开/收起全部折叠块（perf 裁决：details 默认收起的可达性兜底） */
  detailsButton: HTMLButtonElement
  /** 主区「渲染中…」提示（挂载期防护，perf 必做 1） */
  renderStatus: HTMLElement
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

/**
 * 创建主区顶部的「检测到未推送草稿」横幅（Task 9）。
 *
 * 普通 DOM（跟随 ui/settings.ts 的纯 DOM 风格），不用弹窗；
 * 默认隐藏（.harmonymd-visible 控制显隐），按钮监听由 buildDom 注册一次。
 */
function createDraftBanner(): {
  root: HTMLElement
  message: HTMLElement
  keepBtn: HTMLButtonElement
  remoteBtn: HTMLButtonElement
} {
  const root = document.createElement('div')
  root.className = 'harmonymd-draft-banner'
  root.setAttribute('aria-label', '未推送草稿提示')

  const message = document.createElement('span')
  message.className = 'harmonymd-draft-banner-text'

  const keepBtn = document.createElement('button')
  keepBtn.type = 'button'
  keepBtn.className = 'harmonymd-btn harmonymd-btn-primary'
  keepBtn.textContent = '继续草稿'

  const remoteBtn = document.createElement('button')
  remoteBtn.type = 'button'
  remoteBtn.className = 'harmonymd-btn'
  remoteBtn.textContent = '用远端'

  root.appendChild(message)
  root.appendChild(keepBtn)
  root.appendChild(remoteBtn)
  return { root, message, keepBtn, remoteBtn }
}

/**
 * 创建主区顶部的冲突处理结果横幅（Task 11）：信息型（无恢复动作），
 * 复用草稿横幅的布局样式，独占一行、可同时与草稿横幅并存。
 */
function createConflictBanner(): { root: HTMLElement; message: HTMLElement; closeBtn: HTMLButtonElement } {
  const root = document.createElement('div')
  root.className = 'harmonymd-draft-banner'
  root.setAttribute('aria-label', '冲突处理结果提示')

  const message = document.createElement('span')
  message.className = 'harmonymd-draft-banner-text'

  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'harmonymd-btn'
  closeBtn.textContent = '知道了'

  root.appendChild(message)
  root.appendChild(closeBtn)
  return { root, message, closeBtn }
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

  // 草稿横幅（Task 9）：主区顶部（工具栏上方）。按钮监听只在这里注册一次，
  // 之后显示/隐藏只改文案与 class，不重复绑定
  const main = requireElement<HTMLElement>('harmonymd-main')
  const banner = createDraftBanner()
  main.insertBefore(banner.root, main.firstChild)
  banner.keepBtn.addEventListener('click', () => {
    void restoreDraftFromBanner()
  })
  banner.remoteBtn.addEventListener('click', discardDraftFromBanner)

  // 冲突横幅（Task 11）：在草稿横幅之上（冲突结果比待决草稿更抢视线），独占一行；
  // 关闭按钮只在这里注册一次
  const conflictBanner = createConflictBanner()
  main.insertBefore(conflictBanner.root, banner.root)
  conflictBanner.closeBtn.addEventListener('click', hideConflictBanner)

  // perf 必做 1/裁决：工具栏动态插入两个控件（骨架不动）——
  // ①「展开/收起全部折叠块」按钮（读态 details 兜底）；②「渲染中…」状态提示。
  // 都插在 fileStatus（margin-left:auto 的右侧信息位）之前
  const toolbar = requireElement<HTMLElement>('harmonymd-toolbar')
  const fileStatusNode = requireElement<HTMLElement>('harmonymd-file-status')
  const detailsButton = document.createElement('button')
  detailsButton.id = 'harmonymd-btn-details'
  detailsButton.type = 'button'
  detailsButton.className = 'harmonymd-btn'
  detailsButton.textContent = '展开全部折叠块'
  const renderStatus = document.createElement('span')
  renderStatus.id = 'harmonymd-render-status'
  renderStatus.className = 'harmonymd-render-status'
  toolbar.insertBefore(detailsButton, fileStatusNode)
  toolbar.insertBefore(renderStatus, fileStatusNode)

  elements = {
    root: requireElement<HTMLElement>('harmonymd-root'),
    sidebar,
    tree: requireElement<HTMLElement>('harmonymd-tree'),
    treeMessage: requireElement<HTMLElement>('harmonymd-tree-message'),
    treeMeta: requireElement<HTMLElement>('harmonymd-tree-meta'),
    toc: toc.list,
    tocMessage: toc.message,
    tocMeta: toc.meta,
    draftBanner: banner.root,
    draftBannerMessage: banner.message,
    conflictBanner: conflictBanner.root,
    conflictBannerMessage: conflictBanner.message,
    editor: requireElement<HTMLElement>('harmonymd-editor'),
    guide: requireElement<HTMLElement>('harmonymd-guide'),
    fileStatus: requireElement<HTMLElement>('harmonymd-file-status'),
    settingsSlot: requireElement<HTMLElement>('harmonymd-settings-slot'),
    settingsButton: requireElement<HTMLButtonElement>('harmonymd-btn-settings'),
    modeButton: requireElement<HTMLButtonElement>('harmonymd-btn-mode'),
    pushButton: requireElement<HTMLButtonElement>('harmonymd-btn-push'),
    detailsButton,
    renderStatus,
  }

  // 图片上传（Task 12）：编辑容器 capture 阶段接 paste/drop/dragover，先于编辑器内核；
  // 只在这里注册一次，处理器读 live state（mode/path/settings/pushOrigin），与挂载、切换无关
  elements.editor.addEventListener('paste', onEditorImageCapture, true)
  elements.editor.addEventListener('drop', onEditorImageCapture, true)
  elements.editor.addEventListener('dragover', onEditorDragOverCapture, true) // 仅带 image 时放行 drop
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
  // 回到引导页即无活动文档：草稿/冲突横幅不得残留；推送来源快照同样失效
  hideDraftBanner()
  hideConflictBanner()
  pushOrigin = null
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
  // 修复 1：read 态不再依赖编辑器实例（走静态渲染），只要有活动文档就允许切换；
  // 切换进行中（read↔edit 都要重挂容器）或任何渲染（挂载）在途时强制禁用防连点
  elements.modeButton.disabled =
    !app.state.path || modeToggleInFlight || renderGate.busy
  elements.modeButton.textContent = mode === 'read' ? '切换到编辑' : '切换到阅读'
  elements.modeButton.title = modeToggleInFlight
    ? '正在切换模式…'
    : renderGate.busy
      ? '正在渲染…'
      : `当前模式：${mode === 'read' ? '阅读（静态渲染）' : '编辑（IR）'}`
  // 推送按钮：仅 dirty 时可用（计划 Step 1 门控）；推送进行中或渲染在途强制禁用（防双击）
  elements.pushButton.disabled = !app.state.dirty || pushInFlight || renderGate.busy
  elements.pushButton.title = pushInFlight
    ? '正在推送…'
    : app.state.dirty
      ? '推送修改到仓库'
      : '无未保存修改：编辑内容后此处可用'
  // 读态 details 兜底按钮：仅读态且有活动文档可用；渲染在途同样禁用
  elements.detailsButton.disabled =
    app.state.mode !== 'read' || !app.state.path || renderGate.busy
  elements.detailsButton.title = '批量展开/收起正文中的 <details> 折叠块（读态）'
  updateFileStatus()
}

function destroyAdapter(): void {
  if (app.adapter) {
    app.adapter.destroy()
    app.adapter = null
  }
}

/* ---------------- read/edit 切换（修复 1：读态静态渲染） ---------------- */

/** read/edit 切换的判定口径（纯函数，供 node 单测） */
export interface ModeToggleInput {
  mode: EditorMode
  next: EditorMode
  /** 是否有活动文档（app.state.path 非空） */
  hasDocument: boolean
  /** 编辑态是否产生了未推送修改 */
  dirty: boolean
  /** 上一次切换是否仍在进行（挂载未 settle） */
  transitioning: boolean
}

/** 切换计划：allow=放行；flushDraft=离开编辑态前同步落草稿；toastDraftSaved=落草稿后提示 */
export interface ModeTogglePlan {
  allow: boolean
  flushDraft: boolean
  toastDraftSaved: boolean
}

/**
 * read/edit 切换的统一口径：
 * - 无文档 / 切换进行中 / 同态重复点击 → 不放行；
 * - read→edit：重挂编辑器（IR），读态没有可编辑内容、无需 flush；
 * - edit→read：销毁 IR 前把脏内容同步落草稿（编辑器即将不复存在），
 *   落了草稿就提示「未推送修改已存草稿」。
 */
export function planModeToggle(input: ModeToggleInput): ModeTogglePlan {
  const denied: ModeTogglePlan = { allow: false, flushDraft: false, toastDraftSaved: false }
  if (!input.hasDocument) return denied
  if (input.transitioning) return denied
  if (input.next === input.mode) return denied
  if (input.next === 'edit') return { allow: true, flushDraft: false, toastDraftSaved: false }
  return { allow: true, flushDraft: input.dirty, toastDraftSaved: input.dirty }
}

/** 模式切换进行中标记：容器重挂未 settle 前忽略再次点击（防连点） */
let modeToggleInFlight = false

/**
 * 挂载期互斥闸门（perf 必做 1，纯逻辑在 editor/render-gate.ts）：
 * 同一时刻只允许一个渲染（读态 preview / 编辑态 IR 挂载）在途。
 * seq 守卫只丢弃过期结果、不取消进行中的工作——ir 单次挂载是 1.9–3.3s 的
 * 主线程长任务，并发堆叠会串行放大到页面无响应；闸门把在途期间到达的
 * 打开请求记为待渲染项（覆盖语义，最新获胜），在途渲染结束后立即接力。
 * 模式切换与草稿恢复挂载同样经闸门占坑，防「切换 + 打开」叠加。
 */
const renderGate = createRenderGate()

/** 挂载期防护（perf 必做 1）：树点击禁用（视觉置灰）+ 主区「渲染中…」提示 */
function setRenderBusy(busy: boolean): void {
  if (!elements) return
  elements.tree.classList.toggle('harmonymd-tree-busy', busy)
  elements.renderStatus.classList.toggle('harmonymd-rendering', busy)
  updateChrome()
}

/**
 * 模式切换（修复 1 后不再是 adapter.setMode 的轻量转发）：
 * - read→edit：重挂编辑器实例（IR），成功后 toast「已进入编辑模式」；
 * - edit→read：先同步落草稿（适配器还活着），再销毁 IR、静态重渲染；
 * - 失败一律 toast 并尽量保持一个可用画面（编辑挂载失败回退读态）。
 */
function setMode(next: EditorMode): void {
  if (!elements) return
  const plan = planModeToggle({
    mode: app.state.mode,
    next,
    hasDocument: app.state.path !== '',
    dirty: app.state.dirty,
    transitioning: modeToggleInFlight,
  })
  if (!plan.allow) return
  // perf 必做 1：渲染（挂载）在途时拒绝切换——切换挂载与在途渲染叠加会
  // 把主线程长任务串行放大；排队切换语义也别扭（切换目标模式可能已变），直接拒绝
  if (renderGate.busy) {
    showToast('正在渲染，请稍候再切换模式', 'info', 2500)
    return
  }
  renderGate.tryEnter()
  setRenderBusy(true)
  modeToggleInFlight = true
  // 占住打开序号槽位：切换挂载期间任何在途 openFile 都失效
  const seq = ++openSeq
  updateChrome()
  const switching = next === 'edit' ? switchToEdit(seq) : switchToRead(plan, seq)
  void switching.finally(() => {
    modeToggleInFlight = false
    // M-1 注释改实：树 busy 仅 pointer-events:none——键盘/编程路径仍可触发
    // openFile→queue，此处 leave 取到的 pending 由下方接力逻辑处理；
    // 切换自身不排队（拒绝语义），leave 正常返回 null，顺手释放保持口径统一
    const pending = renderGate.leave()
    setRenderBusy(false)
    if (pending !== null) void openFile(pending)
    updateChrome()
  })
}

/** read→edit：用 loadedContent 重挂编辑器；失败回退读态静态渲染 */
async function switchToEdit(seq: number): Promise<void> {
  const content = app.state.loadedContent
  // 先落模式再挂载：挂载核心按当前模式初始化适配器（且 onChange 的 dirty 门控生效）
  app.state.mode = 'edit'
  const ok = await mountEditorInstance(content, seq)
  if (!ok) {
    // 失败保持读态画面：mountEditorInstance 已清理容器并 toast
    if (seq !== openSeq) return
    app.state.mode = 'read'
    try {
      await mountStaticPreview(elements!.editor, content)
    } catch {
      /* 渲染失败极罕见；容器已空且已 toast 挂载失败，不再叠加 */
    }
    return
  }
  if (seq !== openSeq) return
  // I-1：read→edit 重挂后重新检查草稿横幅，与打开文件成功后同一口径
  // （切模式会销毁旧编辑器实例，旧横幅语义已随 openFile 的 hideDraftBanner 清掉）
  showDraftBannerIfAny(content)
  updateChrome()
  showToast('已进入编辑模式', 'info', 2500)
}

/** edit→read：先同步落草稿（适配器还活着），再销毁 IR、静态重渲染 */
async function switchToRead(plan: ModeTogglePlan, seq: number): Promise<void> {
  const content = app.state.loadedContent
  if (plan.flushDraft) {
    try {
      flushDraftSave()
    } catch (err) {
      // M-4：草稿落盘失败（如 localStorage 配额）不得悬在闸门里——toast 后中止
      // 切换并保持编辑态（IR 实例未销毁，用户可重试）；外层 finally 仍会释放 renderGate
      showToast(`草稿保存失败，已取消切换：${errText(err)}`, 'error')
      return
    }
  }
  // 读态不再依赖编辑器实例：销毁 IR（与打开新文件同一口径）
  destroyAdapter()
  if (elements) elements.editor.replaceChildren()
  // 读态没有未保存修改的概念（内容=loadedContent）
  if (app.state.dirty) app.state.dirty = false
  try {
    await mountStaticPreview(elements!.editor, content)
  } catch (err) {
    showToast(`切换到阅读失败：${errText(err)}`, 'error')
    return
  }
  if (seq !== openSeq) return
  app.state.mode = 'read'
  // 新内容挂载完成：折叠块回到默认收起（GitHub 语义），按钮文案同步复位
  resetDetailsButton()
  if (plan.toastDraftSaved) showToast('未推送修改已存草稿', 'success', 2500)
  updateChrome()
  // 兜底：目录条目数 > DOM 标题数 → 渲染不完整告警（近似口径，见 ui/render-check.ts）
  checkPreviewRenderCompleteness(elements!.editor, content)
  // 目录与读态内容一致，无需重算；但读态渲染完成后再对齐一次无妨——
  // 直接沿用现有目录（同一份内容），避免 6024 行文档重复 extractTocEntries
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

/**
 * 读态预览挂载后的渲染完整性兜底检测（近似告警，不阻断任何操作）。
 *
 * 口径：目录条目数（extractTocEntries）> DOM 标题数（h1~h6）→ 判定「渲染不完整」，
 * toast + console.warn 提示用户可能存在未闭合语法（如行首孤立 $$ 被 Lute 当成
 * 块级公式开头吞掉余下文档）。
 *
 * 近似性：jumpToHeading 匹配前会做归一化（去空白、去 * _ ` ~），目录条目与标题
 * 文本并非严格一一对应，因此本检测只是近似告警，详见 ui/render-check.ts 头注释。
 */
function checkPreviewRenderCompleteness(host: HTMLElement, content: string): void {
  try {
    warnIfRenderIncomplete(host, extractTocEntries(content).length)
  } catch (err) {
    // 兜底检测自身的异常不得影响正常打开/切换流程
    console.warn('[harmonymd] 渲染完整性检测失败', err)
  }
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
  // Task 9：edit 态输入 → 防抖 800ms 写草稿（与目录刷新同一防抖约定；
  // 共用 handleEditorChange 这一个 onChange 入口，不新增监听）
  requestDraftSave()
}

/* ---------------- 草稿自动保存与恢复横幅（Task 9） ---------------- */

/**
 * 「检测到未推送草稿」横幅显示判定（纯函数，供 node 单测）。
 *
 * 仅当草稿存在、非空且与远端内容不同时返回 true：
 * - draft === null：该文件没有草稿；
 * - draft === ''：空草稿视同没有草稿（localStorage 里没有有意义的内容）；
 * - draft === loadedContent：草稿与远端一致，无需打扰用户。
 */
export function shouldShowDraftBanner(
  draft: string | null,
  loadedContent: string,
): draft is string {
  return draft !== null && draft !== '' && draft !== loadedContent
}

/**
 * 横幅当前指向的草稿上下文；null = 横幅未显示。
 * 恢复/丢弃都以展示时的快照为准（key + 当时远端内容），不依赖点击瞬间的
 * state，避免展示到点击之间状态被其他流程改写导致语义漂移。
 */
let draftBannerContext: { key: string; remoteContent: string } | null = null

/** 横幅上下文只读访问：node 单测无 DOM，用 context 是否置位断言横幅出现/未出现 */
export function readDraftBannerContext(): { key: string; remoteContent: string } | null {
  return draftBannerContext
}

/** 草稿保存防抖时长（与目录刷新同一约定：800ms，见 util/debounce.ts） */
const DRAFT_SAVE_DEBOUNCE_MS = 800

/**
 * 草稿写入请求：登记时对「草稿键 + 内容」做快照（评审 I-1/M-1 选型 b）。
 *
 * 键与内容在同一时刻从同一份 app.state 成对构造，写入时不再读适配器、
 * 也不再读当前 state——因此销毁适配器（挂载竞态窗口）、切换文件、
 * 修改设置都不会让写入串键或丢写：快照写的就是登记时那份文件↔内容对应关系。
 */
export interface DraftSaveRequest {
  key: string
  content: string
  /** 登记时刻（Date.now()）：推送成功后只清早于推送开始的旧快照（见 handlePushButton） */
  at: number
}

/** 最近一次排队的草稿写入请求（防抖任务触发时读取） */
let draftSaveRequest: DraftSaveRequest | null = null

function saveDraftNow(req: DraftSaveRequest): void {
  try {
    saveDraft(req.key, req.content)
  } catch (err) {
    // localStorage 可能抛 QuotaExceededError 等：落 toast，不静默（红线）
    showToast(`草稿保存失败：${errText(err)}`, 'error')
  }
}

/** 从当前状态构造快照；适配器缺失或 getMarkdown 失败时返回 null（不登记） */
function buildDraftSaveRequest(): DraftSaveRequest | null {
  const key = currentDraftKey()
  const adapter = app.adapter
  if (!key || !adapter) return null
  let content: string
  try {
    content = adapter.getMarkdown()
  } catch (err) {
    showToast(`草稿保存失败：${errText(err)}`, 'error')
    return null
  }
  return { key, content, at: Date.now() }
}

const scheduleDraftSave = debounce(() => {
  const req = draftSaveRequest
  draftSaveRequest = null
  // 不做失效丢弃：快照自洽（见 DraftSaveRequest 注释），迟到落盘正是 I-1 丢写窗口的补救
  if (!req) return
  saveDraftNow(req)
}, DRAFT_SAVE_DEBOUNCE_MS)

/** 由 handleEditorChange（edit 态门控内）调用：登记内容快照并排防抖任务 */
export function requestDraftSave(): void {
  const req = buildDraftSaveRequest()
  if (!req) return
  draftSaveRequest = req
  scheduleDraftSave()
}

/** 打开新文件前调用：把当前快照立即落盘，避免防抖窗口内的编辑丢失 */
export function flushDraftSave(): void {
  const req = draftSaveRequest
  draftSaveRequest = null
  if (!req) return
  saveDraftNow(req)
}

function currentDraftKey(): string | null {
  const { repo, branch, path } = app.state
  if (!repo || !path) return null
  return draftKey(repo, branch, path)
}

/** 打开文件成功后检查本地草稿：与远端内容不同才显示横幅。读 localStorage 失败 → toast，不静默 */
export function showDraftBannerIfAny(loadedContent: string): void {
  hideDraftBanner()
  const key = currentDraftKey()
  if (!key) return
  let draft: string | null = null
  try {
    draft = loadDraft(key)
  } catch (err) {
    showToast(`读取本地草稿失败：${errText(err)}`, 'error')
    return
  }
  if (!shouldShowDraftBanner(draft, loadedContent)) return
  showDraftBanner(key, loadedContent)
}

function showDraftBanner(key: string, remoteContent: string): void {
  // 先置展示快照、再守卫 DOM 更新：快照是横幅语义的来源（恢复/丢弃都以它为准），
  // node 单测无 elements 时也用它断言「横幅出现/未出现」
  draftBannerContext = { key, remoteContent }
  if (!elements) return
  elements.draftBannerMessage.textContent =
    '检测到未推送草稿：本地保存的内容与远端不同。点「继续草稿」恢复编辑，点「用远端」丢弃本地草稿。'
  elements.draftBanner.classList.add('harmonymd-visible')
}

function hideDraftBanner(): void {
  draftBannerContext = null
  if (!elements) return
  elements.draftBannerMessage.textContent = ''
  elements.draftBanner.classList.remove('harmonymd-visible')
}

function showConflictBanner(text: string): void {
  if (!elements) return
  elements.conflictBannerMessage.textContent = text
  elements.conflictBanner.classList.add('harmonymd-visible')
}

function hideConflictBanner(): void {
  if (!elements) return
  elements.conflictBannerMessage.textContent = ''
  elements.conflictBanner.classList.remove('harmonymd-visible')
}

// ---------------------------------------------------------------------------
// 图片上传入库（Task 12）：编辑容器 paste/drop 捕获图片 → PUT assets/ → 插入引用。
// 纪律：失败只 toast 不插入不留占位符；Date.now 前缀使命名冲突实际不可能，
// 冲突（422/409）不重试；上传期间不锁编辑器（独立 PUT、不同路径，与推送并发无害）。
// ---------------------------------------------------------------------------

/** 计划钉死的提交文案 */
const IMAGE_COMMIT_MESSAGE = 'docs: add image via HarmonyMD'

/**
 * 文件名净化：去目录（/ 与 \）、非法字符折叠为 '-'（保留中文等 Unicode 字母
 * 数字与 . _ -，扩展名整段保留）、空名兜底 'image'。
 */
export function sanitizeImageName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  const cleaned = base.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|[-]+$/g, '')
  return /\p{L}|\p{N}/u.test(cleaned) ? cleaned : 'image'
}

/** 文档路径 → 图片资产目录：最后一个 '/' 前缀 + 'assets'；根文档返回 'assets' */
export function dirAssetsPath(docPath: string): string {
  const slash = docPath.lastIndexOf('/')
  return slash === -1 ? 'assets' : `${docPath.slice(0, slash)}/assets`
}

/** 从 paste/drop 事件提取图片文件（files 优先，items 兜底）；非 image 不收集 */
function extractImageFiles(e: Event): File[] {
  const transfer = (e as ClipboardEvent).clipboardData ?? (e as DragEvent).dataTransfer
  const out: File[] = []
  if (!transfer) return out
  for (const f of Array.from(transfer.files)) {
    if (f.type.startsWith('image/')) out.push(f)
  }
  if (out.length === 0) {
    for (const item of Array.from(transfer.items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile()
        if (f) out.push(f)
      }
    }
  }
  return out
}

/** 守卫：仅 edit 态 + 有 doc + repo/branch/token 齐备才处理 */
function imageUploadAllowed(): boolean {
  const { token, repo, branch } = app.settings
  return app.state.mode === 'edit' && !!app.state.path && !!token && !!repo && !!branch
}

/**
 * paste/drop 捕获处理器（capture 阶段，先于编辑器内核）。
 * 非 image 项或守卫不齐 → 不拦截不提示，交还默认行为；
 * 有 image 且守卫齐但来源失配（跨仓，含来源为空）→ 拒绝上传并 toast（同时挡掉
 * 默认粘贴，否则 vditor 会把图片嵌成 base64）；
 * 来源匹配 → preventDefault（drop 还挡住浏览器直接打开文件）并上传。
 */
export function onEditorImageCapture(e: Event): void {
  const files = extractImageFiles(e)
  if (files.length === 0 || !imageUploadAllowed()) return
  // 跨仓防线（对齐推送流 checkPushOrigin）：改 repo/branch 不重开文件时拒绝上传，
  // 防止图片 PUT 进新仓的老文档目录、引用却指向老仓（网页渲染永久裂链）
  const originIssue = checkPushOrigin(pushOrigin, {
    repo: app.settings.repo ?? '',
    branch: app.settings.branch ?? '',
  })
  if (originIssue) {
    e.preventDefault()
    showToast('仓库配置已变更，请重新打开文件后再上传', 'error')
    return
  }
  e.preventDefault()
  void uploadImageFiles(files)
}

/**
 * dragover 捕获处理器：仅当拖拽携带 image 文件时 preventDefault——这是 drop 的
 * 准入信号（不拦则浏览器对拖入文件执行默认打开，我们的 drop 处理器拿不到控制权）；
 * 无 image 项不拦截，文本/链接拖放行为不变。与 paste/drop 同点注册。
 */
function onEditorDragOverCapture(e: Event): void {
  if (extractImageFiles(e).length === 0) return
  e.preventDefault()
}

/**
 * 逐个（顺序、不并行）上传图片并在成功后于光标处插入引用。
 * seqAtUpload / originAtUpload 仅测试注入（与 handleConflict.ctx.seqAtPush 同款口径）：
 * 省略时捕获当前 openSeq 与模块 pushOrigin。await 返回后做在途复检——
 * seq 失配 / 已切阅读态 / 来源失配（含来源为空）任一命中则图片已入库但不插入
 * （明示远端路径），绝不把引用写进已变更的文档上下文。
 */
export async function uploadImageFiles(
  files: File[],
  seqAtUpload?: number,
  originAtUpload: PushOrigin | null = pushOrigin,
): Promise<void> {
  const { repo, branch, token } = app.settings
  const client = githubClient(token ?? '')
  for (const file of files) {
    const name = `${Date.now()}-${sanitizeImageName(file.name)}`
    const dir = dirAssetsPath(app.state.path ?? '')
    let bytes: ArrayBuffer
    try {
      bytes = await file.arrayBuffer()
    } catch (err) {
      showToast(`图片读取失败：${errText(err)}；未插入引用`, 'error')
      continue
    }
    const seq = seqAtUpload ?? openSeq
    try {
      await client.putFile(
        repo,
        `${dir}/${name}`,
        arrayBufferToBase64(bytes),
        '',
        IMAGE_COMMIT_MESSAGE,
        branch,
        { rawContentBase64: true },
      )
    } catch (err) {
      // 上传失败（含 422/409）：只 toast、不插入 markdown、不留占位符、不重试
      showToast(`图片上传失败（${dir}/${name}）：${errText(err)}；未插入引用`, 'error')
      continue
    }
    if (seq !== openSeq || !app.adapter) {
      showToast(`图片已入库但文档已切换：${dir}/${name}`, 'info')
      continue
    }
    // 在途纪律：RTT 内切阅读态 → 程序化插入会绕过 handleEditorChange 的 mode 门控
    // （dirty 不置、草稿不存，引用悬空不可推送），保守不插入
    if (app.state.mode !== 'edit') {
      showToast(`图片已入库但已切至阅读态，未插入引用：${dir}/${name}`, 'info')
      continue
    }
    // 跨仓防线（对齐推送流）：上传 RTT 内改 repo/branch 不重开文件 → 图片已入上传
    // 时点目标仓，但引用写进老文档会在新仓渲染成裂链；来源为空同样拒绝
    const originIssue = checkPushOrigin(originAtUpload, {
      repo: app.settings.repo ?? '',
      branch: app.settings.branch ?? '',
    })
    if (originIssue) {
      showToast(`图片已入库但文档上下文已变更，未插入引用：${dir}/${name}`, 'info')
      continue
    }
    try {
      app.adapter.insertAtCursor(`![](assets/${name})`)
    } catch (err) {
      showToast(`图片已入库，但插入引用失败：${dir}/${name}；${errText(err)}`, 'error')
    }
  }
}

/** 「继续草稿」：用草稿内容重建编辑器（复用 mountDocument 管线），恢复后 dirty=true */
async function restoreDraftFromBanner(): Promise<void> {
  const ctx = draftBannerContext
  if (!ctx || !app.state.path) return
  let draft: string | null = null
  try {
    draft = loadDraft(ctx.key)
  } catch (err) {
    showToast(`读取本地草稿失败：${errText(err)}`, 'error')
    return
  }
  if (!shouldShowDraftBanner(draft, ctx.remoteContent)) {
    // 草稿已被清空或已与远端一致：横幅失去意义，收起即可
    hideDraftBanner()
    return
  }
  // perf 必做 1：渲染在途时拒绝恢复（恢复也是一次完整挂载，叠加会放大长任务）
  if (renderGate.busy) {
    showToast('正在渲染，请稍候再恢复草稿', 'info', 2500)
    return
  }
  renderGate.tryEnter()
  setRenderBusy(true)
  // 走与 openFile 相同的挂载管线；递增序号使任何在途打开失效，本次重建占住槽位
  const seq = ++openSeq
  // 修复 1：mountDocument 按当前模式分流（read=静态渲染/edit=IR），
  // 「继续草稿」语义是回到编辑器，显式置 edit 态再挂载
  app.state.mode = 'edit'
  hideDraftBanner()
  // 丢弃恢复前旧编辑器的未落盘快照：用户显式选择了草稿内容，若放行迟到写入，
  // 恢复前输入的内容会在挂载完成后覆盖刚恢复的草稿键，造成编辑器与草稿不一致
  draftSaveRequest = null
  // M-R1：挂载失败兜底与 openFile 同构——mountDocument 内部 toast 后仍会以异常冒泡，
  // 不接住会变成 unhandled rejection，横幅已收起而文档处于半复位状态
  try {
    await mountDocument({ path: app.state.path, sha: app.state.sha, content: draft }, seq)
  } catch (err) {
    showToast(`草稿恢复失败：${errText(err)}`, 'error')
  } finally {
    // 与 openFile 同口径：释放闸门并接力排队项（恢复路径拒绝排队语义下正常为 null）
    const pending = renderGate.leave()
    setRenderBusy(false)
    if (pending !== null) void openFile(pending)
  }
  if (seq !== openSeq) return
  // 挂载失败：mountDocument 已复位状态并 toast，这里不得再补写状态
  if (!app.adapter || !app.state.path) return
  // mountDocument 把 doc.content（=草稿）记成了 loadedContent；拨回远端内容，
  // 并置 dirty=true（草稿≠远端 → 推送按钮按既有 dirty 门控变为可用）
  app.state.loadedContent = ctx.remoteContent
  app.state.dirty = true
  updateChrome()
  // 目录已在 mountDocument 内按草稿内容渲染（renderTocFor(doc.content)），无需重复
}

/** 「用远端」：清掉本地草稿、保持远端内容、横幅消失 */
function discardDraftFromBanner(): void {
  const ctx = draftBannerContext
  if (!ctx) return
  try {
    clearDraft(ctx.key)
  } catch (err) {
    // 清理失败时保留横幅：用户仍可点「继续草稿」取回内容
    showToast(`丢弃本地草稿失败：${errText(err)}`, 'error')
    return
  }
  // 丢弃在途快照：刚被用户明确丢弃的草稿，不应被防抖窗口内的迟到写入悄悄复原
  draftSaveRequest = null
  hideDraftBanner()
  showToast('已丢弃本地草稿，当前显示远端内容', 'success')
}

/* ---------------- 一键回推与变更摘要（Task 10） ---------------- */

/** 推送来源身份 */
export interface PushOrigin {
  repo: string
  branch: string
}

/**
 * 文档来源快照：mountDocument 成功时记录当前文档来自哪个 repo@branch。
 * 推送前与 live state 比对：设置在打开文件之后被改过（跨仓/跨分支）则拒绝推送，
 * 防止把 A 仓文件的内容经 B 仓凭据推到 B 仓（T9 评审 M-2 的落地）。
 */
let pushOrigin: PushOrigin | null = null

/**
 * 跨仓推送判定（纯函数，供 node 单测）。
 *
 * 返回 null = 允许推送；返回字符串 = 拒绝原因（用户可见文案）。
 * 来源快照为 null（无成功挂载记录）同样拒绝：宁可多一次重新打开文件，
 * 不可把内容推到未经确认的仓库分支。
 */
export function checkPushOrigin(origin: PushOrigin | null, live: PushOrigin): string | null {
  if (!origin) return '无法确认文件来源，请重新打开文件后再推送'
  if (origin.repo !== live.repo || origin.branch !== live.branch) {
    return `文件来自 ${origin.repo}@${origin.branch}，当前设置已改为 ${live.repo}@${live.branch}，请重新打开文件后再推送`
  }
  return null
}

/** 推送成功 toast 文案（纯函数，供单测）：「已推送：+A −B 行」 */
export function formatPushSummary(changes: { added: number; removed: number }): string {
  return `已推送：+${changes.added} −${changes.removed} 行`
}

/**
 * 推送落位决策（纯函数，供单测）：putFile 成功后决定「状态落位 + 草稿清除」怎么做。
 *
 * 草稿门控清除的理由（评审 I-1）：推送在途期间可能出现未发送增量——
 * 「继续草稿」恢复（同一 sha 重建编辑器为草稿内容）或用户继续输入。
 * 此时清掉草稿会丢增量、置 dirty=false 会违反「editor == loadedContent
 * 才允许 dirty=false」不变式；保留的草稿在重开文件时横幅语义依然正确
 * （draft ≠ 远端 → 提示属实）。liveContent 读不到（adapter 已空或
 * getMarkdown 抛错）时同样保守保留。
 */
export interface PushLandingDecision {
  /** 是否把推送结果落进本地状态（loadedContent / dirty=false） */
  updateLocalState: boolean
  /**
   * 是否把 state.sha 同步为推送结果 sha。凡 sameDoc=true 分支一律 true：
   * push 结果对同文档路径是权威事实，不同步会让下次推送用旧 sha 必吃 409；
   * 同文件增量分支只同步 sha、不动 loadedContent/dirty（delta 语义不破坏）。
   */
  syncSha: boolean
  /** 是否清除该文件的本地草稿 */
  clearDraft: boolean
  /** 未落位/保留草稿时的用户可见说明；null = 一切正常，无需附加说明 */
  caveat: string | null
}

export function decidePushLanding(
  sameDoc: boolean,
  liveContent: string | null,
  pushedContent: string,
): PushLandingDecision {
  if (!sameDoc) {
    return {
      updateLocalState: false,
      syncSha: false,
      clearDraft: false,
      caveat: '文件已在推送期间切换，本地状态未更新、草稿已保留',
    }
  }
  if (liveContent === null) {
    return {
      updateLocalState: false,
      syncSha: true,
      clearDraft: false,
      caveat: '无法读取当前编辑内容，本地状态未更新、草稿已保留',
    }
  }
  if (liveContent !== pushedContent) {
    return {
      updateLocalState: false,
      syncSha: true,
      clearDraft: false,
      caveat: '检测到推送后的本地增量，本地状态未更新、草稿已保留',
    }
  }
  return { updateLocalState: true, syncSha: true, clearDraft: true, caveat: null }
}

/** 在途草稿快照是否早于推送开始（早于 → 推送成功后丢弃，防复活过期草稿） */
export function shouldDropPendingDraft(at: number, pushStartedAt: number): boolean {
  return at <= pushStartedAt
}

/** 推送进行中标志：与 updateChrome 的按钮禁用联动（防双击） */
let pushInFlight = false

/**
 * 推送当前文件到远端。
 *
 * 竞态方案（在途判定兜底）：repo/branch/path/sha/loadedContent/content 全部在
 * 点击瞬间捕获为常量；await 返回后按五元组（四元组 + openSeq）判定是否仍是
 * 「同一文件、同一基线、同一挂载」——openSeq 兜住「继续草稿恢复」这类同 sha
 * 重建编辑器的场景（评审 I-1）。同文档时再比对编辑器实时内容与推送内容：
 * 一致才清草稿并落位（decidePushLanding），有增量/读不到/已切换则保守保留
 * 草稿、不动本地状态，并 toast 说明。
 * 草稿快照按登记时刻（at）清理：只丢早于推送开始的旧快照，防止复活过期草稿。
 * putFile 网络流不做自动化测试（mock fetch 成本高），靠人工验收清单覆盖。
 */
async function handlePushButton(): Promise<void> {
  if (pushInFlight) return
  const { repo, branch, path, sha, loadedContent, dirty } = app.state
  const adapter = app.adapter
  if (!adapter || !path) {
    showToast('尚未打开文件，无法推送', 'error')
    return
  }
  if (!dirty) return // 按钮本就 disabled；防御性兜底（非失败，无需 toast）
  // 跨仓推送防护：文件来源与当前设置不一致 → 拒绝（文案由 checkPushOrigin 生成）
  const mismatch = checkPushOrigin(pushOrigin, { repo, branch })
  if (mismatch) {
    showToast(mismatch, 'error')
    return
  }
  if (!app.settings.token) {
    showToast('尚未配置 token，无法推送', 'error')
    return
  }
  let content: string
  try {
    content = adapter.getMarkdown()
  } catch (err) {
    showToast(`读取编辑内容失败：${errText(err)}`, 'error')
    return
  }
  const message = buildCommitMessage(app.settings.commitTemplate, path)
  // 空模板守卫：空 commit message 会被 GitHub 拒绝，提前给出可读错误
  //（设置面板对空白模板已有 fallback 兜底，此处为纵深防御）
  if (!message.trim()) {
    showToast('提交信息为空，请检查设置中的 Commit 模板', 'error')
    return
  }
  const pushStartedAt = Date.now()
  // openSeq 在 openFile / 「继续草稿」恢复时自增：推送在途期间发生过
  // 恢复或切换 → 五元组失配 → 保守跳过落位（评审 I-1）
  const seqAtPush = openSeq
  try {
    // 置位与首次刷新都在 try 内：任何意外抛错都由 finally 复位，按钮不会永久禁用
    pushInFlight = true
    updateChrome() // 立即禁用按钮（防双击）
    const result = await githubClient(app.settings.token).putFile(
      repo,
      path,
      content,
      sha,
      message,
      branch,
    )
    // 编辑器当前内容：adapter 已空或读取抛错 → null（decidePushLanding 保守处理）
    let liveContent: string | null = null
    try {
      liveContent = app.adapter ? app.adapter.getMarkdown() : null
    } catch {
      liveContent = null
    }
    // 五元组同文档判定：seq 兜住「继续草稿恢复」（同 sha 重建编辑器）这类
    // 四元组看不出的文档重建（评审 I-1）
    const sameDoc =
      openSeq === seqAtPush &&
      app.state.repo === repo &&
      app.state.branch === branch &&
      app.state.path === path &&
      app.state.sha === sha
    const landing = decidePushLanding(sameDoc, liveContent, content)
    // 只清早于推送开始的在途草稿快照：其内容先于本次推送捕获，放行会在
    // clearDraft 之后把旧内容写回草稿（复活过期草稿）；推送开始后的新输入
    // （at 更大）是真实的未推送增量，必须保留
    if (draftSaveRequest && shouldDropPendingDraft(draftSaveRequest.at, pushStartedAt)) {
      draftSaveRequest = null
    }
    const changes = countLineChanges(normalizeEol(loadedContent), normalizeEol(content))
    // 计划钉死顺序：toast 摘要 → clearDraft → 状态落位（dirty=false、loadedContent/sha）
    showToast(
      landing.caveat
        ? `${formatPushSummary(changes)}（${landing.caveat}）`
        : formatPushSummary(changes),
      'success',
    )
    if (landing.clearDraft) {
      try {
        clearDraft(draftKey(repo, branch, path))
      } catch (err) {
        // 清草稿失败不回滚推送（内容已上远端）；提示用户，状态照常落位
        showToast(`推送成功，但清理本地草稿失败：${errText(err)}`, 'error')
      }
    }
    // 凡同文档分支先同步远端 sha（decidePushLanding.syncSha）：增量分支只动
    // sha、不动 loadedContent/dirty，下次推送带新 sha，不会再吃 409
    if (landing.syncSha) {
      app.state.sha = result.sha
    }
    if (!landing.updateLocalState) return
    app.state.loadedContent = content
    app.state.dirty = false
    updateChrome()
    // result.htmlUrl 本轮不消费（计划：toast 不加链接）；后续任务可作「在 GitHub 查看」入口
  } catch (err) {
    if (err instanceof ConflictError) {
      // 冲突兜底（Task 11）：备份远端 + 带新 sha 覆盖 + 横幅。handleConflict
      // 内部各步自带守卫与失败文案；这里再包一层兜住编排自身的意外抛错，
      // 不允许变成 unhandled rejection。失败路径保留草稿、保持 dirty。
      try {
        await handleConflict({ repo, branch, path, sha, localContent: content, message, seqAtPush })
      } catch (fallbackErr) {
        showToast(`冲突处理失败：${errText(fallbackErr)}`, 'error')
      }
    } else {
      // 失败保留草稿、保持 dirty：不回滚任何状态（finally 恢复按钮可用性）
      showToast(`推送失败：${errText(err)}`, 'error')
    }
  } finally {
    pushInFlight = false
    updateChrome()
  }
}

/** 冲突兜底上下文：handlePushButton catch 命中 ConflictError 时用点击时捕获的快照调用 */
export interface ConflictContext {
  repo: string
  branch: string
  path: string
  /** 推送捕获的基线 sha（同文档判定，语义同 handlePushButton） */
  sha: string
  /** 推送捕获的本地内容（覆盖流的「本地获胜」内容） */
  localContent: string
  /** 推送用的 commit message（覆盖流复用同一条） */
  message: string
  /** 推送开始时的 openSeq（同文档判定，语义同 handlePushButton） */
  seqAtPush: number
}

/** 冲突横幅文案（纯函数，供单测）：含「已覆盖」「备份」与备份时间 */
export function formatConflictBanner(ts: string): string {
  return `远端有新改动：你的内容已覆盖远端，远端原内容已备份（${ts}），可在浏览器 localStorage 的 harmonymd:backup/ 键下找回`
}

/**
 * 冲突兜底（Task 11，spec §5.3 顺序）：推送撞 ConflictError 后——
 * ① getFileRaw 读远端新内容与新 sha → ② saveBackup 先备份（必须先于覆盖 PUT：
 *   之后任何一步失败，远端旧版本都已保全在 localStorage）→ ③ 同文档守卫
 *   （备份已保全，但「本地覆盖远端」必须仍在同一文档上下文，切换/恢复竞争则
 *   放弃覆盖）→ ④ putFile 带远端新 sha 覆盖为本地内容（本地获胜）→
 * ④′ 在途复检（评审 I-1：PUT#2 在途窗口内切文件/重开文档，落位必须复检）→
 * ⑤ 成功：横幅 + 落位（sameDoc/增量/syncSha 守卫语义与 fd98bf9 完全一致）。
 * 各步失败都落 toast、保持 dirty 与草稿，备份已存的事实写进文案。
 */
export async function handleConflict(ctx: ConflictContext): Promise<void> {
  const client = githubClient(app.settings.token ?? '')
  // ① 读远端现状；失败则什么都没动过（无备份、无覆盖），直接报错收场
  let remote: FileDoc
  try {
    remote = await client.getFileRaw(ctx.repo, ctx.path, ctx.branch)
  } catch (err) {
    showToast(`冲突处理失败（读取远端失败，未做任何覆盖）：${errText(err)}`, 'error')
    return
  }
  // ② 先备份远端内容（先于第二次 PUT）
  const ts = new Date().toISOString()
  try {
    saveBackup(ctx.repo, ctx.branch, ctx.path, remote.content, ts)
  } catch (err) {
    showToast(`冲突处理中止：备份远端内容失败（${errText(err)}），为保数据安全未执行覆盖`, 'error')
    return
  }
  // ③ 守卫：备份已保全，但覆盖动作必须在同一文档上下文（openSeq 兜住
  //   「继续草稿」恢复这类同 sha 重建，五元组语义同 handlePushButton）
  const stillSame =
    openSeq === ctx.seqAtPush &&
    app.state.repo === ctx.repo &&
    app.state.branch === ctx.branch &&
    app.state.path === ctx.path &&
    app.state.sha === ctx.sha
  if (!stillSame) {
    showToast(`推送冲突：远端已被修改；文件已在处理期间切换，远端内容已备份（${ts}），未执行覆盖`, 'error')
    return
  }
  // ④ 带远端新 sha 覆盖为本地内容（本地获胜，复用同一条 commit message）
  let result: CommitResult
  try {
    result = await client.putFile(ctx.repo, ctx.path, ctx.localContent, remote.sha, ctx.message, ctx.branch)
  } catch (err) {
    showToast(`冲突覆盖失败：${errText(err)}；远端原内容已备份（${ts}），本地草稿保留`, 'error')
    return
  }
  // ④′ 在途复检（评审 I-1）：PUT#2 在途数秒内用户可能已切到别的文件或重开
  //   文档——此刻落位会把 A 的新 sha 写进 B 的 state、把 A 的横幅盖在 B 的界面
  //   上。口径与 ③ / handlePushButton 五元组完全一致：与推送时捕获的基线比对。
  //   期间 state.sha 不可能被改写（pushInFlight 仍为 true，落位尚未执行），
  //   同文档时 sha 项恒等，仅 openSeq/repo/branch/path 变化会失配。
  const stillSameAfter =
    openSeq === ctx.seqAtPush &&
    app.state.repo === ctx.repo &&
    app.state.branch === ctx.branch &&
    app.state.path === ctx.path &&
    app.state.sha === ctx.sha
  if (!stillSameAfter) {
    showToast(`文件已在冲突处理期间切换，远端原内容已备份（${ts}），本次未覆盖落位`, 'error')
    return
  }
  // ⑤ 成功：横幅（含备份时间，用户可见反馈的钉死出口）+ 落位
  showConflictBanner(formatConflictBanner(ts))
  let liveContent: string | null = null
  try {
    liveContent = app.adapter ? app.adapter.getMarkdown() : null
  } catch {
    liveContent = null
  }
  const landing = decidePushLanding(stillSameAfter, liveContent, ctx.localContent)
  if (landing.clearDraft) {
    try {
      clearDraft(draftKey(ctx.repo, ctx.branch, ctx.path))
      // 草稿已清：草稿横幅若还挂着就是过期信息，主动收起
      hideDraftBanner()
    } catch (err) {
      showToast(`冲突覆盖成功，但清理本地草稿失败：${errText(err)}`, 'error')
    }
  }
  // syncSha 分支：sha 已对齐远端，但 loadedContent 保持打开时加载的 C0——下次
  // 推送的变更摘要会把已上远端的 D1 部分重复计入（多报、方向保守；评审 M-1）
  if (landing.syncSha) {
    app.state.sha = result.sha
  }
  if (!landing.updateLocalState) return
  app.state.loadedContent = ctx.localContent
  app.state.dirty = false
  updateChrome()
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
  // perf 必做 1：同一时刻只允许一个渲染在途——ir 单次挂载是秒级主线程长任务，
  // 并发堆叠会串行放大到「页面无响应」。在途时新请求改为排队（覆盖旧排队项，
  // 最新获胜），在途渲染结束后由 finally 立即接力打开。
  // M-3：闸门入口与异常兜底同域（tryEnter 之后到 mountDocument 之间的任何异常
  // ——包括 flushDraftSave 的 localStorage 配额错——都会走 finally 释放，
  // 不会留下 busy 卡死形态）
  let entered = false
  let seq = 0
  try {
    if (!renderGate.tryEnter()) {
      renderGate.queue(path)
      // M-2：明示覆盖语义——连点时仅保留最后一次点击
      showToast(`正在渲染，已排队打开「${path}」（多次点击仅保留最后一次）`, 'info', 2500)
      return
    }
    entered = true
    setRenderBusy(true)
    seq = ++openSeq
    if (elements) elements.fileStatus.textContent = `正在加载 ${path} …`
    // 切换文件时先清空旧目录，再渲染新目录
    resetToc('正在加载文档…')
    // Task 9：切文件即收起旧横幅；旧文件若有未落盘的草稿先写（防抖窗口 <800ms 的改动不丢）
    hideDraftBanner()
    // Task 11：旧文件的冲突处理结果对新文件同样是过期信息
    hideConflictBanner()
    flushDraftSave()
    const doc = await githubClient(token).getFileRaw(repo, path, branch)
    if (seq !== openSeq) return
    await mountDocument(doc, seq)
  } catch (err) {
    // seq===0：闸门入口与接管序号之间失败（未曾接管会话，不属于过期请求）→ 照常报错
    if (seq !== 0 && seq !== openSeq) return
    resetToc('文档加载失败，未生成目录。')
    showToast(`打开文件失败：${errText(err)}`, 'error')
    updateChrome()
  } finally {
    if (entered) {
      // 渲染结束：释放闸门并取走排队项立即接力（若设置变更使排队项过期，
      // openFile 内部的 token/repo 校验会拒绝它）
      const pending = renderGate.leave()
      setRenderBusy(false)
      if (pending !== null) void openFile(pending)
    }
  }
}

/**
 * 打开/挂载文档前的渲染前净化：把块级公式分隔符 `$$` 中和成 `\$\$`（幂等）。
 *
 * 口径：只有内容里真的出现 `$$` 时才复制出新对象（未命中的文件逐字节原样返回，
 * 连对象身份都不变），命中的情况下 path/sha 原样保留、content 为净化后内容。
 *
 * 之所以放在挂载前而不是渲染层：读态静态渲染与 IR 编辑器都从同一份内容起步，
 * 在这里净化一次，读态、编辑态、草稿恢复、模式切换拿到的都是同一份净化内容。
 */
export function prepareDocForRender(doc: FileDoc): FileDoc {
  if (!doc.content.includes('$$')) return doc
  return { ...doc, content: escapeMathBlockDelimiters(doc.content) }
}

async function mountDocument(doc: FileDoc, seq: number): Promise<void> {
  if (!elements) return
  // N8：渲染前中和块级公式分隔符（$$ → \$\$）——题库里存在行首孤立的 $$
  // （如 Linux-01.md:3847 的 shell 变量表 `  $$       当前程式的PID`），
  // Lute 会把它当成块级公式开头一路吃到文件尾，导致读态文档从该处起整段变成
  // 转义文本（目录有条目、DOM 无标题，点目录报「未找到标题」）。
  // 数学引擎已关（N7 语义：公式按原文呈现），$$ 在本应用没有任何渲染收益；
  // 中和为 \$\$ 后 CommonMark 仍渲染为字面 $$，可见内容不变。
  // 口径说明：净化幂等；在本单一收口处净化后，读态静态渲染与 IR 编辑器拿到的
  // 都是净化后内容，loadedContent/dirty/pushOrigin/sha 语义不变——只是内容
  // 变成 \$\$ 形态（与数据层修复方向一致，保存/推送的也是净化后的内容）。
  const safeDoc = prepareDocForRender(doc)
  if (app.state.mode === 'edit') {
    // 「继续草稿」等场景直接进编辑态：走编辑器挂载；失败由本函数复位文档状态
    const ok = await mountEditorInstance(safeDoc.content, seq)
    if (!ok) {
      if (seq !== openSeq) return
      // 旧实例已销毁，状态不能还指着旧文件：清空，避免状态与界面不一致
      app.state.path = ''
      app.state.sha = ''
      app.state.loadedContent = ''
      app.state.dirty = false
      pushOrigin = null
      resetToc('编辑器挂载失败，未生成目录。')
      hideDraftBanner()
      hideConflictBanner()
      updateChrome()
      return
    }
    if (seq !== openSeq) return
    finishOpenDocument(safeDoc, seq)
    return
  }
  // 读态入口（修复 1）：静态渲染，与编辑器实例无关
  await mountPreviewDocument(safeDoc, seq)
}

/** 打开成功后的公共收尾（编辑态/读态一致）：状态落位 + chrome/目录/草稿横幅 */
function finishOpenDocument(doc: FileDoc, seq: number): void {
  if (seq !== openSeq) return
  app.state.path = doc.path
  app.state.sha = doc.sha
  app.state.loadedContent = doc.content
  app.state.dirty = false
  // Task 10：快照文档来源 repo@branch（跨仓推送防护，T9 评审 M-2 落地）。
  // 「继续草稿」恢复走同一条 mountDocument 管线，此处同样成立
  //（横幅上下文在设置变更时已收起，恢复时的 state 即草稿所属仓分支）
  pushOrigin = { repo: app.state.repo, branch: app.state.branch }
  hideGuide()
  updateChrome()
  // 新内容挂载完成：折叠块回到默认收起（GitHub 语义），按钮文案同步复位
  resetDetailsButton()
  // Task 8：目录用打开时取到的 doc.content 生成（与渲染的是同一份内容）
  renderTocFor(doc.content, doc.path)
  // Task 9：挂载成功后检查本地草稿；与远端内容不同才显示「检测到未推送草稿」横幅
  showDraftBannerIfAny(doc.content)
}

/**
 * 读态挂载（修复 1）：Vditor.preview 静态渲染（editor/preview.ts），
 * 不创建编辑器实例——read 态打开大文档不再为 IR 实例付出挂载成本。
 */
async function mountPreviewDocument(doc: FileDoc, seq: number): Promise<void> {
  if (!elements) return
  destroyAdapter()
  // 入口清空共享容器：语义=开始打开新文件，顺带清掉任何孤儿 host
  elements.editor.replaceChildren()
  try {
    await mountStaticPreview(elements.editor, doc.content)
  } catch (err) {
    if (seq !== openSeq) return
    // 清掉渲染残留的 host（此处必然是本序号自己的 DOM，见 seq 占位约定）
    elements.editor.replaceChildren()
    // 复位口径与编辑器挂载失败一致：无活动文档
    app.state.path = ''
    app.state.sha = ''
    app.state.loadedContent = ''
    app.state.dirty = false
    pushOrigin = null
    resetToc('渲染失败，未生成目录。')
    hideDraftBanner()
    hideConflictBanner()
    showToast(`渲染失败：${errText(err)}`, 'error')
    updateChrome()
    return
  }
  if (seq !== openSeq) return
  finishOpenDocument(doc, seq)
  // 兜底：目录条目数 > DOM 标题数 → 渲染不完整告警（近似口径，见 ui/render-check.ts）
  checkPreviewRenderCompleteness(elements.editor, doc.content)
}

/**
 * 编辑器挂载核心（打开文件编辑态与 read→edit 切换共用）。
 *
 * 成功：注册 onChange 并把适配器赋给 app.adapter，返回 true。
 * 失败/超时/挂载期间过期：只清理自己的 host 与实例（toast 失败原因），
 * 返回 false；文档状态复位或读态回退由调用方决定。
 */
async function mountEditorInstance(content: string, seq: number): Promise<boolean> {
  if (!elements) return false
  // 切换前必须先销毁旧适配器实例（否则 vditor 会残留上一次的 DOM 与监听）
  destroyAdapter()
  // per-mount host（修复挂载竞态，同探针页 src/probe/main.ts 的做法）：
  // 本次挂载的 DOM 全部落在这个独立节点上。vditor 渲染是直接写传入容器（库行为，改不了），
  // 挂载慢的旧文件（A）迟到 initUI 时，清空/注入的都只是自己的 host，
  // 不会碰先挂载完成的新文件（C）的 DOM。
  const host = document.createElement('div')
  elements.editor.replaceChildren(host)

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
    const mountPromise = adapter.mount(host, content)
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
    if (seq !== openSeq) return false
    showToast(`编辑器挂载失败：${errText(err)}`, 'error')
    return false
  }
  if (seq !== openSeq) {
    // 挂载期间又打开了别的文件：只销毁这个过期实例并移除自己的 host，
    // 不碰共享容器（里面是当前文件正在使用的 DOM）
    adapter.destroy()
    host.remove()
    return false
  }
  // vditor 挂载后默认 edit 态，这里显式对齐当前模式（read 态不会走到这里）
  adapter.setMode(app.state.mode)
  adapter.onChange(handleEditorChange)
  app.adapter = adapter
  return true
}

export function handleSaveSettings(next: Settings): void {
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
  const repoChanged = cleaned.repo !== app.settings.repo
  const branchChanged = cleaned.branch !== app.settings.branch
  app.settings = cleaned
  app.state.repo = cleaned.repo
  app.state.branch = cleaned.branch
  settingsPanel?.setValues(cleaned)
  settingsPanel?.close()
  showToast('设置已保存', 'success')
  if (repoChanged || branchChanged) {
    // I-R1：设置变更使在途会话失效（与 restore 路径 :844 同类窗口一并兜住）——
    // ① 在途 openFile 的 mount seq 校验中止挂载（走挂载失败 toast，可接受）；
    // ② 在途推送/冲突/图片上传的复检因 openSeq 失配保守跳过落位/插入（正是想要的语义）；
    // ③ 已打开文档继续编辑不受影响（下次推送时重新捕获 openSeq）
    openSeq++
    // 闸门排队项同样可能指向旧分支的路径（接力打开会 404），一并丢弃
    renderGate.clearPending()
    // M-2：repo/branch 变更后横幅上下文（旧仓文件的草稿键）已失效，收起避免跨仓误恢复；
    // 草稿本身留在 localStorage，之后重新打开那个文件仍会按需出现横幅
    hideDraftBanner()
    hideConflictBanner()
  }
  void refreshTree()
}

/**
 * 读态一键展开/收起全部折叠块（perf 裁决：preview 默认收起 = GitHub 网页语义，
 * 题库答案解析本就设计为折叠在 details 里；此按钮是可达性兜底）。
 * 下一步状态：存在未展开 → 全部展开；否则 → 全部收起（纯逻辑在 editor/preview.ts）。
 */
function toggleAllDetails(): void {
  if (!elements) return
  const items = Array.from(elements.editor.querySelectorAll('details'))
  if (items.length === 0) {
    showToast('本文档没有可折叠的 details 块', 'info', 2200)
    return
  }
  const open = nextDetailsOpenState(items)
  setAllDetailsOpen(items, open)
  elements.detailsButton.textContent = open ? '收起全部折叠块' : '展开全部折叠块'
  showToast(
    open ? `已展开全部 ${items.length} 个折叠块` : `已收起全部 ${items.length} 个折叠块`,
    'success',
    2200,
  )
}

/** 新内容挂载后复位折叠块按钮文案（内容变了，开合状态回到默认收起） */
function resetDetailsButton(): void {
  if (!elements) return
  elements.detailsButton.textContent = '展开全部折叠块'
}

function wireToolbar(): void {
  if (!elements) return
  elements.settingsButton.addEventListener('click', () => settingsPanel?.toggle())
  elements.modeButton.addEventListener('click', () => {
    setMode(app.state.mode === 'read' ? 'edit' : 'read')
  })
  elements.pushButton.addEventListener('click', () => {
    // Task 10：一键回推（成功路径内完成 toast 摘要 → clearDraft → 状态落位）
    void handlePushButton()
  })
  elements.detailsButton.addEventListener('click', toggleAllDetails)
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
