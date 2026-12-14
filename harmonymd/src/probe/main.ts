/**
 * Task 6 Phase 1 —— 探针页入口（人工探针用，Phase 2 结论落地不在本文件范围）。
 *
 * 对应 task-6-brief Phase 1 六项：
 * 1. File API 本地读取用户选择的 md（无上传、无路径依赖）
 * 2. 左右两容器分别 mount Milkdown / Vditor 适配器；mount 用 Promise.race 加
 *    15s 超时兜底（评审 C5：Vditor Lute 异步加载失败会永不 settle），超时/失败
 *    显示明确错误文案，页面不悬挂
 * 3. 每侧「导出并 diff」：getMarkdown() 与「输入先 normalizeEol（util/eol）再
 *    stripOpenAttributes（markdown/details）」逐码元比较；相等 → "零漂移 ✅"；
 *    不等 → 首个差异点前后各 50 字符 + 行号/偏移
 * 4. 每侧独立 read/edit 切换（setMode），供探针 ①② 用
 * 5. read 态 insertAtCursor 测试按钮（评审 M-1）：插入测试串 → 导出对比是否被改写
 * 6. 判定规则清单见 probe.html（brief 原文逐字）
 *
 * 比较口径说明：normalizeEol 是"一切内容比较前必须过"的边界（util/eol.ts 头注释），
 * 故两侧都先归一 EOL；stripOpenAttributes 由适配器 getMarkdown() 内部已做（两侧
 * 实现一致），期望基线侧在此处显式再做一次以对齐 brief 的口径描述。
 * "逐字节"在浏览器侧为 UTF-16 码元级比较（File.text() 已把 UTF-8 解码为字符串，
 * 码元级严格于字节级对换行/空白差异的敏感度）。
 */

import { createMilkdownAdapter, createVditorAdapter } from '../editor/adapter'
import { stripOpenAttributes } from '../markdown/details'
import { normalizeEol } from '../util/eol'
import type { EditorAdapter, EditorMode } from '../editor/adapter'

/** 评审 C5 兜底时长。 */
const MOUNT_TIMEOUT_MS = 15_000
/** 差异点上下文显示宽度（brief：前后各 50 字符）。 */
const DIFF_CONTEXT_CHARS = 50
/** 评审 M-1 插入测试串的定位 token（唯一、无 markdown 语法歧义）。 */
const INSERT_TEST_TOKEN = 'HMD-PROBE-INSERT-001'
const INSERT_TEST_SNIPPET = `${INSERT_TEST_TOKEN} **加粗探针** *斜体探针* \`行内代码探针\``
/** vditor insertValue(ir) 后内部有去抖渲染；留一小拍再导出，覆盖两侧实现时序。 */
const INSERT_SETTLE_MS = 300
/** inline 公式扫描（dotAll 允许公式跨行；非贪婪止于首个 \(\)。 */
const FORMULA_RE = /\\\((.+?)\\\)/gs

interface LoadedFile {
  name: string
  /** 期望基线 = normalizeEol + stripOpenAttributes（brief 规定的比较口径）。 */
  expected: string
  rawChars: number
  crlfPairs: number
}

interface Side {
  key: 'milkdown' | 'vditor'
  title: string
  adapter: EditorAdapter | null
  mode: EditorMode
  /** 编辑器挂载点；每次挂载换新节点，隔离超时后僵尸实例迟到的 DOM 注入。 */
  host: HTMLElement
  statusEl: HTMLElement
  diffEl: HTMLElement
  formulaEl: HTMLElement
  insertEl: HTMLElement
  changeEl: HTMLElement
  diffBtn: HTMLButtonElement
  modeBtn: HTMLButtonElement
  insertBtn: HTMLButtonElement
  changeCount: number
}

interface DiffResult {
  equal: boolean
  /** 首个差异码元偏移（equal 时无意义）。 */
  index: number
  expectedContext: string
  actualContext: string
  expectedLine: number
  actualLine: number
}

interface FormulaReport {
  total: number
  missingCount: number
  /** 缺失/被改写样例（至多 5 条）。 */
  samples: string[]
}

let loaded: LoadedFile | null = null
let loading = false
const sides: Side[] = []

