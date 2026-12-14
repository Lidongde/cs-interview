/**
 * 题目目录（TOC）与锚点跳转（Task 8）。
 *
 * 上游对齐（按源码真实导出使用，未杜撰）：
 * - markdown/details.ts:34 findDetailsBlocks(src) → DetailsBlock[]
 *   （start/end 为 0 基行号，含两端；body 为块内正文）
 * - util/eol.ts:8 normalizeEol(s) → string（CRLF → LF）
 *
 * 三条硬约束：
 * 1. 目录条目必须能对应到编辑器 DOM 里的标题：正文 `### 第 50 题` 在 vditor
 *    渲染后是 <h3>，其 textContent 含「第 50 题」。匹配时两侧同样去掉空白与
 *    markdown 强调符号（* _ ` ~）后做 includes 比较（见 normalizeText）。
 * 2. details 块内部的标题不是真标题（是答案区碎片），必须跳过——用
 *    findDetailsBlocks 判定块范围（details.ts:34）。
 * 3. 跳转只在编辑器 DOM 内做（editorRoot = elements.editor，它是滚动容器
 *    overflow:auto），scrollIntoView 会滚动最近的可滚动祖先，即编辑器容器。
 *
 * 纯度约定：extractTocEntries 不碰 DOM（可在 node 环境单测）；
 * renderToc / jumpToHeading 需要 DOM（浏览器侧使用）。
 */

import { findDetailsBlocks } from '../markdown/details'
import { normalizeEol } from '../util/eol'

/** 目录条目：标题文本 + 层级（1..6） */
export interface TocEntry {
  text: string
  level: number
}

/** ATX 标题行：行首 1~6 个 # 且其后至少一个空白 */
const HEADING_RE = /^(#{1,6})\s+(.+)$/
/**
 * 行尾闭合 # 序列（CommonMark ATX closing sequence）：仅当 # 前有空白才算闭合
 * （后随只允许空白）。`### 第 1 题 ###` 渲染后的 textContent 是「第 1 题」，
 * 不剥离会导致目录文本与 DOM 文本失配（死目录项）。
 */
const TRAILING_CLOSE_RE = /\s+#+\s*$/
/** 围栏代码块起始行：行首 3 个以上 ` 或 ~（后随 info string 不影响开栏） */
const FENCE_RE = /^(`{3,}|~{3,})/

/** 命中标题的临时高亮 class（样式在 main.ts 的 APP_CSS 里） */
const HIT_CLASS = 'harmonymd-toc-hit'
/** 目录项"刚被点击"的可见反馈 class */
const ACTIVE_CLASS = 'harmonymd-toc-active'
/** 高亮/点击反馈的存活时长（毫秒） */
const HIT_DURATION_MS = 1800

/**
 * 归一化文本用于标题匹配：去掉所有空白与 markdown 强调/行内代码符号。
 * 两侧（目录文本 / DOM textContent）用同一函数处理，保证可比。
 */
function normalizeText(s: string): string {
  return s.replace(/\s+/g, '').replace(/[*_`~]/g, '')
}

/** details 块覆盖的行号集合（0 基，含 start 与 end 两端） */
function detailsLineSet(src: string): Set<number> {
  const covered = new Set<number>()
  for (const block of findDetailsBlocks(src)) {
    for (let i = block.start; i <= block.end; i++) covered.add(i)
  }
  return covered
}

/**
 * 围栏代码块覆盖的行号集合（含围栏行本身）。
 *
 * 说明（超出钉死规则的最小增强，理由见报告）：真实样本 RAG.md 第 179 题里
 * 有 python 代码块，块内的 `# 文档嵌入` 是注释而非标题；渲染后它是 <pre> 里
 * 的一行，DOM 中不存在对应 <h1>，若进目录就点了跳不过去。故围栏内的行跳过。
 *
 * 闭合判定按 CommonMark：与开栏**同字符**、长度 ≥ 开栏、其后只允许空白
 * （进入本函数前已 trim）。因此块内一行 ```md（嵌套围栏演示常见写法）
 * 不会被提前判闭；开栏允许带 info string（如 ```python）。
 * 未闭合围栏一直覆盖到 EOF。
 */
function fenceLineSet(lines: string[]): Set<number> {
  const covered = new Set<number>()
  let openChar: string | null = null
  let openLen = 0
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (openChar !== null) {
      covered.add(i)
      let isClose = trimmed.length >= openLen
      if (isClose) {
        for (let j = 0; j < trimmed.length; j++) {
          if (trimmed[j] !== openChar) {
            isClose = false
            break
          }
        }
      }
      if (isClose) {
        openChar = null
        openLen = 0
      }
      continue
    }
    const m = trimmed.match(FENCE_RE)
    if (m) {
      covered.add(i)
      openChar = m[1][0]
      openLen = m[1].length
    }
  }
  return covered
}

