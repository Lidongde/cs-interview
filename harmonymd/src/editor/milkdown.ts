/**
 * Milkdown 适配器 —— @milkdown/crepe v7.25.0 预设。
 *
 * API 依据（node_modules 实际类型定义，非记忆）：
 * - @milkdown/crepe/lib/types/core/builder.d.ts：
 *   new Crepe({ root, defaultValue }) → await crepe.create() 挂载；
 *   crepe.getMarkdown(): string；crepe.setReadonly(value: boolean)；
 *   crepe.editor: Editor（.action() 执行宏）；crepe.destroy(): Promise<Editor>。
 * - @milkdown/kit/utils（@milkdown/utils lib/macro/insert.d.ts）：
 *   insert(markdown: string, inline?: boolean) 在光标处插入（replaceSelection）。
 * - Listener（@milkdown/plugin-listener lib/index.d.ts）：
 *   api.markdownUpdated(fn) —— 用户输入（含任务列表勾选切换）后的序列化回调，
 *   内部 200ms debounce（listenerConfigCtx 默认值）。
 *
 * read 态锁定（已核对 @milkdown/preset-gfm lib/index.js taskCheckboxPlugin 实现）：
 * - setReadonly(true) → view.setProps({ editable: () => false })；
 *   checkbox 的 click handler 有 `!view.editable` 早退（勾选不可点），
 *   且 plugin view update 会在 editable 变化后 sync `input.disabled = !view.editable`。
 *   因此正文编辑与任务列表勾选被同一开关锁住，无需 CSS hack。
 *
 * details <details> 块：按计划先原样走 milkdown 的 HTML 透传，
 * round-trip 保真度由 Task 6 探针验证后再决定是否加交互增强。
 */

// 结构样式必须显式引入：frame.css 仅 30 行 CSS 变量（调色/字体），不含任何结构
// 规则；列表项 display:flex 等结构规则在 common/style.css（内部 @import
// list-item.css 等；exports "./theme/common/*" → lib/theme/common/*，已核对
// package.json:104）。缺失时列表渲染出双序号（T6 诊断 ①：库主题分层设计，
// frame 预设假定调用方同时引入 common）。
import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/frame.css'
import { Crepe } from '@milkdown/crepe'
import { insert } from '@milkdown/kit/utils'
import { stripOpenAttributes } from '../markdown/details'
import type { EditorAdapter, EditorMode } from './adapter'

export function createMilkdownAdapter(): EditorAdapter {
  let crepe: Crepe | null = null
  let mounted = false
  let destroyed = false
  const callbacks: (() => void)[] = []

  const assertUsable = (): void => {
    if (destroyed) throw new Error('EditorAdapter 已销毁')
    if (!mounted) throw new Error('EditorAdapter 未挂载')
  }

  const emitChange = (): void => {
    for (const cb of callbacks) cb()
  }

  return {
    async mount(container: HTMLElement, markdown: string): Promise<void> {
      if (destroyed) throw new Error('EditorAdapter 已销毁')
      if (mounted) throw new Error('EditorAdapter 已挂载')
      const instance = new Crepe({ root: container, defaultValue: markdown })
      await instance.create()
      // create() 完成后再注册 listener（builder.on 的 Created 分支直连当前
      // listenerCtx 实例，避免依赖 pre-create 的 config 注入时序）。
      instance.on((api) => {
        api.markdownUpdated(() => emitChange())
      })
      crepe = instance
      mounted = true
    },

    getMarkdown(): string {
      assertUsable()
      return stripOpenAttributes(crepe!.getMarkdown())
    },

    setMode(mode: EditorMode): void {
      assertUsable()
      crepe!.setReadonly(mode === 'read')
    },

    onChange(cb: () => void): void {
      if (destroyed) throw new Error('EditorAdapter 已销毁')
      callbacks.push(cb)
    },

    insertAtCursor(md: string): void {
      assertUsable()
      crepe!.editor.action(insert(md, true))
    },

    destroy(): void {
      if (destroyed) return
      destroyed = true
      mounted = false
      callbacks.length = 0
      const instance = crepe
      crepe = null
      if (instance) {
        // destroy() 为同步签名；底层的 Promise 失败只记录，不向外抛。
        instance.destroy().catch((err: unknown) => {
          console.error('[milkdown adapter] destroy 失败', err)
        })
      }
    },
  }
}