function el(tag: string, className?: string, text?: string): HTMLElement {
  const node = document.createElement(tag)
  if (className !== undefined) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/** 不可见字符可见化（\r \n \t \uFEFF 等在 JSON 转义里现形）。 */
function repr(s: string): string {
  return JSON.stringify(s)
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function diffStrings(expected: string, actual: string): DiffResult {
  const minLen = Math.min(expected.length, actual.length)
  let i = 0
  while (i < minLen && expected[i] === actual[i]) i++
  const equal = expected.length === actual.length && i === expected.length
  const contextAt = (s: string): string =>
    s.slice(Math.max(0, i - DIFF_CONTEXT_CHARS), Math.min(s.length, i + DIFF_CONTEXT_CHARS))
  const lineAt = (s: string): number => s.slice(0, i).split('\n').length
  return {
    equal,
    index: i,
    expectedContext: contextAt(expected),
    actualContext: contextAt(actual),
    expectedLine: lineAt(expected),
    actualLine: lineAt(actual),
  }
}

function checkFormulas(expected: string, actual: string): FormulaReport {
  const matches = [...expected.matchAll(FORMULA_RE)]
  let missingCount = 0
  const samples: string[] = []
  for (const m of matches) {
    // 逐字保留 = 含定界符的整段 \(...\) 原文出现在导出中
    if (!actual.includes(m[0])) {
      missingCount++
      if (samples.length < 5) samples.push(m[0])
    }
  }
  return { total: matches.length, missingCount, samples }
}

function updateModeBtn(side: Side): void {
  side.modeBtn.textContent = side.mode === 'read' ? '当前 read → 切到 edit' : '当前 edit → 切到 read'
}

function buildSide(key: Side['key'], title: string): Side {
  const wrap = el('section', 'side')
  const head = el('div', 'side-head')
  head.append(el('h2', undefined, title))
  const statusEl = el('span', 'status', '未挂载（请先在上方选择 md 文件）')
  head.append(statusEl)
  wrap.append(head)

  const frame = el('div', 'editor-frame')
  const host = el('div', 'editor-host')
  frame.append(host)
  wrap.append(frame)

  const controls = el('div', 'controls')
  const diffBtn = el('button', undefined, '导出并 diff') as HTMLButtonElement
  const modeBtn = el('button', undefined, '当前 read → 切到 edit') as HTMLButtonElement
  const insertBtn = el('button', undefined, 'read 态插入测试串') as HTMLButtonElement
  for (const b of [diffBtn, modeBtn, insertBtn]) b.type = 'button'
  diffBtn.disabled = true
  modeBtn.disabled = true
  insertBtn.disabled = true
  controls.append(diffBtn, modeBtn, insertBtn)
  wrap.append(controls)

  const results = el('div', 'results')
  const diffEl = el('pre', 'result', '（尚未导出对比）')
  const formulaEl = el('pre', 'result', '（随「导出并 diff」一并输出）')
  const insertEl = el('pre', 'result', '（尚未执行插入测试；测 M-1 时先切 read 再点按钮）')
  const changeEl = el('div', 'result-change', 'onChange 触发 0 次')
  results.append(
    el('h3', undefined, '导出对比'),
    diffEl,
    el('h3', undefined, '\\(...\\) 公式逐字检查'),
    formulaEl,
    el('h3', undefined, 'read 态插入测试（评审 M-1）'),
    insertEl,
    changeEl,
  )
  wrap.append(results)

  document.getElementById('sides')!.append(wrap)

  const side: Side = {
    key,
    title,
    adapter: null,
    mode: 'read',
    host,
    statusEl,
    diffEl,
    formulaEl,
    insertEl,
    changeEl,
    diffBtn,
    modeBtn,
    insertBtn,
    changeCount: 0,
  }
  diffBtn.addEventListener('click', () => runDiff(side))
  modeBtn.addEventListener('click', () => toggleMode(side))
  insertBtn.addEventListener('click', () => runInsertTest(side))
  return side
}

/** 单侧挂载：Promise.race 15s 超时兜底（评审 C5），成功/失败都收敛为明确状态文案。 */
async function mountSide(side: Side, markdown: string): Promise<void> {
  // 每次挂载换全新 host：超时被兜底后，僵尸编辑器实例若迟到注入 DOM，
  // 只会落在已脱离文档树的旧节点上，不污染新挂载。
  const freshHost = el('div', 'editor-host')
  side.host.replaceWith(freshHost)
  side.host = freshHost
  side.adapter = null
  side.statusEl.textContent = '挂载中…（15s 超时兜底）'

  const factory = side.key === 'milkdown' ? createMilkdownAdapter : createVditorAdapter
  const adapter = factory()
  const t0 = performance.now()

  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new Error(
          `挂载超时（${MOUNT_TIMEOUT_MS / 1000}s）：编辑器异步初始化未在时限内 settle（评审 C5 场景，如 Vditor Lute 加载失败会永不 settle）。页面不悬挂，可重新选择文件重试。`,
        ),
      )
    }, MOUNT_TIMEOUT_MS)
  })

  try {
    await Promise.race([adapter.mount(freshHost, markdown), timeout]).finally(() => {
      if (timer !== undefined) clearTimeout(timer)
    })
    side.adapter = adapter
    // 挂载后默认进 read 态：探针 ①（阅读态点 summary）可直接开始
    adapter.setMode('read')
    side.mode = 'read'
    updateModeBtn(side)
    adapter.onChange(() => {
      side.changeCount++
      side.changeEl.textContent = `onChange 触发 ${side.changeCount} 次（最后: ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}.${new Date().getMilliseconds()}）`
    })
    side.diffBtn.disabled = false
    side.modeBtn.disabled = false
    side.insertBtn.disabled = false
    side.statusEl.textContent = `挂载成功（${Math.round(performance.now() - t0)}ms）· 当前 read 态`
    side.diffEl.textContent = '（尚未导出对比）'
    side.formulaEl.textContent = '（随「导出并 diff」一并输出）'
    side.insertEl.textContent = '（尚未执行插入测试；测 M-1 时先切 read 再点按钮）'
    side.changeCount = 0
    side.changeEl.textContent = 'onChange 触发 0 次'
  } catch (err) {
    adapter.destroy()
    side.adapter = null
    side.statusEl.textContent = `挂载失败：${errMessage(err)}`
  }
}

