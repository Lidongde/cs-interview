import { describe, it, expect } from 'vitest'
import { groupTreeEntries } from '../src/ui/tree'

/**
 * 修复 3（仓库树分层）的纯函数契约：
 * - 输入：listTree 过滤后的 .md 全路径数组（不要求有序）；
 * - 输出：按 `/` 分组的树，目录先于文件、同级按名称码点序；
 * - dir.count = 递归包含的 .md 数；file.count = 0；
 * - dir.path 为目录前缀（不含尾 `/`），file.path 为完整路径。
 */
describe('groupTreeEntries', () => {
  it('仅文件无目录：平铺为文件节点（码点序）', () => {
    const nodes = groupTreeEntries(['b.md', 'a.md'])
    expect(nodes).toEqual([
      { kind: 'file', path: 'a.md', name: 'a.md', count: 0, children: [] },
      { kind: 'file', path: 'b.md', name: 'b.md', count: 0, children: [] },
    ])
  })

  it('单层目录：目录先于文件，目录按名码点序', () => {
    const nodes = groupTreeEntries(['docs/b.md', 'docs/a.md', 'nowcoder/x.md', 'README.md'])
    expect(nodes.map((n) => n.name)).toEqual(['docs', 'nowcoder', 'README.md'])
    const docs = nodes[0]
    expect(docs.kind).toBe('dir')
    expect(docs.path).toBe('docs')
    expect(docs.count).toBe(2)
    expect(docs.children.map((c) => c.path)).toEqual(['docs/a.md', 'docs/b.md'])
  })

  it('深层路径逐级成树，中间层也是目录节点', () => {
    const nodes = groupTreeEntries(['assets/img/b/y.md', 'assets/img/a/x.md'])
    expect(nodes).toHaveLength(1)
    const assets = nodes[0]
    expect(assets).toMatchObject({ kind: 'dir', name: 'assets', path: 'assets', count: 2 })
    const img = assets.children[0]
    expect(img).toMatchObject({ kind: 'dir', name: 'img', path: 'assets/img', count: 2 })
    expect(img.children.map((c) => c.name)).toEqual(['a', 'b'])
    expect(img.children[0].children[0]).toMatchObject({
      kind: 'file',
      path: 'assets/img/a/x.md',
      name: 'x.md',
    })
  })

  it('多根：两个一级目录互不嵌套', () => {
    const nodes = groupTreeEntries(['b/2.md', 'a/1.md'])
    expect(nodes.map((n) => n.path)).toEqual(['a', 'b'])
    expect(nodes[0].children[0].path).toBe('a/1.md')
    expect(nodes[1].children[0].path).toBe('b/2.md')
  })

  it('计数正确：递归统计整棵子树内的 .md 数', () => {
    const nodes = groupTreeEntries([
      'root/d1/a.md',
      'root/d1/d2/b.md',
      'root/d1/d2/c.md',
      'root/top.md',
    ])
    const root = nodes.find((n) => n.name === 'root')
    expect(root?.count).toBe(4)
    const d1 = root?.children.find((n) => n.name === 'd1')
    expect(d1?.count).toBe(3)
    const d2 = d1?.children.find((n) => n.name === 'd2')
    expect(d2?.count).toBe(2)
    expect(d2?.children.every((n) => n.kind === 'file')).toBe(true)
  })

  it('同目录混合文件与子目录：目录在前、文件在后，各自码点序', () => {
    const nodes = groupTreeEntries(['docs/z.md', 'docs/sub/s.md', 'docs/a.md'])
    const docs = nodes[0]
    expect(docs.children.map((c) => `${c.kind}:${c.name}`)).toEqual([
      'dir:sub',
      'file:a.md',
      'file:z.md',
    ])
  })

  it('输入乱序不影响结果（函数内部排序）', () => {
    const a = groupTreeEntries(['x/b.md', 'root.md', 'x/a.md'])
    const b = groupTreeEntries(['root.md', 'x/a.md', 'x/b.md'])
    expect(a).toEqual(b)
  })

  it('空数组返回空数组', () => {
    expect(groupTreeEntries([])).toEqual([])
  })

  it('同名文件与目录路径互不干扰（docs.md 与 docs/）', () => {
    const nodes = groupTreeEntries(['docs.md', 'docs/inner.md'])
    expect(nodes.map((n) => n.name)).toEqual(['docs', 'docs.md'])
    expect(nodes[0].children[0].path).toBe('docs/inner.md')
  })
})
