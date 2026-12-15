/**
 * 渲染前中和块级公式分隔符 `$$`（题库「截断」问题的根治点）。
 *
 * ── 为什么需要它 ────────────────────────────────────────────────────────────
 * 1. 数学引擎已关：应用侧 math.engine='none'、markdown.inlineMath=false
 *    （editor/preview.ts 的 N7 语义——公式按原文呈现，不注入 KaTeX/MathJax）。
 *    因此 `$$` 在本应用里**没有任何渲染收益**，只有风险。
 * 2. 未配对的 `$$` 会让 Lute 吞掉余下整篇文档：Lute 把「行首（缩进 ≤2 空格）的
 *    `$$`」当成块级公式开头，一路吃到文件尾，之后的标题全部变成公式块里的
 *    转义文本。实证（node 里加载 vditor 自带 lute.min.js，Md2HTML）：
 *      '  $$       当前程式的PID\n\n### AFTER_MARKER'
 *      → '<div class="language-math">当前程式的PID\n\n### AFTER_MARKER</div>'
 *    即 AFTER_MARKER 不再是标题（DOM 里没有 h3）。
 * 3. 真实受损样本：nowcoder_data/output/Linux-01.md 第 3847 行
 *    `  $$       当前程式的PID`（shell 变量表，不是公式）——同一份文档目录里
 *    有 207 条，DOM 只渲染出 101 个标题，第 99 题起点目录报「未找到标题」。
 *    （同源受损：Linux-02.md、操作系统-04.md；其余文件里的 $$ 都在行中间，
 *    Lute 不当作块级公式，不影响渲染。）
 *
 * ── 做法 ────────────────────────────────────────────────────────────────────
 * 把围栏代码块与行内代码 span 之外的所有 `$$` 换成 `\$\$`：CommonMark 里
 * `\$` 渲染为字面 `$`，所以可见内容不变（`$$` 仍然显示为 `$$`），
 * 但 Lute 不再把它当成公式块开头。
 *   - 围栏代码块（``` / ~~~，含缩进围栏）内的 `$$` 是代码内容，原样保留；
 *   - 行内代码 span（反引号 run）内的 `$$` 原样保留；
 *   - 已被反斜杠转义的（紧邻 `\`）跳过 → 幂等（二次处理无变化）。
 * 其余内容逐字节不变。
 *
 * 幂等性自查：`\$\$` 的字符序列是 `\` `$` `\` `$`，不含相邻的 `$$`，
 * 因此本函数处理过的内容再处理一次不会产生任何变化。
 */

/** 围栏开栏：行首 3 个以上 ` 或 ~（允许缩进，与 ui/toc.ts 的围栏口径一致） */
const FENCE_OPEN_RE = /^(`{3,}|~{3,})/

/** 一行扫描的结果：处理后的文本 + 未闭合行内代码 span 的反引号 run 长度 */
interface LineScan {
  text: string
  /** 0 = 没有跨行延续的行内代码 span；>0 = span 的反引号 run 长度 */
  carryTicks: number
}

/** 判断字符串是否全部由同一个字符组成（非空） */
function allSameChar(s: string, ch: string): boolean {
  if (s.length === 0) return false
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== ch) return false
  }
  return true
}

/**
 * 找出与开栏 run 长度相同的闭栏位置（CommonMark：闭栏 run 长度须等于开栏）。
 *
 * @param line 当前行
 * @param from 查找起点（开栏 run 之后）
 * @param len  开栏 run 的长度
 * @returns 闭栏 run 结束后的下标；没有则 null
 */
function findClosingRun(line: string, from: number, len: number): number | null {
  let i = from
  while (i < line.length) {
    if (line[i] !== '`') {
      i += 1
      continue
    }
    let j = i
    while (j < line.length && line[j] === '`') j += 1
    if (j - i === len) return j
    i = j
  }
  return null
}

/**
 * 扫描一行：中和代码 span 之外的 `$$`，其余字节原样保留。
 *
 * @param line       原始行
 * @param carryTicks 上一行延续下来的行内代码 span 反引号 run 长度（0 = 无）
 */
