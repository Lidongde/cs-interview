/**
 * 测试辅助：在 node 环境加载 vditor 自带的 Lute（真实渲染器）。
 *
 * 为什么需要它：题库「截断」问题的根因是 Lute 把未配对的 $$ 当成块级公式开头，
 * 一路吃到文件尾。断言「渲染结果里没有 language-math」必须用**真实**渲染器，
 * mock 掉 vditor 只能验证调用参数、验证不了渲染行为。
 *
 * Lute 来自 node_modules/vditor/dist/js/lute/lute.min.js（vditor 的正式依赖，
 * 见 package.json dependencies）。该 bundle 是浏览器 IIFE，node 下用 vm 上下文加载，
 * 补齐它用到的少量全局（TextDecoder/TextEncoder/setTimeout/performance）。
 */
import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'
import { TextDecoder, TextEncoder } from 'node:util'

/** Lute 的最小可用接口（只声明本测试用到的两个方法） */
export interface LuteLike {
  Md2HTML(markdown: string): string
  SetInlineMath(enable: boolean): void
}

const LUTE_BUNDLE = 'node_modules/vditor/dist/js/lute/lute.min.js'

let cached: LuteLike | null = null

/** 加载（并缓存）Lute 实例；找不到 bundle 时抛错而不是静默跳过 */
export function loadLute(): LuteLike {
  if (cached) return cached
  const source = readFileSync(LUTE_BUNDLE, 'utf8')
  const context: Record<string, unknown> = {
    console,
    TextDecoder,
    TextEncoder,
    setTimeout,
    clearTimeout,
    performance,
  }
  context.window = context
  context.self = context
  context.globalThis = context
  createContext(context)
  runInContext(source, context)
  const factory = (context as { Lute?: { New(): LuteLike } }).Lute
  if (!factory) throw new Error(`Lute 未从 ${LUTE_BUNDLE} 加载成功`)
  const lute = factory.New()
  // 与应用侧口径一致：数学引擎已关（math.engine='none'）、行内公式关闭
  // （markdown.inlineMath=false，N7 语义：公式按原文呈现）
  lute.SetInlineMath(false)
  cached = lute
  return lute
}

/** 统计渲染结果里的标题数（h1..h6） */
export function countRenderedHeadings(html: string): number {
  return (html.match(/<h[1-6][ >]/g) ?? []).length
}
