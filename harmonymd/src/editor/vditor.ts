/**
 * Vditor 适配器 —— vditor v4.0.1，ir（即时渲染）模式。
 *
 * API 依据（node_modules 实际类型定义 dist/index.d.ts，非记忆）：
 * - new Vditor(id: string | HTMLElement, options?: IOptions)
 *   options.mode: 'ir'；options.value 初始内容；options.after() 异步渲染完成回调
 *   （构造函数内部异步加载 Lute，无 Promise 返回值，只能以 after 作为就绪信号）；
 *   options.input(value) 用户输入回调。
 * - getValue(): string；insertValue(value: string, render?: boolean)；
 *   disabled()/enable()；destroy(): void；根元素为 vditor.vditor.element（IVditor）。
 *
 * read 态锁定（已核对 dist/index.js 实际实现；修复 1 后主流程 read 态走
 * editor/preview.ts 静态渲染，本锁定仅作 ir 读态兜底保留）：
 * - vditor.disabled() 仅置 ir 元素 contenteditable=false 并禁工具栏——
 *   ir 的 checkbox 点击 handler（`event.target.tagName === "INPUT"` 分支）
 *   不校验 disabled 态，勾选仍可切换 → readonly 不覆盖任务列表（brief 预期内）。
 * - 因此追加两层补锁：给 vditor 根元素加 harmonymd-vditor-readonly 类 +
 *   注入一次性 CSS（pointer-events: none），并把 .vditor-task input
 *   的 disabled 属性置 true（双保险；edit 态恢复）。
 *
 * onChange：options.input 覆盖打字与勾选切换——ir 的 processAfterRender
 * （checkbox 点击路径也走它）默认 enableInput: true 调用 options.input。
 * 注意其内部经 undoDelay（默认 800ms）setTimeout 去抖，onChange 为异步触发。
 */

import Vditor from 'vditor'
import 'vditor/dist/index.css'
import { stripOpenAttributes } from '../markdown/details'
import { VDITOR_CDN, MATH_ENGINE_OFF } from './preview'
import type { EditorAdapter, EditorMode } from './adapter'

const READONLY_CLASS = 'harmonymd-vditor-readonly'
let readLockStyleInjected = false

/** 模块级只注入一次的 read 态补锁样式（跨多个适配器实例共享）。 */
function ensureReadLockStyle(): void {
  if (readLockStyleInjected) return
  readLockStyleInjected = true
  const style = document.createElement('style')
  style.textContent = [
    `.${READONLY_CLASS} .vditor-task input[type="checkbox"] { pointer-events: none; }`,
    // 覆盖 vditor 禁用态灰层：vditor/dist/index.css:1803-1806 对
    // .vditor-ir pre.vditor-reset[contenteditable="false"] 打 opacity:.3 +
    // cursor:not-allowed，read 态整片发灰。此处加 READONLY_CLASS 前缀后
    // specificity (0,4,1) > 库规则 (0,3,1)，read 态保持正常亮度。
    `.${READONLY_CLASS} .vditor-ir pre.vditor-reset[contenteditable="false"] { opacity: 1; cursor: auto; }`,
  ].join('\n')
  document.head.appendChild(style)
}

export function createVditorAdapter(): EditorAdapter {
  let vditor: Vditor | null = null
  let mounted = false
  let destroyed = false
  let mode: EditorMode = 'edit'
  const callbacks: (() => void)[] = []

  const assertUsable = (): void => {
    if (destroyed) throw new Error('EditorAdapter 已销毁')
    if (!mounted) throw new Error('EditorAdapter 未挂载')
  }

  const emitChange = (): void => {
    for (const cb of callbacks) cb()
  }

  function applyReadLock(instance: Vditor): void {
    const root = instance.vditor.element
    root.classList.add(READONLY_CLASS)
    for (const input of root.querySelectorAll<HTMLInputElement>(
      '.vditor-task input[type="checkbox"]',
    )) {
      input.disabled = true
    }
  }

  function releaseReadLock(instance: Vditor): void {
    const root = instance.vditor.element
    root.classList.remove(READONLY_CLASS)
    for (const input of root.querySelectorAll<HTMLInputElement>(
      '.vditor-task input[type="checkbox"]',
    )) {
      input.disabled = false
    }
  }

  return {
    mount(container: HTMLElement, markdown: string): Promise<void> {
      if (destroyed) throw new Error('EditorAdapter 已销毁')
      if (mounted) throw new Error('EditorAdapter 已挂载')
      ensureReadLockStyle()
      return new Promise<void>((resolve, reject) => {
        try {
          vditor = new Vditor(container, {
            mode: 'ir',
            value: markdown,
            cdn: VDITOR_CDN,
            // 行内公式/数学块不在 ir 内实时排版（修复 1 同口径：mathRender
            // 只在 engine 为 KaTeX/MathJax 时注入公式库；'none' 为源码验证
            // 的关闭开关，类型声明只有两值故做最小旁路）。大文档下 KaTeX
            // 对每处公式重排是显著挂载耗时，且 IR 内公式编辑体验有限。
            // perf 必做 4：markdown.inlineMath=false（dist 实际选项名，走
            // options.preview.markdown.inlineMath → lute.SetInlineMath），
            // Lute 不再把 `$...$` 解析为行内公式——题库 shell 内容 `$!`
            // 不再触发 KaTeX 误判报错；公式按 N7 语义原样文本呈现。
            preview: {
              markdown: { inlineMath: false },
              // M-5：同 editor/preview.ts 的 MATH_ENGINE_OFF——mathRender 运行时
              // 仅在 'KaTeX'/'MathJax' 两分支注入公式库，'none' 为合法关闭值
              // （vditor dist/index.js mathRender 两分支实证，dist:3518/3554 附近）
              math: { engine: MATH_ENGINE_OFF },
            },
            // 原型不需要 localStorage 草稿缓存（state/drafts 属 Task 3 职责）。
            cache: { enable: false },
            after: () => {
              mounted = true
              // 构造时未指定 initial mode 概念，默认 edit；若控制器 mount 前
              // 期望 read，可在 mount 后立即 setMode('read')。
              mode = 'edit'
              // 初始 value 经 options 注入，不进 undo 栈；但为避免「以读态
              // 打开 → 切编辑 → Ctrl+Z 顶出历史内容」（修复 1 顺带项），把
              // 当前快照重置为 undo 起点（公开 API，清空 undo & redo 栈）。
              vditor?.clearStack()
              resolve()
            },
            input: () => emitChange(),
          })
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)))
        }
      })
    },

    getMarkdown(): string {
      assertUsable()
      return stripOpenAttributes(vditor!.getValue())
    },

    setMode(next: EditorMode): void {
      assertUsable()
      if (next === mode) return
      const instance = vditor!
      if (next === 'read') {
        instance.disabled()
        applyReadLock(instance)
      } else {
        releaseReadLock(instance)
        instance.enable()
      }
      mode = next
    },

    onChange(cb: () => void): void {
      if (destroyed) throw new Error('EditorAdapter 已销毁')
      callbacks.push(cb)
    },

    insertAtCursor(md: string): void {
      assertUsable()
      vditor!.insertValue(md, true)
    },

    destroy(): void {
      if (destroyed) return
      destroyed = true
      mounted = false
      callbacks.length = 0
      const instance = vditor
      vditor = null
      instance?.destroy()
    },
  }
}
