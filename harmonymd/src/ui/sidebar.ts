/**
 * 侧栏（VSCode 风格左侧面板）纯函数模块——阶段一交付。
 *
 * 背景（见 docs/superpowers/specs/2026-12-15-harmonymd-vscode-ui-design.md §4.1/§4.2/§4.3）：
 * 左侧面板需要「可左右拉伸」与「可收起/显示」两项能力，且宽度/折叠态/当前视图
 * 需要在浏览器 localStorage 中持久化，刷新后保持。
 *
 * 设计约束（硬性）：
 * 1. 本文件**不碰 DOM**，只做纯计算，因此可在 vitest `environment: 'node'` 下直接单测；
 *    DOM 接线放在同目录的 sidebar-controller.ts（阶段二再与 main.ts 接线）。
 * 2. 决策逻辑（夹取宽度、解析持久化值、视图合法性、折叠态推演）全部收敛在本文件，
 *    控制器只负责「读状态 → 调纯函数 → 写 DOM / 写 localStorage」。
 * 3. 所有边界行为都显式定义，不依赖浏览器的隐式行为（localStorage 缺失、
 *    视口过窄、脏数据等都要有确定结果）。
 */

/* ------------------------------------------------------------------ *
 * 存储键（localStorage）与度量常量
 * ------------------------------------------------------------------ */

/** 侧栏宽度持久化键（数字字符串，单位 px） */
export const SIDEBAR_WIDTH_KEY = 'harmonymd.ui.sidebarWidth'

/** 侧栏折叠态持久化键（'1' 表示已收起，'0' 表示展开） */
export const SIDEBAR_COLLAPSED_KEY = 'harmonymd.ui.sidebarCollapsed'

/** 侧栏当前视图持久化键（'explorer' | 'outline'） */
export const SIDEBAR_VIEW_KEY = 'harmonymd.ui.sidebarView'

/** 侧栏默认宽度（px）——双击手柄即复位到该值 */
export const DEFAULT_SIDEBAR_WIDTH = 280

/** 侧栏最小宽度（px）——再窄也保留可用的树/目录空间 */
export const MIN_SIDEBAR_WIDTH = 220

/** 侧栏最大宽度（px）——绝对上限 */
export const MAX_SIDEBAR_WIDTH = 640

/** 键盘调整宽度的步长（px）——手柄聚焦后 ←/→ 每次 ±该值 */
export const SIDEBAR_WIDTH_STEP = 16

/** 侧栏支持的视图 id（活动栏顶部两个图标） */
export type SidebarView = 'explorer' | 'outline'

/** 默认视图：资源管理器（VSCode 首次进入时的左侧视图） */
export const DEFAULT_SIDEBAR_VIEW: SidebarView = 'explorer'

/* ------------------------------------------------------------------ *
 * 宽度夹取与持久化解析
 * ------------------------------------------------------------------ */

/**
 * 把任意输入宽度夹到合法区间。
 *
 * VSCode 行为语义：侧栏可以拉伸，但既不能窄到看不见内容，也不能宽到把正文挤没。
 * 因此上限是 `min(640, 视口宽 * 60%)`——平板横屏时视口越窄，上限自动收紧。
 *
 * 规则：
 * 1. `raw` 非有限数（NaN / ±Infinity）→ 视为无有效输入，回落到默认宽度 280；
 * 2. 上限 = `min(640, round(viewportWidth * 0.6))`；
 * 3. `viewportWidth` 非法（非有限数或 ≤ 0）→ 不启用视口约束，上限取 640；
 * 4. 视口过窄导致上限 < 下限（220）→ 结果取下限 220（宁窄不可塌陷为 0）；
 * 5. 其余情况结果夹到 [220, 上限]，并取整为像素整数。
 *
 * @param raw 期望宽度（px），可能来自拖拽、键盘步进或持久化数据
 * @param viewportWidth 当前视口宽度（px）；传 0 / 非法值表示不施加视口约束
 */
export function clampSidebarWidth(raw: number, viewportWidth: number): number {
  // 1. 非法输入回落默认值
  const wanted = Number.isFinite(raw) ? raw : DEFAULT_SIDEBAR_WIDTH

  // 2/3. 计算上限：默认 640，视口有效时再按 60% 收紧
  let upper = MAX_SIDEBAR_WIDTH
  if (Number.isFinite(viewportWidth) && viewportWidth > 0) {
    upper = Math.min(MAX_SIDEBAR_WIDTH, Math.round(viewportWidth * 0.6))
  }

  // 4. 视口过窄：上限低于下限时保底为下限（不允许侧栏塌陷）
  if (upper < MIN_SIDEBAR_WIDTH) upper = MIN_SIDEBAR_WIDTH

  // 5. 夹取并取整
  const clamped = Math.min(Math.max(wanted, MIN_SIDEBAR_WIDTH), upper)
  return Math.round(clamped)
}

