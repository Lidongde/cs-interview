/**
 * 读态静态渲染（修复 1）：与编辑器适配器无关，read 模式统一走
 * Vditor.preview 一次性管线（lute → innerHTML → 内容主题/高亮/公式后处理）。
 *
 * 为什么不再复用 Vditor IR 实例做读态：
 * - IR（所见即所得编辑器的中间态）挂大文档慢（重 6024 行内容），而读态
 *   根本不需要编辑器实例；
 * - Vditor.preview 是官方静态渲染入口：after() 即就绪信号，不会触发编辑器
 *   undo 队列，也就没有 IR 读态下 undo 栈把历史编辑顶出来的风险；
 * - hljs.enable=true + style 'github'（perf 必做 5）：preview 管线本身会调
 *   highlightRender（dist/index.js:2469 区 previewRender），但 enable 默认
 *   值依赖合并选项，显式开启并把样式钉在本地 cdn（/vditor/dist/js/highlight.js/
 *   highlight.min.js + styles/github.min.css），无外网依赖；
 * - math.engine='none'：mathRender 只在 engine 为 KaTeX/MathJax 时注入公式库
 *   （dist mathRender 源码两个分支），'none' 两个分支都不进，类型声明只有两值
 *   故做最小类型旁路；
 * - markdown.inlineMath=false（perf 必做 4，dist 实际选项名）：Lute 的
 *   SetInlineMath 开关（dist/index.js:4136）——关闭后 `$...$` 不再被解析为
 *   行内公式（题库 shell 内容 `$!` 不再触发 KaTeX 误判报错；N7 语义：公式
 *   原样文本呈现）。IR 侧同口径见 editor/vditor.ts 的 preview.markdown。
 */

import Vditor from 'vditor'
import 'vditor/dist/index.css'

/** 本地 lute/资产根：vite public/vditor（构建产物内自包含，无外网依赖） */
export const VDITOR_CDN = '/vditor'

/**
 * 静态渲染超时（perf 必做 2）：Vditor.preview 的资源（lute/i18n/icons/hljs）
 * 加载失败时管线 reject，但若资产 404 且 addScript 静默卡住，管线可能永不
 * settle——与 openFile 的 30s race 同口径兜底。
 */
export const PREVIEW_TIMEOUT_MS = 30000

/**
 * M-5：vditor 的类型层只接受 'KaTeX' | 'MathJax'，但 mathRender 运行时仅在
 * 这两个分支里注入公式库，engine='none' 两个分支都不进——是合法的「关闭公式」
 * 值（vditor dist/index.js mathRender 源码两分支实证，见 dist:3518/3554 附近）。
 * 用命名常量承载这次最小类型旁路，避免裸 `as unknown as 'KaTeX'` 散落难查。
 */
const MATH_ENGINE_OFF = 'none' as unknown as 'KaTeX'

/** 供 IR 侧（editor/vditor.ts）与读态共用同一关闭常量与注释口径 */
export { MATH_ENGINE_OFF }

/**
 * 在容器内挂载静态只读渲染（会清空容器原有内容）。
 *
 * settle 保证（perf 必做 2）：
 * - Vditor.preview 返回 Promise（async 管线）——必须接住它的 rejection，
 *   否则 unhandled rejection 且本 Promise 永不 settle（静默挂起根因）；
 * - after()（管线同步完成）与管线 promise 双路收敛，以先到者为准；
 * - 30s 超时兜底 reject，调用方 toast「渲染失败：…」。
 * 调用方如需防乱序，应自行比对 state.openSeq（与编辑器挂载同一口径）。
 */
export function mountStaticPreview(container: HTMLElement, markdown: string): Promise<void> {
  const host = document.createElement('div')
  host.className = 'harmonymd-static-preview vditor-reset'
  container.replaceChildren(host)
  return new Promise<void>((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      reject(
        new Error(
          `渲染超时（${PREVIEW_TIMEOUT_MS / 1000}s）：本地渲染资源加载未完成，请刷新页面重试`,
        ),
      )
    }, PREVIEW_TIMEOUT_MS)
    const settleOk = (): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve()
    }
    const settleFail = (err: unknown): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(err instanceof Error ? err : new Error(String(err)))
    }
    try {
      const pipeline = Vditor.preview(host, markdown, {
        cdn: VDITOR_CDN,
        lang: 'zh_CN',
        mode: 'light',
        hljs: { enable: true, style: 'github' },
        math: { engine: MATH_ENGINE_OFF },
        markdown: { inlineMath: false },
        after: settleOk,
      })
      void pipeline.then(settleOk, settleFail)
    } catch (err) {
      settleFail(err)
    }
  })
}

/**
 * 「展开全部折叠块 / 收起全部」切换的下一步状态（纯函数，供 node 单测）：
 * 存在未展开 → 应全部展开；否则 → 应全部收起。
 */
export function nextDetailsOpenState(items: ReadonlyArray<{ open: boolean }>): boolean {
  return items.some((d) => !d.open)
}

/** 把折叠块列表批量置为目标开合状态（纯函数，供 node 单测） */
export function setAllDetailsOpen(items: ReadonlyArray<{ open: boolean }>, open: boolean): void {
  for (const d of items) d.open = open
}
