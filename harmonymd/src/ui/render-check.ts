/**
 * 渲染完整性兜底检测（读态预览挂载后）。
 *
 * 背景：题库文档里若出现未闭合的块级语法（例如行首孤立的 `$$` 被 Lute 当成
 * 块级公式开头，一路吃到文件尾），目录里仍然有条目、DOM 里却没有对应标题，
 * 用户点目录会得到「未找到标题」。见 src/markdown/sanitize.ts 的 rationale。
 *
 * 检测口径：目录条目数（ui/toc.ts 的 extractTocEntries）vs 预览 DOM 里
 * h1~h6 的实际数量。目录数 > DOM 数 → 认为有标题没渲染出来。
 *
 * 近似性说明（重要）：jumpToHeading 在匹配前会做归一化（去空白、去 * _ ` ~），
 * 目录条目与标题文本之间存在去重/归一化差异，且目录可能收录了正文外的小标题，
 * 所以两个计数不是严格一一对应；本检测只作为**近似告警**，用于提示用户
 * 「文档可能渲染不完整」，不做任何阻断。
 */

import { showToast } from './toast'

/** 渲染完整性判定结果 */
export interface RenderCompleteness {
  /** 是否看起来完整（DOM 标题数不少于目录条目数） */
  complete: boolean
  /** 疑似未渲染的标题数量（目录数 - DOM 数，最小 0） */
  missing: number
}

/**
 * 比较目录条目数与 DOM 标题数，判断渲染是否可能不完整。
 *
 * @param tocCount       目录条目数
 * @param domHeadingCount DOM 中 h1~h6 的实际数量
 */
export function checkRenderCompleteness(tocCount: number, domHeadingCount: number): RenderCompleteness {
  const missing = Math.max(0, tocCount - domHeadingCount)
  return { complete: missing === 0, missing }
}

/**
 * 生成渲染不完整时的提示文案。
 *
 * @param missing 疑似未渲染的标题数量
 */
export function renderIncompleteMessage(missing: number): string {
  return `文档渲染不完整：${missing} 个标题未渲染（可能存在未闭合语法）`
}

/**
 * 统计预览宿主节点里渲染出来的标题数量。
 *
 * @param host 预览容器（host.querySelectorAll('h1,h2,h3,h4,h5,h6')）
 */
export function countDomHeadings(host: ParentNode | null | undefined): number {
  if (!host || typeof host.querySelectorAll !== 'function') return 0
  return host.querySelectorAll('h1,h2,h3,h4,h5,h6').length
}

/**
 * 预览挂载后调用：目录条目多于 DOM 标题时弹 toast + console.warn。
 *
 * 计数对比是近似告警（见文件头说明），不阻断任何操作。
 *
 * @param host       预览容器
 * @param tocCount   目录条目数
 * @returns 判定结果
 */
export function warnIfRenderIncomplete(host: ParentNode | null | undefined, tocCount: number): RenderCompleteness {
  const result = checkRenderCompleteness(tocCount, countDomHeadings(host))
  if (!result.complete) {
    const message = renderIncompleteMessage(result.missing)
    console.warn(`[harmonymd] ${message}`, { tocCount, domHeadingCount: countDomHeadings(host) })
    showToast(message, 'error')
  }
  return result
}