/**
 * 解析持久化的侧栏宽度（localStorage 原始字符串）。
 *
 * VSCode 行为语义：刷新后侧栏宽度保持；但 localStorage 可能被手工改坏、被旧版本
 * 写入别的格式，或在隐私模式下根本不可用——这些情况下必须确定性地回落到默认值，
 * 不能让侧栏变成 0 宽或撑爆视口。
 *
 * 规则：
 * 1. `raw` 为 null / 空串 / 空白串 → 默认宽度 280；
 * 2. 无法解析为有限数字（如 'abc'、'12px'、'NaN'）→ 默认宽度 280；
 * 3. 可解析为数字 → 交给 `clampSidebarWidth` 夹取（视口宽度传 0 = 不施加视口约束，
 *    上限取 640），因此越界值（如 '9999'）会被夹到 640 而不是原样使用。
 *
 * @param raw localStorage 里的原始值（可能为 null）
 */
export function readSidebarWidth(raw: string | null): number {
  if (raw === null) return DEFAULT_SIDEBAR_WIDTH
  const trimmed = raw.trim()
  if (!trimmed) return DEFAULT_SIDEBAR_WIDTH
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed)) return DEFAULT_SIDEBAR_WIDTH
  // 视口宽度传 0：解析阶段不感知视口，只按 [220, 640] 夹取
  return clampSidebarWidth(parsed, 0)
}

/* ------------------------------------------------------------------ *
 * 视图与折叠态推演
 * ------------------------------------------------------------------ */

/**
 * 把任意值窄化为合法的侧栏视图 id（非法值返回 null）。
 *
 * 内部辅助函数：既用于 `isSidebarView` 的白名单判定，也用于给
 * `resolveSidebarView` 提供类型收窄（避免在返回处写类型断言）。
 */
function toSidebarView(value: unknown): SidebarView | null {
  return value === 'explorer' || value === 'outline' ? value : null
}

/**
 * 判断一个值是否是合法的侧栏视图 id。
 *
 * VSCode 行为语义：活动栏图标用 `data-view` 标注自己代表哪个视图，
 * 只有 'explorer'（资源管理器）与 'outline'（大纲）是合法的。
 *
 * @param value 待判定值（可能来自 DOM 属性或持久化数据，类型不可信）
 */
export function isSidebarView(value: unknown): boolean {
  return toSidebarView(value) !== null
}

/**
 * 解析点击活动栏图标后应该激活哪个视图。
 *
 * VSCode 行为语义：点击图标 = 激活它代表的视图；若该图标的 `data-view` 不可识别
 * （DOM 被改坏或版本不兼容），不应把当前视图踢走。
 *
 * 规则：
 * 1. 点击值合法 → 返回点击值；
 * 2. 点击值非法但当前值合法 → 保持当前视图（忽略这次无效点击）；
 * 3. 两者都非法 → 回落默认视图 'explorer'。
 *
 * @param current 当前激活的视图 id
 * @param clicked 本次点击的视图 id
 */
export function resolveSidebarView(current: string, clicked: string): SidebarView {
  const clickedView = toSidebarView(clicked)
  if (clickedView) return clickedView
  const currentView = toSidebarView(current)
  if (currentView) return currentView
  return DEFAULT_SIDEBAR_VIEW
}

/**
 * 推演点击活动栏图标后的折叠态。
 *
 * VSCode 行为语义（与 VSCode 侧边栏一致）：
 * - 点击**当前已激活**视图的图标 → 折叠/展开侧栏取反（再点一次就回来）；
 * - 点击**另一个**视图的图标 → 切换视图并**展开**侧栏（否则用户点了却看不到内容）。
 *
 * 规则：
 * 1. 点击值非法 → 状态不变（返回当前折叠态）；
 * 2. 点击值 === 当前激活视图 → 返回 !collapsed；
 * 3. 否则（切换到别的视图）→ 返回 false（展开）。
 *
 * @param collapsed 当前是否已折叠
 * @param activeView 当前激活的视图 id
 * @param clickedView 本次点击的视图 id
 */
export function nextSidebarCollapsed(
  collapsed: boolean,
  activeView: string,
  clickedView: string,
): boolean {
  // 1. 非法点击不改变任何状态
  if (!isSidebarView(clickedView)) return collapsed
  // 2. 点当前激活图标 → 取反
  if (clickedView === activeView) return !collapsed
  // 3. 点其它图标 → 展开
  return false
}
