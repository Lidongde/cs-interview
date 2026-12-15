/**
 * 侧栏控制器（VSCode 风格左侧面板的 DOM 接线）——阶段一交付。
 *
 * 阶段一：DOM 接线在阶段二做，本文件只提供可注入依赖的实现。
 * 也就是说：本模块**不假设页面骨架已经就位**，所有需要的元素都由调用方显式传入；
 * 也不在模块里写死 `document.querySelector('#harmonymd-sidebar')` 之类的全局查找，
 * 便于阶段二接线与将来的单测（纯 DOM 桩）复用。
 *
 * 职责边界（对齐规格 §4.1 拉伸 / §4.2 收起显示 / §4.3 活动栏视图）：
 * - 只做「读持久化状态 → 调 sidebar.ts 的纯函数决策 → 写 DOM / 写 localStorage」；
 * - 不写业务逻辑（不拉仓库、不渲染文件树、不碰编辑器内容）；
 * - 对外暴露 getState / setWidth / toggleCollapsed / destroy。
 *
 * 纯 DOM API 实现，不引入任何框架。
 */

import {
  clampSidebarWidth,
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  nextSidebarCollapsed,
  readSidebarWidth,
  resolveSidebarView,
  SIDEBAR_COLLAPSED_KEY,
  SIDEBAR_WIDTH_KEY,
  SIDEBAR_WIDTH_STEP,
  SIDEBAR_VIEW_KEY,
  type SidebarView,
} from './sidebar'

/** 侧栏当前状态快照 */
export interface SidebarState {
  /** 当前激活的视图（资源管理器 / 大纲） */
  view: SidebarView
  /** 当前是否处于收起态 */
  collapsed: boolean
  /** 当前宽度（px，已夹取） */
  width: number
}

/** 控制器构造参数：元素与回调全部显式注入 */
export interface SidebarControllerOptions {
  /** 侧栏容器（宽度/折叠态作用于此） */
  sidebar: HTMLElement
  /** 拖拽手柄（位于侧栏右缘） */
  resizer: HTMLElement
  /** 活动栏容器（其内的 `[data-view]` 按钮为视图切换入口） */
  activityBar: HTMLElement
  /** 两个视图容器（explorer / outline） */
  views: Record<SidebarView, HTMLElement>
  /** 持久化介质（缺省则不做持久化） */
  storage?: Pick<Storage, 'getItem' | 'setItem'>
  /** 视图切换后的回调 */
  onViewChange?: (view: SidebarView) => void
  /** 折叠态变化后的回调 */
  onCollapseChange?: (collapsed: boolean) => void
  /** 视口宽度来源（用于宽度夹取；缺省取 window.innerWidth） */
  getViewportWidth?: () => number
  /** 快捷键绑定的文档（缺省取全局 document） */
  document?: Document
}

/** 控制器实例 */
export interface SidebarController {
  /** 读取当前状态快照 */
  getState(): SidebarState
  /** 设置宽度（内部夹取并持久化） */
  setWidth(px: number): void
  /** 切换折叠态（等价于 VSCode 的 Ctrl+B） */
  toggleCollapsed(): void
  /** 解绑所有监听，避免重复绑定/内存泄漏 */
  destroy(): void
}

/** 折叠态在 localStorage 中的取值 */
const COLLAPSED_TRUE = '1'
const COLLAPSED_FALSE = '0'

/** 空实现的持久化介质：未注入 storage 时读写都是安全的空操作 */
const NULL_STORAGE: Pick<Storage, 'getItem' | 'setItem'> = {
  getItem: () => null,
  setItem: () => undefined,
}

/**
 * 创建侧栏控制器。
 *
 * @param options 元素与回调（显式注入，不做全局查询）
 */