function toggleMode(side: Side): void {
  const { adapter } = side
  if (!adapter) return
  const next: EditorMode = side.mode === 'read' ? 'edit' : 'read'
  adapter.setMode(next)
  side.mode = next
  updateModeBtn(side)
  side.statusEl.textContent = `模式已切换为 ${next}`
}

/** 每侧「导出并 diff」+ \(...\) 公式逐字检查（同一次导出，两个面板）。 */
function runDiff(side: Side): void {
  const { adapter } = side
  if (!adapter || !loaded) return
  const actual = normalizeEol(adapter.getMarkdown())
  const d = diffStrings(loaded.expected, actual)
  if (d.equal) {
    side.diffEl.textContent = `零漂移 ✅（${loaded.expected.length} 码元逐位一致；期望基线 = normalizeEol + stripOpenAttributes，实际 = getMarkdown() 后归一 EOL 比较）`
  } else {
    side.diffEl.textContent = [
      `存在漂移 ❌（期望 ${loaded.expected.length} / 实际 ${actual.length} 码元）`,
      `首个差异 @码元偏移 ${d.index}（期望第 ${d.expectedLine} 行 / 实际第 ${d.actualLine} 行；下为前后各 ${DIFF_CONTEXT_CHARS} 字符）`,
      `期望侧上下文: ${d.expectedContext}`,
      `  ↳ 不可见字符可见化: ${repr(d.expectedContext)}`,
      `实际侧上下文: ${d.actualContext}`,
      `  ↳ 不可见字符可见化: ${repr(d.actualContext)}`,
    ].join('\n')
  }

  const f = checkFormulas(loaded.expected, actual)
  if (f.total === 0) {
    side.formulaEl.textContent = '输入基线中未发现 \\(...\\) 公式（本文件不适用公式逐字检查）'
  } else if (f.missingCount === 0) {
    side.formulaEl.textContent = `公式逐字保留 ✅（共 ${f.total} 处，含定界符整段逐字命中）`
  } else {
    side.formulaEl.textContent = [
      `公式逐字保留 ❌（共 ${f.total} 处，缺失/被改写 ${f.missingCount} 处；样例至多 5 条，JSON 转义显示）`,
      ...f.samples.map((s) => `  ↳ ${repr(s)}`),
    ].join('\n')
  }
}

