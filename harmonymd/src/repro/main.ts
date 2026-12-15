/**
 * HarmonyMD 性能诊断复现页（perf-diag）
 * ============================================================
 * 诊断专用入口，不进生产代码路径（对应 repro.html）。
 * 被测内容：D:\Workspace\Project\cs-interview\nowcoder_data\output\Linux-01.md
 * 构建期 vite ?raw 内联，无运行时 fetch、无 token。
 *
 * 对照组：
 *   ir      = 生产同路径 createVditorAdapter() mount + setMode('read')（三层锁）
 *   preview = Vditor.preview(el, content) 静态渲染（潜在读态替代方案）
 *   blank   = 空白对照（仅计框架开销）
 *
 * 观测：
 *   performance.now() 相位计时 + PerformanceObserver('longtask') 全程记录，
 *   longtask 按相位时间窗归属（挂载窗 / 滚动窗 / 渲染窗）。
 */

import contentRaw from '../../../nowcoder_data/output/Linux-01.md?raw'
import { createVditorAdapter, type EditorAdapter } from '../editor/adapter'

const CONTENT = contentRaw

// ---------- DOM 句柄 ----------
const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const sel = id.startsWith('#') ? id : `#${id}`
  const el = document.querySelector(sel)
  if (!el) throw new Error(`missing ${sel}`)
  return el as T
}
const metaEl = $('#meta')
const hostIr = $('#host-ir')
const frameIr = $('#frame-ir')
const hostPreview = $('#host-preview')
const framePreview = $('#frame-preview')
const hostCheck = $('#host-check')
const reportBody = $('#report-body')
const btnIr = $<HTMLButtonElement>('btn-ir')
const btnPreview = $<HTMLButtonElement>('btn-preview')
const btnBlank = $<HTMLButtonElement>('btn-blank')
const btnScroll = $<HTMLButtonElement>('btn-scroll')
const btnScrollCont = $<HTMLButtonElement>('btn-scroll-continuous')
const btnCheckSample = $<HTMLButtonElement>('btn-check-sample')
const btnCheckFile = $<HTMLButtonElement>('btn-check-file')
const btnClear = $<HTMLButtonElement>('btn-clear')
const cdnSelect = $<HTMLSelectElement>('cdn-select')

// ---------- 状态 ----------
let irAdapter: EditorAdapter | null = null
let irMounted = false
let previewRendered = false
let activeSide: 'ir' | 'preview' | null = null
let blankDone = false

// ---------- longtask 观测 ----------
interface LongTaskEntry {
  start: number
  duration: number
}
const longTasks: LongTaskEntry[] = []
try {
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      longTasks.push({ start: entry.startTime, duration: entry.duration })
    }
  }).observe({ entryTypes: ['longtask'] })
  console.log('[repro] PerformanceObserver(longtask) 已挂载')
} catch (err) {
  console.warn('[repro] PerformanceObserver longtask 不可用', err)
}

interface Phase {
  name: string
  t0: number
  t1: number
  longtaskCount: number
  longtaskTotalMs: number
  longtaskMaxMs: number
}
const phases: Phase[] = []
let currentPhase: Phase | null = null

