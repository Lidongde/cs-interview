/**
 * 读态链路集成测试：用**真实 Lute** 验证块级公式分隔符中和的效果。
 *
 * 复现的缺陷（Linux-01.md:3847 实证）：
 * 题库里出现「行首未配对的 $$」（shell 变量表 `  $$       当前程式的PID`），
 * Lute 把它当成块级公式开头，一路吃到文件尾 → 第 99 题起整段变成转义文本，
 * 目录里有条目、DOM 里没有对应标题，点了报「未找到标题」。
 *
 * 断言口径：
 * - 中和前：真实渲染结果里出现 language-math（块级公式块），标题数少于目录条目数；
 * - 中和后：预览 HTML 不再出现 language-math，标题数与目录条目数一致。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { escapeMathBlockDelimiters } from '../src/markdown/sanitize'
import { extractTocEntries } from '../src/ui/toc'
import { normalizeEol } from '../src/util/eol'
import { countRenderedHeadings, loadLute } from './helpers/lute'

const sample = normalizeEol(readFileSync('tests/fixtures/math-truncation.md', 'utf8'))

describe('块级公式分隔符中和（真实 Lute 渲染）', () => {
  it('中和前：未配对的行首 $$ 会变成块级公式块并吞掉后续标题', () => {
    const html = loadLute().Md2HTML(sample)
    expect(html).toContain('language-math')
    expect(countRenderedHeadings(html)).toBeLessThan(extractTocEntries(sample).length)
  })

  it('中和后：预览 HTML 不再出现 language-math，标题数与目录一致', () => {
    const sanitized = escapeMathBlockDelimiters(sample)
    const html = loadLute().Md2HTML(sanitized)
    expect(html).not.toContain('language-math')
    expect(countRenderedHeadings(html)).toBe(extractTocEntries(sanitized).length)
  })

  it('中和后：围栏代码块与行内代码 span 里的 $$ 原样保留', () => {
    const sanitized = escapeMathBlockDelimiters(sample)
    expect(sanitized).toContain('kill -s SIGSEGV $$')
    expect(sanitized).toContain('`$$`')
  })
})
