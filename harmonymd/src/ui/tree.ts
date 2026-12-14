/**
 * 仓库文件树（只渲染 .md）。
 *
 * - 过滤：只保留 blob 且路径以 .md 结尾的条目（目录 tree 条目不渲染）；
 * - 排序：按路径码点序升序（同目录文件自然相邻，'/'(0x2F) 排在字母前，
 *   目录内文件会聚在目录路径之后）；
 * - 渲染：纯 DOM，无框架；点击条目回调路径。
 */

import type { TreeEntry } from '../api/types'

/** 是否是 markdown 文件条目 */
export function isMarkdownEntry(entry: TreeEntry): boolean {
  return entry.type === 'blob' && entry.path.toLowerCase().endsWith('.md')
}

/** 过滤 + 排序后的 .md 条目 */
export function pickMarkdownEntries(entries: TreeEntry[]): TreeEntry[] {
  return entries
    .filter(isMarkdownEntry)
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/**
 * 渲染文件树到容器（会清空容器原有内容）。
 *
 * @param onPick 点击某个 .md 条目时回调其仓库内路径
 */
export function renderTree(
  container: HTMLElement,
  entries: TreeEntry[],
  onPick: (path: string) => void,
): void {
  const list = document.createElement('ul')
  list.className = 'harmonymd-tree-list'
  for (const entry of entries) {
    const item = document.createElement('li')
    item.className = 'harmonymd-tree-item'
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'harmonymd-tree-btn'
    button.textContent = entry.path
    button.title = entry.path
    button.dataset.path = entry.path
    button.addEventListener('click', () => onPick(entry.path))
    item.appendChild(button)
    list.appendChild(item)
  }
  container.replaceChildren(list)
}
