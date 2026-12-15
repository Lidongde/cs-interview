/**
 * 读态链路集成测试：打开文档 → 渲染前净化 → Lute 渲染 → 目录/标题一致性。
 *
 * 这条链路就是线上出问题的路径：
 *   openFile → mountDocument（净化收口）→ mountPreviewDocument → Vditor.preview（Lute）
 * 题库里行首孤立的 `$$`（如 Linux-01.md:3847 的 shell 变量表）会被 Lute 当成
 * 块级公式开头吞掉余下文档 → 目录 207 条、DOM 只有 101 个标题 → 点第 99 题
 * 报「未找到标题」。
 *
 * 断言口径：
 * - 未净化：真实 Lute 渲染出现 language-math（块级公式块）且标题数少于目录数；
 * - 净化后：预览 HTML 不再出现 language-math，标题数与目录条目数一致，
 *   且可见文本里的 `$$` 仍然原样显示（CommonMark：\$ → 字面 $）。
 */
import './helpers/stub-dom'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { prepareDocForRender } from '../src/main'
import { extractTocEntries } from '../src/ui/toc'
import { normalizeEol } from '../src/util/eol'
import { countRenderedHeadings, loadLute } from './helpers/lute'

const fixture = normalizeEol(readFileSync('tests/fixtures/math-truncation.md', 'utf8'))

describe('读态链路：渲染前中和块级公式分隔符', () => {
  it('未净化时：Lute 把行首 $$ 当成块级公式块，标题数少于目录条目数', () => {
    const html = loadLute().Md2HTML(fixture)
    expect(html).toContain('language-math')
    expect(countRenderedHeadings(html)).toBeLessThan(extractTocEntries(fixture).length)
  })

  it('净化后：预览 HTML 不再出现 language-math，标题数与目录条目数一致', () => {
    const prepared = prepareDocForRender({ path: 'nowcoder_data/output/Linux-01.md', sha: 'sha-1', content: fixture })
    const html = loadLute().Md2HTML(prepared.content)
    expect(html).not.toContain('language-math')
    expect(countRenderedHeadings(html)).toBe(extractTocEntries(prepared.content).length)
    // 可见内容不变：$$ 仍按字面呈现（CommonMark：\$ 渲染为字面 $）
    expect(html).toContain('$$')
    expect(html).toContain('当前程式的PID')
  })

  it('语义不被破坏：path/sha 原样保留，原对象不被修改', () => {
    const doc = { path: 'nowcoder_data/output/Linux-01.md', sha: 'sha-1', content: fixture }
    const prepared = prepareDocForRender(doc)
    expect(prepared.path).toBe(doc.path)
    expect(prepared.sha).toBe(doc.sha)
    expect(doc.content).toBe(fixture) // 原对象未改动
    expect(prepared.content).not.toBe(fixture)
  })

  it('内容里没有 $$ 时原样返回（连对象身份都不变）', () => {
    const doc = { path: 'a.md', sha: 'sha-2', content: '# 标题\n\n正文\n' }
    expect(prepareDocForRender(doc)).toBe(doc)
  })
})
