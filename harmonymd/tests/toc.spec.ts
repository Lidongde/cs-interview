import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { extractTocEntries } from '../src/ui/toc'
import { normalizeEol } from '../src/util/eol'

// 真实样本切片（与 details.spec.ts 同源，统一走 src/util/eol.ts）
const ragHead = normalizeEol(readFileSync('tests/fixtures/rag-head.md', 'utf8'))

describe('extractTocEntries', () => {
  it('提取标题文本与层级（去掉井号与首尾空白）', () => {
    const entries = extractTocEntries('# 一级标题\n\n正文\n\n### 第 50 题  [单选]\n\n###### 六级\n')
    expect(entries).toEqual([
      { text: '一级标题', level: 1 },
      { text: '第 50 题  [单选]', level: 3 },
      { text: '六级', level: 6 },
    ])
  })

  it('details 块内部的标题被跳过（答案区碎片不是标题）', () => {
    const md = [
      '### 第 1 题',
      '',
      '<details>',
      '<summary>点击查看答案与解析</summary>',
      '',
      '### 内部标题',
      '',
      '</details>',
      '',
      '### 第 2 题',
      '',
    ].join('\n')
    const entries = extractTocEntries(md)
    expect(entries.map((e) => e.text)).toEqual(['第 1 题', '第 2 题'])
    expect(entries.some((e) => e.text.includes('内部标题'))).toBe(false)
  })

  it('层级 level 取井号个数（1..6）', () => {
    const md = '# a\n## b\n### c\n#### d\n##### e\n###### f\n'
    expect(extractTocEntries(md).map((e) => e.level)).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('空文档返回空数组', () => {
    expect(extractTocEntries('')).toEqual([])
    expect(extractTocEntries('\n\n  \n')).toEqual([])
  })

  it('CRLF 归一后 details 块仍被跳过（行边界与 details.ts 一致）', () => {
    const md = '### 第 1 题\r\n\r\n<details>\r\n\r\n### 内部标题\r\n\r\n</details>\r\n'
    expect(extractTocEntries(md).map((e) => e.text)).toEqual(['第 1 题'])
  })

  it('围栏代码块里的 # 行不是标题（代码注释）', () => {
    const md = '### 第 179 题\n\n```python\n# 文档嵌入\n# 查询嵌入\n```\n\n### 第 180 题\n'
    expect(extractTocEntries(md).map((e) => e.text)).toEqual(['第 179 题', '第 180 题'])
  })

  it('非标题行不进目录（井号后无空格 / 井号超过 6 个 / 引用块内标题）', () => {
    const md = '#标题\n####### 七个井号\n> ### 引用里的标题\n### 真标题\n'
    expect(extractTocEntries(md).map((e) => e.text)).toEqual(['真标题'])
  })

  it('真实样本切片：只有「第 1 题」一条目录项', () => {
    const entries = extractTocEntries(ragHead)
    expect(entries).toHaveLength(1)
    expect(entries[0].text).toBe('第 1 题  [单选]')
    expect(entries[0].level).toBe(3)
  })
})