/** 评审 M-1：当前模式下插入测试串 → 稍候导出，检查测试串是否逐字保留。 */
function runInsertTest(side: Side): void {
  const { adapter } = side
  if (!adapter) return
  const modeAtInsert = side.mode
  try {
    adapter.insertAtCursor(INSERT_TEST_SNIPPET)
  } catch (err) {
    side.insertEl.textContent = `insertAtCursor 抛错（mode=${modeAtInsert}）：${errMessage(err)}`
    return
  }
  side.insertEl.textContent = `已调用 insertAtCursor（mode=${modeAtInsert}），${INSERT_SETTLE_MS}ms 后导出验证…`
  window.setTimeout(() => {
    if (!side.adapter) return
    const actual = normalizeEol(side.adapter.getMarkdown())
    const idx = actual.indexOf(INSERT_TEST_TOKEN)
    if (idx < 0) {
      side.insertEl.textContent = `测试串完全未出现在导出中 ❌（mode=${modeAtInsert}）：read 态插入可能被编辑器丢弃，也可能被改写到无法定位。请切到 edit 复测对照。`
    } else if (actual.includes(INSERT_TEST_SNIPPET)) {
      side.insertEl.textContent = `测试串逐字保留 ✅（mode=${modeAtInsert}；偏移 ${idx}）`
    } else {
      const ctx = actual.slice(Math.max(0, idx - 20), Math.min(actual.length, idx + INSERT_TEST_SNIPPET.length + 20))
      side.insertEl.textContent = [
        `测试串出现但被改写 ❌（mode=${modeAtInsert}；token 偏移 ${idx}）`,
        `导出中的形态: ${repr(ctx)}`,
        `插入原文:      ${repr(INSERT_TEST_SNIPPET)}`,
      ].join('\n')
    }
    // 插入后内容已变，刷新整篇 diff 面板（插入了内容则 diff 面板应显示漂移）
    runDiff(side)
  }, INSERT_SETTLE_MS)
}

async function loadFile(file: File): Promise<void> {
  if (loading) return
  loading = true
  const fileInput = document.getElementById('file-input') as HTMLInputElement
  const fileMeta = document.getElementById('file-meta')!
  fileInput.disabled = true
  try {
    const text = await file.text()
    // 挂载输入 = 仅归一 EOL（保留作者写的 <details open>，镜像真实输入）；
    // 比较基线 = 再过 stripOpenAttributes（brief 规定口径；适配器导出侧同样已 strip）。
    const mountMarkdown = normalizeEol(text)
    const expected = stripOpenAttributes(mountMarkdown)
    loaded = {
      name: file.name,
      expected,
      rawChars: text.length,
      crlfPairs: (text.match(/\r\n/g) ?? []).length,
    }
    fileMeta.textContent =
      `已加载 ${file.name}（${(file.size / 1024).toFixed(1)} KiB；原文 ${text.length} 码元、CRLF ${loaded.crlfPairs} 处` +
      `${loaded.crlfPairs > 0 ? '（比较前已归一为 LF）' : ''}；基线 ${expected.length} 码元）`
    await Promise.allSettled(sides.map((s) => mountSide(s, mountMarkdown)))
  } catch (err) {
    fileMeta.textContent = `文件读取失败：${errMessage(err)}`
  } finally {
    loading = false
    fileInput.disabled = false
  }
}

function main(): void {
  sides.push(buildSide('milkdown', '左侧：Milkdown（@milkdown/crepe 7.25.0）'))
  sides.push(buildSide('vditor', '右侧：Vditor（vditor 4.0.1 · ir 模式）'))

  const fileInput = document.getElementById('file-input') as HTMLInputElement
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0]
    if (!file) return
    void loadFile(file)
  })
}

main()
