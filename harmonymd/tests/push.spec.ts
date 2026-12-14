import './helpers/stub-dom'
import { describe, expect, it } from 'vitest'
import { checkPushOrigin, formatPushSummary } from '../src/main'

// DOM 桩说明见 tests/helpers/stub-dom.ts。本文件只测 main.ts 导出的纯函数
// （跨仓推送判定、推送摘要文案），不触网络、不依赖真实 UI；
// putFile 网络流按委派规格不做自动化（mock fetch 成本高），靠人工验收覆盖。

describe('checkPushOrigin（跨仓推送防护）', () => {
  const live = { repo: 'owner/repo', branch: 'main' }

  it('来源与当前设置一致 → 允许推送（返回 null）', () => {
    expect(checkPushOrigin({ repo: 'owner/repo', branch: 'main' }, live)).toBeNull()
  })

  it('repo 不一致 → 拒绝，文案说明两边身份并要求重新打开', () => {
    const reason = checkPushOrigin({ repo: 'other/repo', branch: 'main' }, live)
    expect(reason).toContain('other/repo@main')
    expect(reason).toContain('owner/repo@main')
    expect(reason).toContain('重新打开')
  })

  it('branch 不一致 → 拒绝', () => {
    const reason = checkPushOrigin({ repo: 'owner/repo', branch: 'dev' }, live)
    expect(reason).toContain('owner/repo@dev')
    expect(reason).toContain('owner/repo@main')
    expect(reason).toContain('重新打开')
  })

  it('来源快照为空（无成功挂载记录）→ 拒绝', () => {
    expect(checkPushOrigin(null, live)).not.toBeNull()
  })
})

describe('formatPushSummary（推送摘要文案）', () => {
  it('按「已推送：+A −B 行」格式化', () => {
    expect(formatPushSummary({ added: 2, removed: 1 })).toBe('已推送：+2 −1 行')
  })

  it('零变更也是合法文案（纯重排不计行差）', () => {
    expect(formatPushSummary({ added: 0, removed: 0 })).toBe('已推送：+0 −0 行')
  })
})