function scanLine(line: string, carryTicks: number): LineScan {
  let out = ''
  let i = 0
  let ticks = carryTicks

  while (i < line.length) {
    const ch = line[i]

    // 反斜杠转义：下一个字符按字面处理（`\$` 已是转义态，不再中和；
    // `\`` 是字面反引号，不开启行内代码 span）
    if (ch === '\\') {
      out += line.slice(i, i + 2)
      i += 2
      continue
    }

    if (ch === '`') {
      let j = i
      while (j < line.length && line[j] === '`') j += 1
      const run = j - i
      if (ticks === 0) {
        // 可能是行内代码 span 的开栏：找同长度闭栏
        const close = findClosingRun(line, j, run)
        if (close !== null) {
          // span 内（含开栏/闭栏）整段原样保留
          out += line.slice(i, close)
          i = close
          continue
        }
        // 本行没有配对 → 反引号按字面量处理，但 span 可能延续到下一行
        // （CommonMark：代码 span 可跨段内换行），记录 run 长度供后续行闭栏
        out += line.slice(i, j)
        i = j
        ticks = run
        continue
      }
      // 已在 span 内：长度相同即闭栏
      out += line.slice(i, j)
      i = j
      if (run === ticks) ticks = 0
      continue
    }

    if (ch === '$') {
      let j = i
      while (j < line.length && line[j] === '$') j += 1
      const n = j - i
      if (ticks !== 0) {
        // 代码 span 内：原样保留
        out += line.slice(i, j)
        i = j
        continue
      }
      if (n >= 2) {
        // 成对中和：`$$` → `\$\$`；奇数个时最后一个 `$` 单独留下
        // （单个 `$` 不是块级公式分隔符，行内公式也已关闭）
        out += '\\$\\$'.repeat(Math.floor(n / 2))
        if (n % 2 === 1) out += '$'
        i = j
        continue
      }
      out += '$'
      i += 1
      continue
    }

    out += ch
    i += 1
  }

  return { text: out, carryTicks: ticks }
}

/**
 * 把 markdown 里所有「会被 Lute 当成块级公式开头」的 `$$` 中和成 `\$\$`。
 *
 * 保留（不改一字节）：
 * - 围栏代码块内的内容（``` / ~~~，含缩进围栏）；
 * - 行内代码 span 内的内容（反引号 run）；
 * - 已被反斜杠转义的 `\$`（保证幂等）。
 *
 * 其余位置：`$$` → `\$\$`（CommonMark 渲染为字面 `$$`，可见内容不变）。
 *
 * @param markdown 原始 markdown
 * @returns 处理后的 markdown；无 `$$` 时与入参逐字节相同
 */
export function escapeMathBlockDelimiters(markdown: string): string {
  if (!markdown) return markdown

  const lines = markdown.split('\n')
  const out: string[] = []
  /** 当前围栏状态（null = 不在围栏内） */
  let fence: { char: string; len: number } | null = null
  /** 跨行延续的行内代码 span 反引号 run 长度（0 = 无） */
  let carryTicks = 0

  for (const line of lines) {
    if (fence !== null) {
      // 围栏内：原样保留整行（含围栏行本身）
      out.push(line)
      const trimmed = line.trim()
      if (trimmed.length >= fence.len && allSameChar(trimmed, fence.char)) {
        fence = null
      }
      continue
    }

    const open = line.trim().match(FENCE_OPEN_RE)
    if (open) {
      fence = { char: open[1][0], len: open[1].length }
      out.push(line)
      continue
    }

    // 空行结束段落：跨行的代码 span 不可能跨过空行（CommonMark），
    // 未配对的开栏按字面量处理，从下一行起不再视为 span 内部
    if (carryTicks !== 0 && line.trim() === '') carryTicks = 0

    const scanned = scanLine(line, carryTicks)
    out.push(scanned.text)
    carryTicks = scanned.carryTicks
  }

  return out.join('\n')
}
