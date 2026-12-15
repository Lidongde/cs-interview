/*
 * VSCode 风格外壳（阶段二）接线纯函数。
 *
 * renderTabs()/updateStatusBar() 只做「读 App state → 调这里的纯函数 → 写 DOM」，
 * 因此所有取值/映射分支都收口在本模块，配套单测见 tests/ui-shell.spec.ts。
 */

/** 标签栏标签名：取路径最后一段；兼容 / 与 \ 两种分隔符；空段返回空串。 */
export function tabTitleFor(path: string): string {
  const segments = path.split(/[\\/]/)
  return segments.length > 0 ? segments[segments.length - 1] : ''
}

/** 标签栏状态：null/空路径 → null（调用方清空标签栏）；否则给出标签名与脏标记。 */
export function tabState(
  path: string | null,
  dirty: boolean,
): { title: string; dirty: boolean } | null {
  if (!path) return null
  return { title: tabTitleFor(path), dirty }
}

/** 状态栏模式文案。 */
export function statusModeText(mode: 'read' | 'edit'): string {
  return mode === 'edit' ? '编辑' : '阅读'
}

/** 状态栏保存文案：脏 → 未保存。 */
export function statusSaveText(dirty: boolean): string {
  return dirty ? '未保存' : '已保存'
}

/** 状态栏分支文案：空/纯空白视为未配置仓库。 */
export function statusBranchText(branch: string): string {
  return branch.trim().length > 0 ? branch : '未配置仓库'
}

/** 活动栏对应视图的侧栏标题。 */
export function sidebarTitleFor(view: 'explorer' | 'outline'): string {
  return view === 'outline' ? '题目目录' : '仓库文件（仅 .md）'
}

/** 状态栏右侧目录条目文案：无文档时返回空串。 */
export function tocStatusText(count: number, hasDoc: boolean): string {
  return hasDoc ? `标题 ${count}` : ''
}