export function createSidebarController(options: SidebarControllerOptions): SidebarController {
  const { sidebar, resizer, activityBar, views, onViewChange, onCollapseChange } = options

  const storage: Pick<Storage, 'getItem' | 'setItem'> = options.storage ?? NULL_STORAGE
  const getViewportWidth: () => number =
    options.getViewportWidth ??
    (() => (typeof window === 'undefined' ? 0 : window.innerWidth))

  /** 解绑登记处：destroy 时统一摘掉，避免重复绑定 */
  const disposers: Array<() => void> = []

  /** 当前状态 */
  let view: SidebarView = 'explorer'
  let collapsed = false
  let width = DEFAULT_SIDEBAR_WIDTH

  /* ---------------- DOM 应用 ---------------- */

  /** 把宽度写到侧栏与手柄的 ARIA 上 */
  const applyWidth = (px: number): void => {
    width = px
    sidebar.style.width = `${px}px`
    resizer.setAttribute('aria-valuenow', String(px))
    resizer.setAttribute('aria-valuemin', String(MIN_SIDEBAR_WIDTH))
    // 有效上限随视口收窄（min(640, 视口宽*60%)），与 clampSidebarWidth 的口径一致
    resizer.setAttribute(
      'aria-valuemax',
      String(clampSidebarWidth(MAX_SIDEBAR_WIDTH, getViewportWidth())),
    )
  }

  /** 把视图状态写到活动栏按钮与视图容器上 */
  const applyView = (next: SidebarView): void => {
    view = next
    for (const key of Object.keys(views) as SidebarView[]) {
      const element = views[key]
      const active = key === next
      element.classList.toggle('is-active', active)
      element.setAttribute('aria-hidden', active ? 'false' : 'true')
    }
    for (const button of activityButtons) {
      const target = button.dataset.view
      const active = target === next
      button.classList.toggle('is-active', active)
      button.setAttribute('aria-pressed', active ? 'true' : 'false')
    }
  }

  /** 把折叠态写到侧栏上（宽度保留，只隐藏） */
  const applyCollapsed = (next: boolean): void => {
    collapsed = next
    sidebar.classList.toggle('is-collapsed', next)
    sidebar.setAttribute('aria-hidden', next ? 'true' : 'false')
  }

  /* ---------------- 持久化 ---------------- */

  const persistWidth = (): void => {
    storage.setItem(SIDEBAR_WIDTH_KEY, String(width))
  }

  const persistCollapsed = (): void => {
    storage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? COLLAPSED_TRUE : COLLAPSED_FALSE)
  }

  const persistView = (): void => {
    storage.setItem(SIDEBAR_VIEW_KEY, view)
  }

  /* ---------------- 活动栏按钮 ---------------- */

  /** 活动栏内的视图按钮（`[data-view]`） */
  const activityButtons: HTMLButtonElement[] = Array.from(
    activityBar.querySelectorAll<HTMLButtonElement>('[data-view]'),
  )

  /** 点击活动栏图标：切视图 + 推演折叠态（VSCode 行为） */
  const handleActivityClick = (event: Event): void => {
    const button = event.currentTarget as HTMLButtonElement | null
    const clicked = button?.dataset.view ?? ''
    const nextView = resolveSidebarView(view, clicked)
    const nextCollapsed = nextSidebarCollapsed(collapsed, view, clicked)

    const viewChanged = nextView !== view
    const collapsedChanged = nextCollapsed !== collapsed

    if (viewChanged) applyView(nextView)
    if (collapsedChanged) applyCollapsed(nextCollapsed)

    if (viewChanged) {
      persistView()
      onViewChange?.(nextView)
    }
    if (collapsedChanged) {
      persistCollapsed()
      onCollapseChange?.(nextCollapsed)
    }
  }

  for (const button of activityButtons) {
    button.addEventListener('click', handleActivityClick)
    disposers.push(() => button.removeEventListener('click', handleActivityClick))
  }

  /* ---------------- 拖拽拉伸 ---------------- */

  /** 拖拽起点：记录指针横坐标与当时的宽度 */
  let dragStartX = 0
  let dragStartWidth = 0
  let dragging = false

  const handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    dragging = true
    dragStartX = event.clientX
    dragStartWidth = width
    // 捕获指针：后续 pointermove/pointerup 都落在手柄上（触摸同样有效）
    if (typeof resizer.setPointerCapture === 'function') {
      try {
        resizer.setPointerCapture(event.pointerId)
      } catch {
        // 某些环境不支持指针捕获，忽略即可（拖拽仍靠 pointermove 生效）
      }
    }
    event.preventDefault()
  }

  const handlePointerMove = (event: PointerEvent): void => {
    if (!dragging) return
    const delta = event.clientX - dragStartX
    applyWidth(clampSidebarWidth(dragStartWidth + delta, getViewportWidth()))
  }

  const endDrag = (event: PointerEvent): void => {
    if (!dragging) return
    dragging = false
    if (typeof resizer.releasePointerCapture === 'function') {
      try {
        resizer.releasePointerCapture(event.pointerId)
      } catch {
        // 未成功捕获时释放会抛错，忽略
      }
    }
    // 拖拽结束才落盘（拖拽过程中频繁写 localStorage 没有意义）
    persistWidth()
  }

  resizer.addEventListener('pointerdown', handlePointerDown)
  resizer.addEventListener('pointermove', handlePointerMove)
  resizer.addEventListener('pointerup', endDrag)
  resizer.addEventListener('pointercancel', endDrag)
  disposers.push(
    () => resizer.removeEventListener('pointerdown', handlePointerDown),
    () => resizer.removeEventListener('pointermove', handlePointerMove),
    () => resizer.removeEventListener('pointerup', endDrag),
    () => resizer.removeEventListener('pointercancel', endDrag),
  )

  /* ---------------- 手柄：双击复位 + 键盘步进 ---------------- */

  /** 双击手柄 → 复位默认宽度（VSCode 行为） */
  const handleDoubleClick = (): void => {
    applyWidth(clampSidebarWidth(DEFAULT_SIDEBAR_WIDTH, getViewportWidth()))
    persistWidth()
  }

  resizer.addEventListener('dblclick', handleDoubleClick)
  disposers.push(() => resizer.removeEventListener('dblclick', handleDoubleClick))

  /** 键盘：←/→ 每次 ±16px，Home 复位默认宽度 */
  const handleResizerKeyDown = (event: KeyboardEvent): void => {
    let next: number | null = null
    if (event.key === 'ArrowLeft') next = width - SIDEBAR_WIDTH_STEP
    else if (event.key === 'ArrowRight') next = width + SIDEBAR_WIDTH_STEP
    else if (event.key === 'Home') next = DEFAULT_SIDEBAR_WIDTH
    if (next === null) return
    event.preventDefault()
    applyWidth(clampSidebarWidth(next, getViewportWidth()))
    persistWidth()
  }

  resizer.addEventListener('keydown', handleResizerKeyDown)
  disposers.push(() => resizer.removeEventListener('keydown', handleResizerKeyDown))

  /* ---------------- Ctrl/Cmd + B 切换折叠 ---------------- */

  /** 快捷键：Ctrl+B / Cmd+B（Ctrl+B 默认是浏览器加粗，需 preventDefault） */
  const handleShortcutKeyDown = (event: KeyboardEvent): void => {
    if (!(event.ctrlKey || event.metaKey)) return
    if (event.altKey) return
    if (event.key !== 'b' && event.key !== 'B') return
    event.preventDefault()
    toggleCollapsed()
  }

  const shortcutTarget: Document | undefined =
    options.document ?? (typeof document === 'undefined' ? undefined : document)
  if (shortcutTarget) {
    shortcutTarget.addEventListener('keydown', handleShortcutKeyDown)
    disposers.push(() => shortcutTarget.removeEventListener('keydown', handleShortcutKeyDown))
  }

  /* ---------------- 对外动作 ---------------- */

  /** 切换折叠态（宽度保留，仅隐藏侧栏） */
  function toggleCollapsed(): void {
    const next = !collapsed
    applyCollapsed(next)
    persistCollapsed()
    onCollapseChange?.(next)
  }

  /* ---------------- 初始化：读持久化状态并应用 ---------------- */

  const initialWidth = readSidebarWidth(storage.getItem(SIDEBAR_WIDTH_KEY))
  const initialCollapsed = storage.getItem(SIDEBAR_COLLAPSED_KEY) === COLLAPSED_TRUE
  const initialViewRaw = storage.getItem(SIDEBAR_VIEW_KEY) ?? ''
  const initialView = resolveSidebarView('', initialViewRaw)

  applyWidth(clampSidebarWidth(initialWidth, getViewportWidth()))
  applyView(initialView)
  applyCollapsed(initialCollapsed)

  return {
    getState(): SidebarState {
      return { view, collapsed, width }
    },

    setWidth(px: number): void {
      applyWidth(clampSidebarWidth(px, getViewportWidth()))
      persistWidth()
    },

    toggleCollapsed,

    destroy(): void {
      for (const dispose of disposers) dispose()
      disposers.length = 0
      dragging = false
    },
  }
}
