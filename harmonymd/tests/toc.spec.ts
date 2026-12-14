import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { extractTocEntries, jumpToHeading } from '../src/ui/toc'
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

  it('行尾闭合 # 序列剥离：### 第 1 题 ### 提取为「第 1 题」', () => {
    expect(extractTocEntries('### 第 1 题 ###\n')).toEqual([
      { text: '第 1 题', level: 3 },
    ])
    // 整行退化为空：剥完只剩开栏串、不再满足标题行 → 无条目
    expect(extractTocEntries('### ###\n')).toEqual([])
  })

  it('# 前无空白的行尾 # 是字面量，不剥离', () => {
    expect(extractTocEntries('# 标题#字面\n')).toEqual([
      { text: '标题#字面', level: 1 },
    ])
  })

  it('未闭合围栏到 EOF：其后标题全部不入目录', () => {
    const md = [
      '### 第 1 题',
      '',
      '```python',
      '# 注释',
      '### 看似标题',
      '',
    ].join('\n')
    expect(extractTocEntries(md).map((e) => e.text)).toEqual(['第 1 题'])
  })

  it('块内带 info string 的 ```md 行不提前闭合围栏', () => {
    const md = [
      '### 第 1 题',
      '',
      '```python',
      '# 注释',
      '```md',
      '### 伪标题',
      '```',
      '',
      '### 第 2 题',
    ].join('\n')
    const entries = extractTocEntries(md)
    expect(entries.map((e) => e.text)).toEqual(['第 1 题', '第 2 题'])
    expect(entries.some((e) => e.text.includes('伪标题'))).toBe(false)
  })

  it('~~~ 波浪围栏内的标题同样跳过', () => {
    const md = [
      '### 第 1 题',
      '',
      '~~~',
      '### 波浪块内的标题',
      '~~~',
      '',
      '### 第 2 题',
    ].join('\n')
    expect(extractTocEntries(md).map((e) => e.text)).toEqual(['第 1 题', '第 2 题'])
  })
})

/* ---- jumpToHeading 的最小 DOM 桩：只实现其触达的 API（node 环境无 document） ---- */
function stubHeading(tag: string, text: string) {
  const classes = new Set<string>()
  return {
    tagName: tag.toUpperCase(),
    textContent: text,
    scrolled: 0,
    classList: {
      add: (c: string) => classes.add(c),
      remove: (c: string) => classes.delete(c),
      contains: (c: string) => classes.has(c),
    },
    scrollIntoView() {
      this.scrolled += 1
    },
  }
}

function stubEditorRoot(headings: ReturnType<typeof stubHeading>[]) {
  return {
    querySelectorAll(selector: string) {
      const tags = new Set(selector.split(',').map((s) => s.trim().toUpperCase()))
      return headings.filter((h) => tags.has(h.tagName))
    },
  }
}

describe('jumpToHeading', () => {
  it('目录文本含强调符号时按归一化文本命中（normalizeText 约定）', () => {
    // **x** 渲染后 DOM textContent 是 x；目录文本保留原始 markdown
    const heading = stubHeading('h2', 'x')
    const hit = jumpToHeading(
      stubEditorRoot([heading]) as unknown as HTMLElement,
      '**x**',
    )
    expect(hit).toBe(true)
    expect(heading.scrolled).toBe(1)
    expect(heading.classList.contains('harmonymd-toc-hit')).toBe(true)
  })

  it('未命中返回 false 且不加高亮', () => {
    const heading = stubHeading('h2', 'x')
    const hit = jumpToHeading(
      stubEditorRoot([heading]) as unknown as HTMLElement,
      'y',
    )
    expect(hit).toBe(false)
    expect(heading.classList.contains('harmonymd-toc-hit')).toBe(false)
  })
})
