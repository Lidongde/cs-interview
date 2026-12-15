/**
 * 渲染完整性兜底检测的纯函数契约（先写测试再实现）。
 *
 * 用途：题库文档曾因未配对的 $$ 被 Lute 当成块级公式开头而「截断」——
 * 目录里有 207 条，DOM 里只渲染出 101 个标题，点了报「未找到标题」。
 * 修好数据后仍需要一道兜底：渲染后比对「目录条目数」与「DOM 标题数」，
 * 不一致就提示用户「可能存在未闭合语法」。
 *
 * 口径说明：这是**近似告警**——ui/toc.ts 的 jumpToHeading 做了归一化与去重，
 * 目录条目与 DOM 标题并非严格一一对应（details 内的标题不进目录但会进 DOM，
 * 编辑器 IR 也可能有自己的标题结构）。因此只有「目录条目 > DOM 标题」
 * （即明显少渲染）才告警，多渲染不告警。
 */
import { describe, expect, it } from 'vitest'
import {
  checkRenderCompleteness,
  renderIncompleteMessage,
} from '../src/ui/render-check'

describe('checkRenderCompleteness', () => {
  it('目录条目数等于 DOM 标题数 → 完整', () => {
    expect(checkRenderCompleteness(207, 207)).toEqual({ complete: true, missing: 0 })
  })

  it('目录条目数大于 DOM 标题数 → 不完整，缺失数 = 差值', () => {
    expect(checkRenderCompleteness(207, 101)).toEqual({ complete: false, missing: 106 })
  })

  it('DOM 标题数多于目录条目数 → 不告警（近似口径：多渲染不算缺失）', () => {
    expect(checkRenderCompleteness(10, 12)).toEqual({ complete: true, missing: 0 })
  })

  it('两边都是 0 → 完整', () => {
    expect(checkRenderCompleteness(0, 0)).toEqual({ complete: true, missing: 0 })
  })
})

describe('renderIncompleteMessage', () => {
  it('缺失标题数出现在文案里', () => {
    expect(renderIncompleteMessage(106)).toBe(
      '文档渲染不完整：106 个标题未渲染（可能存在未闭合语法）',
    )
  })
})
