/**
 * EditorAdapter —— Task 5 钉死接口（签名逐字，不得改名/改签名）。
 *
 * 两个实现：
 * - createMilkdownAdapter(): @milkdown/crepe 预设（本文件 re-export）
 * - createVditorAdapter():  vditor ir 模式（本文件 re-export）
 *
 * 控制器预裁决（T5-1/T5-2/T5-3）在两个实现文件内落地：
 * - destroy() 后调用任何其他方法 → Error('EditorAdapter 已销毁')
 * - mount() 之前调用 getMarkdown/setMode/insertAtCursor → Error('EditorAdapter 未挂载')
 * - onChange 支持多回调；setMode/getMarkdown 本身不触发 onChange（仅用户输入触发）
 */

export type EditorMode = 'read' | 'edit'

export interface EditorAdapter {
  mount(container: HTMLElement, markdown: string): Promise<void>
  getMarkdown(): string
  setMode(mode: EditorMode): void      // read：整体只读且任务列表勾选不可点；edit：可编辑可勾选
  onChange(cb: () => void): void
  insertAtCursor(md: string): void     // Task 12 图片用
  destroy(): void
}

export { createMilkdownAdapter } from './milkdown'
export { createVditorAdapter } from './vditor'