/**
 * 从 markdown 中提取标题目录（纯函数，不碰 DOM）。
 *
 * - 只认行首 ATX 标题（`^#{1,6}\s+`），文本去掉井号与首尾空白；
 * - 行尾闭合 # 序列剥离（仅当 # 前有空白）：`### 第 1 题 ###` → 「第 1 题」；
 *   `# 标题#字面`（# 前无空白）不剥离；`### ###` 剥完只剩开栏串、不再满足
 *   HEADING_RE，自然按无标题处理；
 * - details 块内部的行跳过（答案区碎片，不是标题）；
 * - 围栏代码块内的行跳过（代码注释不是标题）。
 */
export function extractTocEntries(markdown: string): TocEntry[] {
  if (!markdown) return []
  const src = normalizeEol(markdown)
  const lines = src.split('\n')
  const skipped = detailsLineSet(src)
  const fenced = fenceLineSet(lines)
  const entries: TocEntry[] = []
  for (let i = 0; i < lines.length; i++) {
    if (skipped.has(i) || fenced.has(i)) continue
    const m = lines[i].replace(TRAILING_CLOSE_RE, '').match(HEADING_RE)
    if (!m) continue
    const text = m[2].trim()
    if (!text) continue
    entries.push({ text, level: m[1].length })
  }
  return entries
}

/**
 * 渲染目录到容器（会清空容器原有内容），点击某项回调其标题文本。
 *
 * - 沿用 ui/tree.ts 的纯 DOM 风格（ul > li > button），不引入新框架；
 * - 重绘时保留容器滚动位置（编辑态刷新目录不打断用户浏览位置）。
 */
export function renderToc(
  container: HTMLElement,
  entries: TocEntry[],
  jump: (text: string) => void,
): void {
  const keepScrollTop = container.scrollTop
  const list = document.createElement('ul')
  list.className = 'harmonymd-toc-list'

  let activeButton: HTMLButtonElement | null = null
  let activeTimer: ReturnType<typeof setTimeout> | undefined

  for (const entry of entries) {
    const item = document.createElement('li')
    item.className = `harmonymd-toc-item harmonymd-toc-lv${entry.level}`

    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'harmonymd-toc-btn'
    button.textContent = entry.text
    button.title = entry.text
    button.dataset.tocText = entry.text

    button.addEventListener('click', () => {
      // 目录项自身的可见反馈（与编辑器内的高亮相互独立）
      if (activeButton) activeButton.classList.remove(ACTIVE_CLASS)
      activeButton = button
      button.classList.add(ACTIVE_CLASS)
      if (activeTimer !== undefined) clearTimeout(activeTimer)
      activeTimer = setTimeout(() => {
        button.classList.remove(ACTIVE_CLASS)
        if (activeButton === button) activeButton = null
        activeTimer = undefined
      }, HIT_DURATION_MS)
      jump(entry.text)
    })

    item.appendChild(button)
    list.appendChild(item)
  }

  container.replaceChildren(list)

  // 重绘不破坏滚动位置：先同步还原一次，布局未完成时再兜一次
  container.scrollTop = keepScrollTop
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      if (container.scrollTop !== keepScrollTop) container.scrollTop = keepScrollTop
    })
  }
}

/** 当前被高亮的标题元素（同一时刻只保留一个） */
let hitElement: Element | null = null
let hitTimer: ReturnType<typeof setTimeout> | undefined

function clearHit(): void {
  if (hitTimer !== undefined) {
    clearTimeout(hitTimer)
    hitTimer = undefined
  }
  if (hitElement) {
    hitElement.classList.remove(HIT_CLASS)
    hitElement = null
  }
}

/**
 * 在编辑器 DOM 中跳到标题。
 *
 * - 查找范围：editorRoot 下的 h1..h6（不限 h3）；
 * - 匹配：归一化（去空白与强调符号）后做包含比较；
 * - 命中后滚动到该标题（scrollIntoView 滚动的是编辑器容器）并加临时高亮
 *   class，约 1.8s 后自动移除；
 * - 返回是否命中（未命中由调用方给用户可见提示）。
 */
export function jumpToHeading(editorRoot: HTMLElement, text: string): boolean {
  const needle = normalizeText(text)
  if (!needle) return false

  const headings = Array.from(
    editorRoot.querySelectorAll('h1, h2, h3, h4, h5, h6'),
  )
  let target: Element | null = null
  for (const node of headings) {
    const hay = normalizeText(node.textContent || '')
    if (hay && hay.includes(needle)) {
      target = node
      break
    }
  }
  if (!target) return false

  clearHit()
  target.classList.add(HIT_CLASS)
  hitElement = target
  target.scrollIntoView({ block: 'start' })

  hitTimer = setTimeout(() => {
    target.classList.remove(HIT_CLASS)
    if (hitElement === target) hitElement = null
    hitTimer = undefined
  }, HIT_DURATION_MS)

  return true
}
