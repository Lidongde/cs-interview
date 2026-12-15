/**
 * sanitize.ts 契约测试（先写测试再实现）。
 *
 * 背景（根因已由 Lute 实证，见 src/markdown/sanitize.ts 头注释）：
 * Lute 把「行首（≤2 空格缩进）的未配对 $$」当成块级公式开头，一路吃到文件尾，
 * 题库文档因此从第 99 题起整段变成转义文本（目录有条目、点进去报「未找到标题」）。
 * 数学引擎已关（N7 语义：公式按原文呈现），所以渲染前把 $$ 中和成 \$\$ 是最省事、
 * 且不损失任何可见内容的做法（CommonMark：\$ 渲染为字面 $）。
 *
 * 契约要点：
 * - 围栏代码块内（``` / ~~~，含缩进围栏）原样保留——代码里的 $$ 是内容不是公式；
 * - 行内代码 span（反引号 run）内原样保留；
 * - 已被反斜杠转义的（紧邻 \）跳过 → 幂等；
 * - 其余内容逐字节不变。
 */
import { describe, expect, it } from 'vitest'
import { escapeMathBlockDelimiters } from '../src/markdown/sanitize'

describe('escapeMathBlockDelimiters', () => {
  it('没有 $$ 时原样返回（逐字节不变）', () => {
    const md = '# 标题\n\n普通段落，带 $ 单个美元符号和 $! 变量。\n\n```bash\necho $HOME\n```\n'
    expect(escapeMathBlockDelimiters(md)).toBe(md)
  })

  it('空串返回空串', () => {
    expect(escapeMathBlockDelimiters('')).toBe('')
  })

  it('普通文本中的 $$ 替换为 \\$\\$（\\ $ \\ $，不含相邻 $$）', () => {
    expect(escapeMathBlockDelimiters('  $$       当前程式的PID')).toBe(
      '  \\$\\$       当前程式的PID',
    )
  })

  it('围栏代码块内的 $$ 原样保留（``` 围栏）', () => {
    const md = ['```bash', 'kill -s SIGSEGV $$', 'echo "$$"', '```', ''].join('\n')
    expect(escapeMathBlockDelimiters(md)).toBe(md)
  })

  it('围栏代码块内的 $$ 原样保留（~~~ 围栏）', () => {
    const md = ['~~~', '$$', '~~~', ''].join('\n')
    expect(escapeMathBlockDelimiters(md)).toBe(md)
  })

  it('缩进围栏内的 $$ 原样保留', () => {
    const md = ['   ```text', '   $$', '   ```', ''].join('\n')
    expect(escapeMathBlockDelimiters(md)).toBe(md)
  })

  it('行内代码 span 内的 $$ 原样保留', () => {
    const md = '变量 `$$` 是当前进程 PID，`$#` 是参数个数。\n'
    expect(escapeMathBlockDelimiters(md)).toBe(md)
  })

  it('跨行的行内代码 span：闭合前各行 $$ 原样保留，闭合后正常替换', () => {
    // CommonMark：代码 span 可跨行（段落内换行），闭栏反引号之后的 $$ 是普通文本
    const md = 'line1 `$$\nline2 $$` line3 $$\n'
    expect(escapeMathBlockDelimiters(md)).toBe('line1 `$$\nline2 $$` line3 \\$\\$\n')
  })

  it('跨行 span 被空行打断：空行后的 $$ 恢复替换', () => {
    // CommonMark：代码 span 不能跨过段落边界（空行），未配对的开栏按字面量处理
    const md = '`$$\n\n$$\n'
    expect(escapeMathBlockDelimiters(md)).toBe('`$$\n\n\\$\\$\n')
  })

  it('已被转义的 \\$ 跳过（不重复加反斜杠）', () => {
    expect(escapeMathBlockDelimiters('\\$$')).toBe('\\$$')
    expect(escapeMathBlockDelimiters('\\$\\$')).toBe('\\$\\$')
  })

  it('幂等：二次处理无变化', () => {
    const md = '$$ 行首公式\n\n$$ 已转义 \\$$\n\n正文 $$ 中间\n'
    const once = escapeMathBlockDelimiters(md)
    expect(escapeMathBlockDelimiters(once)).toBe(once)
  })

  it('多行混合：围栏内保留、围栏外替换，其余行逐字节不变', () => {
    const md = [
      '### 第 1 题',
      '',
      '  $$       当前程式的PID',
      '',
      '```bash',
      'echo $$',
      '```',
      '',
      '行内 `$$` 保留',
      '',
      '### 第 2 题',
      '',
    ].join('\n')
    expect(escapeMathBlockDelimiters(md)).toBe(
      [
        '### 第 1 题',
        '',
        '  \\$\\$       当前程式的PID',
        '',
        '```bash',
        'echo $$',
        '```',
        '',
        '行内 `$$` 保留',
        '',
        '### 第 2 题',
        '',
      ].join('\n'),
    )
  })
})