function beginPhase(name: string): Phase {
  endCurrentPhase()
  const p: Phase = { name, t0: performance.now(), t1: 0, longtaskCount: 0, longtaskTotalMs: 0, longtaskMaxMs: 0 }
  currentPhase = p
  console.log(`[repro] ▶ beginPhase ${name} @ ${fmt(p.t0)}`)
  return p
}
function endCurrentPhase(): Phase | null {
  if (!currentPhase) return null
  const p = currentPhase
  p.t1 = performance.now()
  let count = 0
  let total = 0
  let max = 0
  for (const lt of longTasks) {
    // 归属规则：longtask 的 start 落在相位窗内（忽略相位开始瞬间已在跑的尾巴）
    if (lt.start >= p.t0 && lt.start < p.t1) {
      count += 1
      total += lt.duration
      if (lt.duration > max) max = lt.duration
    }
  }
  p.longtaskCount = count
  p.longtaskTotalMs = round(total)
  p.longtaskMaxMs = round(max)
  phases.push(p)
  currentPhase = null
  console.log(
    `[repro] ■ endPhase ${p.name}: wall=${round(p.t1 - p.t0)}ms longtask=${count} 个/共 ${p.longtaskTotalMs}ms/max ${p.longtaskMaxMs}ms`
  )
  return p
}
function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// ---------- 工具 ----------
function round(n: number): number {
  return Math.round(n * 10) / 10
}
function fmt(n: number): string {
  return `${round(n)}ms`
}
function addReportSection(title: string, text: string): void {
  const h = document.createElement('h3')
  h.textContent = title
  const pre = document.createElement('pre')
  pre.className = 'sect'
  pre.textContent = text
  reportBody.appendChild(h)
  reportBody.appendChild(pre)
  ;(window as any).__REPRO__ = (window as any).__REPRO__ ?? { phases, longTasks, results: {} }
  ;(window as any).__REPRO__.results[title] = text
  console.log(`[repro][${title}]\n${text}`)
}
function countContentStats(text: string): string {
  const lines = text.split('\n').length
  const bytes = new TextEncoder().encode(text).length
  const chars = text.length
  const h1 = (text.match(/^# /gm) ?? []).length
  const h2 = (text.match(/^## /gm) ?? []).length
  const h3 = (text.match(/^### /gm) ?? []).length
  const details = (text.match(/<details>/gi) ?? []).length
  const tasks = (text.match(/^[-*] \[[ xX]\] /gm) ?? []).length
  const inlineMath = (text.match(/\\\(/g) ?? []).length
  const fences = (text.match(/^```/gm) ?? []).length
  return [
    `文件：Linux-01.md（构建期 ?raw 内联）`,
    `字节 ${bytes} B | 字符 ${chars} | 行 ${lines}`,
    `标题 H1×${h1} H2×${h2} H3×${h3}（合计 ${h1 + h2 + h3}）`,
    `<details>×${details} | 任务列表项×${tasks} | 行内公式 \\( ×${inlineMath} | 围栏行 \\\`\`\` ×${fences}`,
  ].join('\n')
}

// ---------- ir 挂载（生产同路径） ----------
async function destroyIr(): Promise<void> {
  if (irAdapter) {
    try {
      irAdapter.destroy()
    } catch (err) {
      console.warn('[repro] ir destroy 异常', err)
    }
    irAdapter = null
    irMounted = false
  }
}

async function mountIr(): Promise<void> {
  await destroyIr()
  hostIr.replaceChildren()
  frameIr.scrollTop = 0

  const p = beginPhase('ir-mount（含 setMode read 三层锁）')
  const t0 = performance.now()
  irAdapter = createVditorAdapter()
  let mounted = false
  const mountPromise = irAdapter.mount(hostIr as HTMLDivElement, CONTENT).then(async () => {
    mounted = true
    irMounted = true
    activeSide = 'ir'
    // 生产路径：mount 后立即 applyMode('read')（三层锁）
    await irAdapter!.setMode('read')
  })
  const TIMEOUT_MS = 45000
  await Promise.race([
    mountPromise,
    sleep(TIMEOUT_MS).then(() => {
      if (!mounted) throw new Error(`ir mount 超时（>${TIMEOUT_MS}ms）仍未 settle`)
    }),
  ])
  const tAfter = performance.now()
  await nextFrame() // 等首帧 paint（「可交互」近似）
  p.t1 = performance.now()
  endCurrentPhase()

  const domStats = countDom(hostIr)
  const lines = [
    `t0 → adapter.mount settle（after 回调 + read 三层锁）: ${fmt(tAfter - t0)}`,
    `t0 → 可交互（再等 2×rAF 首帧）: ${fmt(p.t1 - t0)}`,
    `mount 相位 longtask: ${p.longtaskCount} 个 / 共 ${p.longtaskTotalMs}ms / 最长 ${p.longtaskMaxMs}ms`,
    `DOM 节点数 ${domStats.nodes} | 滚动容器 scrollHeight ${frameIr.scrollHeight}px`,
  ]
  addReportSection('① ir 挂载计时（生产 adapter 同路径）', lines.join('\n'))
  btnScroll.disabled = false
  btnScrollCont.disabled = false
}

function countDom(el: HTMLElement): { nodes: number; checkboxes: number; checkboxesDisabled: number } {
  const nodes = el.querySelectorAll('*').length
  const boxes = el.querySelectorAll<HTMLInputElement>('input[type=checkbox]')
  let disabled = 0
  boxes.forEach((b) => {
    if (b.disabled) disabled += 1
  })
  return { nodes, checkboxes: boxes.length, checkboxesDisabled: disabled }
}

// ---------- preview 静态渲染 ----------
async function renderPreview(): Promise<void> {
  hostPreview.replaceChildren()
  framePreview.scrollTop = 0
  const cdn = cdnSelect.value === 'local' ? '/vditor' : undefined
  const VditorCtor = (await import('vditor')).default

  const p = beginPhase(`preview-render（Vditor.preview 静态渲染，cdn=${cdn ?? 'unpkg 默认'}）`)
  const t0 = performance.now()
  const el = hostPreview as HTMLDivElement
  // 注意：vditor 4.0.1 preview/md2html 不容忍 options===undefined（内部直接读 options.cdn）
  await VditorCtor.preview(el, CONTENT, cdn ? { cdn, mode: 'light' } : { mode: 'light' })
  const tRender = performance.now()
  previewRendered = true
  activeSide = 'preview'
  await nextFrame()
  p.t1 = performance.now()
  endCurrentPhase()

  const domStats = countDom(hostPreview)
  const boxes = hostPreview.querySelectorAll<HTMLInputElement>('input[type=checkbox]')
  let boxesDisabled = 0
  boxes.forEach((b) => {
    if (b.disabled) boxesDisabled += 1
  })
  const lines = [
    `t0 → Vditor.preview resolve: ${fmt(tRender - t0)}`,
    `t0 → 可交互（再等 2×rAF 首帧）: ${fmt(p.t1 - t0)}`,
    `preview 相位 longtask: ${p.longtaskCount} 个 / 共 ${p.longtaskTotalMs}ms / 最长 ${p.longtaskMaxMs}ms`,
    `DOM 节点数 ${domStats.nodes} | checkbox ${boxes.length}（disabled ${boxesDisabled}）| 滚动容器 scrollHeight ${framePreview.scrollHeight}px`,
    `HTML 体积 innerHTML.length = ${el.innerHTML.length}`,
  ]
  addReportSection(`② preview 静态渲染计时（cdn=${cdn ?? 'unpkg 默认'}）`, lines.join('\n'))
  btnScroll.disabled = false
  btnScrollCont.disabled = false
  btnCheckFile.disabled = false
  await runFileChecks()
}

// ---------- 空白对照 ----------
async function runBlank(): Promise<void> {
  const p = beginPhase('blank 空白对照')
  const t0 = performance.now()
  await sleep(0)
  await nextFrame()
  p.t1 = performance.now()
  endCurrentPhase()
  blankDone = true
  addReportSection(
    '③ 空白对照（仅框架开销）',
    `总耗时 ${fmt(p.t1 - t0)} | longtask ${p.longtaskCount} 个 / 共 ${p.longtaskTotalMs}ms`
  )
}

// ---------- 滚动压测 ----------
interface ScrollStats {
  longtaskCount: number
  longtaskTotalMs: number
  longtaskMaxMs: number
  maxStepJitterMs: number
  scrollTopMax: number
  scrollHeight: number
}
async function scrollTest(frame: HTMLElement, label: string): Promise<ScrollStats> {
  frame.scrollTop = 0
  const target = frame.firstElementChild ?? frame
  const p = beginPhase(`scroll-20×50ms（${label}）`)
  const stepStart = performance.now()
  let maxJitter = 0
  for (let i = 0; i < 20; i++) {
    frame.scrollTop += Math.max(200, frame.clientHeight * 0.9)
    target.dispatchEvent(
      new WheelEvent('wheel', { deltaY: 1000, bubbles: true, cancelable: true })
    )
    await sleep(50)
    const expected = stepStart + (i + 1) * 50
    const jitter = performance.now() - expected
    if (jitter > maxJitter) maxJitter = jitter
  }
  p.t1 = performance.now()
  endCurrentPhase()
  return {
    longtaskCount: p.longtaskCount,
    longtaskTotalMs: p.longtaskTotalMs,
    longtaskMaxMs: p.longtaskMaxMs,
    maxStepJitterMs: round(maxJitter),
    scrollTopMax: Math.round(frame.scrollTop),
    scrollHeight: frame.scrollHeight,
  }
}
async function runScrollBoth(): Promise<void> {
  if (!irMounted && !previewRendered) {
    addReportSection('④ 滚动压测', '两侧均未挂载，先执行 ① 或 ②。')
    return
  }
  const parts: string[] = []
  if (irMounted) {
    const s = await scrollTest(frameIr, 'ir 读态')
    parts.push(
      [
        `【ir 读态】`,
        `longtask ${s.longtaskCount} 个 / 总 ${s.longtaskTotalMs}ms / 最长 ${s.longtaskMaxMs}ms`,
        `步进间隔最大抖动 ${s.maxStepJitterMs}ms（计划 50ms/步）`,
        `scrollTopMax ${s.scrollTopMax}px / scrollHeight ${s.scrollHeight}px`,
      ].join('\n')
    )
  }
  if (previewRendered) {
    const s = await scrollTest(framePreview, 'preview 静态')
    parts.push(
      [
        `【preview 静态】`,
        `longtask ${s.longtaskCount} 个 / 总 ${s.longtaskTotalMs}ms / 最长 ${s.longtaskMaxMs}ms`,
        `步进间隔最大抖动 ${s.maxStepJitterMs}ms（计划 50ms/步）`,
        `scrollTopMax ${s.scrollTopMax}px / scrollHeight ${s.scrollHeight}px`,
      ].join('\n')
    )
  }
  addReportSection('④ 滚动压测对比（ir vs preview）', parts.join('\n\n'))
}
async function runScrollContinuous(): Promise<void> {
  const run = async (frame: HTMLElement, label: string): Promise<string> => {
    frame.scrollTop = 0
    const p = beginPhase(`scroll-continuous-3s（${label}）`)
    const t0 = performance.now()
    const raf = (): Promise<void> =>
      new Promise((resolve) => {
        const step = (): void => {
          frame.scrollTop += 40
          if (performance.now() - t0 < 3000) requestAnimationFrame(step)
          else resolve()
        }
        requestAnimationFrame(step)
      })
    await raf()
    p.t1 = performance.now()
    endCurrentPhase()
    return `【${label}】wall ${fmt(p.t1 - t0)} | longtask ${p.longtaskCount} 个 / 总 ${p.longtaskTotalMs}ms / 最长 ${p.longtaskMaxMs}ms`
  }
  const parts: string[] = []
  if (activeSide === 'ir' && irMounted) parts.push(await run(frameIr, 'ir 读态'))
  if (activeSide === 'preview' && previewRendered) parts.push(await run(framePreview, 'preview 静态'))
  addReportSection('⑤ 连续滚动 3s（rAF 驱动，模拟滚动条拖动）', parts.join('\n') || '无活动侧')
}

// ---------- 行为核对 ----------
const SAMPLE_MD = [
  '# 标题一 Alpha',
  '',
  '## 标题二 Beta',
  '',
  '正文含行内公式 \\(x^2 + y^2 = z^2\\) 与 $a+b$，以及 `inline_code()`。',
  '',
  '- [ ] 未完成任务',
  '- [x] 已完成任务',
  '',
  '<details>',
  '<summary>点我展开</summary>',
  '折叠内容 **加粗**',
  '</details>',
  '',
  '```python',
  'def hello():',
  '    return "world"  # comment',
  '```',
  '',
  '### 标题三 Gamma',
].join('\n')

function checkPreviewDom(host: HTMLElement, label: string): string[] {
  const lines: string[] = []
  // ① 标题锚点
  const headings = host.querySelectorAll('h1,h2,h3,h4,h5,h6')
  let withId = 0
  const sampleIds: string[] = []
  headings.forEach((h) => {
    const id = (h as HTMLElement).id
    if (id) {
      withId += 1
      if (sampleIds.length < 3) sampleIds.push(`<${h.tagName.toLowerCase()} id="${id}">`)
    }
  })
  lines.push(
    `【${label}·标题】h1-h6 共 ${headings.length} 个；带 id ${withId} 个；样例 ${sampleIds.join(' ') || '无'}`
  )
  // ② details
  const detailsList = host.querySelectorAll('details')
  let toggleOk = 0
  let toggleFail = 0
  detailsList.forEach((d) => {
    const before = (d as HTMLDetailsElement).open
    const summary = d.querySelector('summary')
    if (summary) summary.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    const after = (d as HTMLDetailsElement).open
    if (after !== before) {
      toggleOk += 1
      ;(d as HTMLDetailsElement).open = before // 还原
    } else {
      toggleFail += 1
    }
  })
  lines.push(
    `【${label}·details】共 ${detailsList.length} 个；click summary 后 open 翻转 ${toggleOk} 个 / 不翻转 ${toggleFail} 个（原生 HTMLDetailsElement=${detailsList.length > 0 && detailsList[0] instanceof HTMLDetailsElement}）`
  )
  // ③ 任务列表
  const boxes = host.querySelectorAll<HTMLInputElement>('li input[type=checkbox]')
  let boxesDisabled = 0
  let clickChanged = 0
  boxes.forEach((b) => {
    if (b.disabled) boxesDisabled += 1
    else {
      const before = b.checked
      b.click()
      if (b.checked !== before) clickChanged += 1
      b.checked = before
    }
  })
  lines.push(
    `【${label}·任务列表】checkbox ${boxes.length} 个；disabled ${boxesDisabled} 个；非 disabled 且 click 可翻转 checked 的 ${clickChanged} 个`
  )
  return lines
}
async function runSampleChecks(): Promise<void> {
  hostCheck.replaceChildren()
  const VditorCtor = (await import('vditor')).default
  const lines: string[] = []
  // Lute 原始 md2html（未经渲染器后处理），看公式在原始串中的形态
  const rawHtml = await VditorCtor.md2html(SAMPLE_MD, { mode: 'light' })
  const mathIdx = rawHtml.indexOf('\\(')
  const mathLangIdx = rawHtml.indexOf('language-math')
  lines.push(`【md2html 原始串】含 "\\(" 原文：${mathIdx >= 0 ? `是（位置 ${mathIdx}）` : '否'}`)
  lines.push(`【md2html 原始串】含 class="language-math"：${mathLangIdx >= 0 ? `是（位置 ${mathLangIdx}）` : '否'}`)
  lines.push(
    `【md2html 原始串】含 setext/标题 id：h1 id=${/h1 id="[^"]+"/.test(rawHtml)}；details 原样透传=${rawHtml.includes('<details>')}`
  )
  // 完整 preview（含 KaTeX/highlight 等渲染器）
  await VditorCtor.preview(hostCheck as HTMLDivElement, SAMPLE_MD, { mode: 'light' })
  const mathEls = hostCheck.querySelectorAll('.language-math')
  const katexEls = hostCheck.querySelectorAll('.katex')
  const mathText = Array.from(hostCheck.querySelectorAll('p'))
    .map((p) => p.textContent ?? '')
    .find((t) => t.includes('x^2') || t.includes('x²'))
  lines.push(
    `【preview DOM·公式】.language-math ${mathEls.length} 个；.katex（KaTeX 已渲染）${katexEls.length} 个；正文仍含 x^2 文本：${mathText ? `是（"${mathText.slice(0, 60)}"）` : '否'}`
  )
  const codeBlocks = hostCheck.querySelectorAll('pre > code')
  let hljsClasses = 0
  let hljsSpans = 0
  codeBlocks.forEach((c) => {
    if (/(hljs|language-)/.test(c.className)) hljsClasses += 1
    hljsSpans += c.querySelectorAll('span[class*=hljs]').length
  })
  lines.push(
    `【preview DOM·代码高亮】pre>code ${codeBlocks.length} 块；带 hljs/language- 类 ${hljsClasses} 块；span.hljs-* 着色节点 ${hljsSpans} 个`
  )
  lines.push(...checkPreviewDom(hostCheck, '合成样本'))
  addReportSection('⑥ 行为核对·合成样本（md2html 原始串 + preview DOM）', lines.join('\n'))
}
async function runFileChecks(): Promise<void> {
  if (!previewRendered) {
    addReportSection('⑦ 行为核对·本文件', '请先执行 ② preview 静态渲染。')
    return
  }
  const lines = checkPreviewDom(hostPreview, 'Linux-01')
  const html = hostPreview.innerHTML
  const mathRaw = html.includes('\\(')
  const mathEls = hostPreview.querySelectorAll('.language-math').length
  const katexEls = hostPreview.querySelectorAll('.katex').length
  lines.push(
    `【Linux-01·公式】产物 HTML 含 "\\(" 原文：${mathRaw ? '是（未渲染未吞，原样保留）' : '否'}（本文件行内公式实测 0 处，故预期均否）`
  )
  lines.push(`【Linux-01·公式】.language-math ${mathEls} 个 / .katex ${katexEls} 个`)
  const detailsWithRich = hostPreview.querySelectorAll('details .vditor-reset, details pre').length
  lines.push(`【Linux-01·details】内含富文本/代码节点 ${detailsWithRich} 个`)
  addReportSection('⑦ 行为核对·本文件 preview 产物', lines.join('\n'))
}

// ---------- 绑定 ----------
btnIr.addEventListener('click', () => {
  void mountIr().catch((err) => {
    console.error('[repro] ir mount 失败', err)
    addReportSection('① ir 挂载计时（生产 adapter 同路径）', `失败：${String(err)}`)
  })
})
btnPreview.addEventListener('click', () => {
  void renderPreview().catch((err) => {
    console.error('[repro] preview 失败', err)
    addReportSection('② preview 静态渲染计时', `失败：${String(err)}`)
  })
})
btnBlank.addEventListener('click', () => {
  void runBlank()
})
btnScroll.addEventListener('click', () => {
  void runScrollBoth()
})
btnScrollCont.addEventListener('click', () => {
  void runScrollContinuous()
})
btnCheckSample.addEventListener('click', () => {
  void runSampleChecks().catch((err) => {
    console.error('[repro] 样本核对失败', err)
    addReportSection('⑥ 行为核对·合成样本', `失败：${String(err)}`)
  })
})
btnCheckFile.addEventListener('click', () => {
  void runFileChecks()
})
btnClear.addEventListener('click', () => {
  void destroyIr()
  hostPreview.replaceChildren()
  hostCheck.replaceChildren()
  reportBody.replaceChildren()
  phases.length = 0
  longTasks.length = 0
  irMounted = false
  previewRendered = false
  activeSide = null
  blankDone = false
  btnScroll.disabled = true
  btnScrollCont.disabled = true
  btnCheckFile.disabled = true
})

// ---------- 启动 ----------
;(async (): Promise<void> => {
  metaEl.textContent = countContentStats(CONTENT)
  addReportSection(
    '0. 环境',
    [
      `UA: ${navigator.userAgent}`,
      `hardwareConcurrency: ${navigator.hardwareConcurrency ?? '未知'} | deviceMemory: ${(navigator as any).deviceMemory ?? '未知'}GB`,
      `脚本 CDN 选择: ${cdnSelect.value}`,
      `longtask 观测: ${typeof PerformanceObserver !== 'undefined' && (PerformanceObserver as any).supportedEntryTypes?.includes('longtask') ? '可用' : '不可用（无法统计，改看耗时与抖动）'}`,
      `ir 锁类名: harmonymd-vditor-readonly（生产源码常量，非导出）`,
      `空白对照按钮可用=${!blankDone}`,
    ].join('\n')
  )
  console.log('[repro] 内容已内联，stats 见 #meta；window.__REPRO__ 会在每次报告后更新')
})()
