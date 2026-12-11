import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { findDetailsBlocks, stripOpenAttributes } from '../src/markdown/details'
import { normalizeEol } from '../src/util/eol'
const rag = normalizeEol(readFileSync('tests/fixtures/rag-head.md', 'utf8')) // 统一走 src/util/eol.ts（Task 2）

describe('findDetailsBlocks', () => {
  it('RAG 第 1 题切片恰好 1 个 details 块', () => {
    const b = findDetailsBlocks(rag)
    expect(b).toHaveLength(1)
    expect(b[0].summary).toContain('点击查看答案与解析')
    expect(b[0].body.length).toBeGreaterThan(20)
    expect(b[0].openAttr).toBe(false)
  })
  it('open 属性被识别', () => {
    const b = findDetailsBlocks('<details open>\n\n正文\n\n</details>')
    expect(b[0].openAttr).toBe(true)
  })
  it('body 逐字保留含 --- 与代码围栏的正文', () => {
    const src = '<details>\n\n前\n\n---\n\n```js\nlet a = 1\n```\n\n后\n\n</details>'
    expect(findDetailsBlocks(src)[0].body).toContain('---')
    expect(findDetailsBlocks(src)[0].body).toContain('```js')
  })
})
describe('stripOpenAttributes', () => {
  it('仅去掉 details 标签上的 open，其余逐字节恒等', () => {
    expect(stripOpenAttributes('<details open>\nX\n</details>')).toBe('<details>\nX\n</details>')
  })
  it('无 open 的文档恒等', () => {
    expect(stripOpenAttributes(rag)).toBe(rag)
  })
  it('公式原文透传', () => {
    const src = '<details>\n\\(\\frac{7}{8} = 87.5\\%\\)\n</details>'
    expect(stripOpenAttributes(src)).toBe(src)
  })
  it('回归：含 open 子串的非 open 属性整行恒等，独立 open 仅去除', () => {
    expect(stripOpenAttributes('<details data-open>\nX\n</details>')).toBe('<details data-open>\nX\n</details>')
    expect(stripOpenAttributes('<details data-type=open>\nX\n</details>')).toBe('<details data-type=open>\nX\n</details>')
    expect(stripOpenAttributes('<details open>\nX\n</details>')).toBe('<details>\nX\n</details>')
  })
})
