/**
 * 仓库文件树（只渲染 .md，修复 3：按 `/` 分层的折叠目录）。
 *
 * - 过滤：只保留 blob 且路径以 .md 结尾的条目（目录 tree 条目不渲染）；
 * - 分组：groupTreeEntries 把全路径数组折成目录/文件树——目录行只做折叠切换
 *   （显示「名 · N 个 .md」），.md 文件叶子行为与旧版一致（点击打开）；
 * - 排序：目录先于文件，同级按名称码点序。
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

/** 分层树节点：目录（可折叠）或 .md 文件叶子 */
export interface TreeNode {
  kind: 'dir' | 'file'
  /** dir：目录前缀（不含尾 '/'）；file：完整文件路径 */
  path: string
  /** dir：目录名（最后一段）；file：文件名 */
  name: string
  /** dir：递归包含的 .md 数；file：0 */
  count: number
  /** 仅 dir 有子节点；file 恒为空数组 */
  children: TreeNode[]
}

/** 同级排序：目录先于文件，其余按 name 码点序 */
function sortNodes(nodes: TreeNode[]): TreeNode[] {
  return nodes.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
  })
}

/**
 * 把 .md 全路径数组折成分层树（纯函数，供 node 单测）。
 *
 * - 输入不要求有序：函数内部按「目录先于文件、同级码点序」整理；
 * - 递归计数：目录的 count 为其子树内全部 .md 数；
 * - 空输入返回空数组；仅文件（无 `/`）时平铺为文件节点（与旧版渲染等价）。
 */
export function groupTreeEntries(paths: string[]): TreeNode[] {
  /** trie 节点：段名 → 子树 */
  interface TrieDir {
    dirs: Map<string, TrieDir>
    files: Map<string, string> // 文件名 → 完整路径
  }
  const root: TrieDir = { dirs: new Map(), files: new Map() }

  for (const p of paths) {
    const segments = p.split('/')
    if (segments.length < 2) {
      root.files.set(p, p)
      continue
    }
    let cur = root
    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i]
      let next = cur.dirs.get(seg)
      if (!next) {
        next = { dirs: new Map(), files: new Map() }
        cur.dirs.set(seg, next)
      }
      cur = next
    }
    const fileName = segments[segments.length - 1]
    if (!cur.files.has(fileName)) cur.files.set(fileName, p)
  }

  const build = (dir: TrieDir, prefix: string): TreeNode[] => {
    const nodes: TreeNode[] = []
    for (const [name, child] of dir.dirs) {
      const childPrefix = prefix ? `${prefix}/${name}` : name
      const children = build(child, childPrefix)
      // 递归计数：目录的 count = 子树内 .md 总数（文件节点 count 恒为 0，
      // 因此求和时文件按 1 计）
      const count = children.reduce(
        (sum, n) => sum + (n.kind === 'file' ? 1 : n.count),
        0,
      )
      nodes.push({ kind: 'dir', path: childPrefix, name, count, children })
    }
    for (const [name, fullPath] of dir.files) {
      nodes.push({ kind: 'file', path: fullPath, name, count: 0, children: [] })
    }
    return sortNodes(nodes)
  }

  return build(root, '')
}

/** 手动展开过的目录（整页会话内记忆） */
const expandedDirs = new Set<string>()

/** 手动收起过的目录（优先于默认展开判定） */
const collapsedDirs = new Set<string>()

/** 目录默认展开判定：含「直接文件子节点」的目录默认展开（其余折叠） */
function isExpanded(node: TreeNode): boolean {
  if (expandedDirs.has(node.path)) return true
  if (collapsedDirs.has(node.path)) return false
  return node.children.some((c) => c.kind === 'file')
}

/**
 * 渲染文件树到容器（会清空容器原有内容）。
 *
 * @param onPick 点击某个 .md 文件叶子时回调其仓库内路径
 */
export function renderTree(
  container: HTMLElement,
  entries: TreeEntry[],
  onPick: (path: string) => void,
): void {
  const paths = pickMarkdownEntries(entries).map((e) => e.path)
  const rootList = document.createElement('ul')
  rootList.className = 'harmonymd-tree-list'

  /** 渲染一层节点到 parent（目录行点击时按当前折叠状态整树重绘） */
  const renderNodes = (parent: HTMLElement, nodes: TreeNode[]): void => {
    for (const node of nodes) {
      const item = document.createElement('li')
      item.className = 'harmonymd-tree-item'
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'harmonymd-tree-btn'
      if (node.kind === 'dir') {
        const expanded = isExpanded(node)
        button.classList.add('harmonymd-tree-dir-btn')
        button.textContent = `${expanded ? '▾' : '▸'} ${node.name} · ${node.count} 个 .md`
        button.title = `${node.path}/（${node.count} 个 .md）`
        button.addEventListener('click', () => {
          if (expanded) {
            expandedDirs.delete(node.path)
            collapsedDirs.add(node.path)
          } else {
            collapsedDirs.delete(node.path)
            expandedDirs.add(node.path)
          }
          rootList.replaceChildren()
          renderNodes(rootList, groupTreeEntries(paths))
        })
        item.appendChild(button)
        if (expanded) {
          const sub = document.createElement('ul')
          sub.className = 'harmonymd-tree-list harmonymd-tree-sublist'
          renderNodes(sub, node.children)
          item.appendChild(sub)
        }
      } else {
        button.textContent = node.name
        button.title = node.path
        button.dataset.path = node.path
        button.addEventListener('click', () => onPick(node.path))
        item.appendChild(button)
      }
      parent.appendChild(item)
    }
  }

  renderNodes(rootList, groupTreeEntries(paths))
  container.replaceChildren(rootList)
}
