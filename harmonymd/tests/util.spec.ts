import { describe, it, expect, vi, afterEach } from 'vitest'
import { normalizeEol } from '../src/util/eol'
import { countLineChanges } from '../src/util/lineDelta'
import { debounce } from '../src/util/debounce'

describe('normalizeEol', () => {
  it('CRLF 归一为 LF', () => {
    expect(normalizeEol('a\r\nb\n')).toBe('a\nb\n')
  })
  it('已是 LF 的输入恒等', () => {
    expect(normalizeEol('a\nb\n')).toBe('a\nb\n')
  })
})

describe('countLineChanges', () => {
  it('一行替换 = +1/-1', () => {
    expect(countLineChanges('a\nb\n', 'a\nc\n')).toEqual({ added: 1, removed: 1 })
  })
  it('相同输入 = 0/0', () => {
    expect(countLineChanges('a\nb\n', 'a\nb\n')).toEqual({ added: 0, removed: 0 })
  })
  it('纯重排 = 0/0（多重集合差，顺序无关）', () => {
    expect(countLineChanges('a\nb\nc\n', 'c\na\nb\n')).toEqual({ added: 0, removed: 0 })
  })
  it('空串对空串 = 0/0', () => {
    expect(countLineChanges('', '')).toEqual({ added: 0, removed: 0 })
  })
  it('末尾换行是终止符不是行：仅差一个末尾换行 = 0/0', () => {
    expect(countLineChanges('a', 'a\n')).toEqual({ added: 0, removed: 0 })
  })
  it('真空行被加 = +1', () => {
    expect(countLineChanges('a\n', 'a\n\n')).toEqual({ added: 1, removed: 0 })
  })
  it('真空行被删 = -1', () => {
    expect(countLineChanges('a\n\n', 'a\n')).toEqual({ added: 0, removed: 1 })
  })
  it('空文件对单行文件 = +1/-0', () => {
    expect(countLineChanges('', 'a\n')).toEqual({ added: 1, removed: 0 })
  })
  it('单空行文件 = 1 行（空行是行，终止符不是行）', () => {
    expect(countLineChanges('', '\n')).toEqual({ added: 1, removed: 0 })
  })
  it('多重集合语义：重复行按计数算（退化为集合差会被此例打破）', () => {
    expect(countLineChanges('x\nx\ny\n', 'x\ny\ny\n')).toEqual({ added: 1, removed: 1 })
  })
  it('内部 EOL 归一：CRLF 与 LF 内容等价 = 0/0', () => {
    expect(countLineChanges('a\r\nb\r\n', 'a\nb\n')).toEqual({ added: 0, removed: 0 })
  })
})

describe('debounce', () => {
  afterEach(() => {
    vi.useRealTimers()
  })
  it('静默期满才执行最后一次调用（800ms 草稿保存场景）', () => {
    vi.useFakeTimers()
    const fn = vi.fn()
    const debounced = debounce(fn, 800)
    debounced()
    vi.advanceTimersByTime(700)
    debounced()
    vi.advanceTimersByTime(799)
    expect(fn).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(fn).toHaveBeenCalledTimes(1)
  })
})
