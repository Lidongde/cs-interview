import './helpers/stub-dom'
import { describe, expect, it } from 'vitest'
import { checkPushOrigin, decidePushLanding, formatPushSummary, shouldDropPendingDraft } from '../src/main'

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

describe('decidePushLanding（推送落位决策）', () => {
  it('同一文档且编辑器内容 == 推送内容 → 落位 + 同步 sha + 清草稿，无附加说明', () => {
    const d = decidePushLanding(true, 'C0', 'C0')
    expect(d.updateLocalState).toBe(true)
    expect(d.syncSha).toBe(true)
    expect(d.clearDraft).toBe(true)
    expect(d.caveat).toBeNull()
  })

  it('同一文档但有推送后增量（I-1：继续草稿恢复/继续输入）→ 保留草稿、不落位，但仍同步远端 sha', () => {
    const d = decidePushLanding(true, 'D', 'C0')
    expect(d.updateLocalState).toBe(false)
    expect(d.syncSha).toBe(true)
    expect(d.clearDraft).toBe(false)
    expect(d.caveat).toContain('增量')
    expect(d.caveat).toContain('保留')
  })

  it('同一文档但读不到编辑器内容（adapter 已空/getMarkdown 抛错）→ 保守保留草稿，同步 sha', () => {
    const d = decidePushLanding(true, null, 'C0')
    expect(d.updateLocalState).toBe(false)
    expect(d.syncSha).toBe(true)
    expect(d.clearDraft).toBe(false)
    expect(d.caveat).toContain('保留')
  })

  it('同文档判定失败（seq 变化/切换文件）→ 保留草稿、不落位、不同步 sha（不碰 state）', () => {
    const d = decidePushLanding(false, 'anything', 'C0')
    expect(d.updateLocalState).toBe(false)
    expect(d.syncSha).toBe(false)
    expect(d.clearDraft).toBe(false)
    expect(d.caveat).toContain('切换')
  })
})

describe('shouldDropPendingDraft（在途草稿快照过滤）', () => {
  it('登记早于推送开始 → 丢弃（防复活过期草稿）', () => {
    expect(shouldDropPendingDraft(100, 200)).toBe(true)
  })

  it('登记晚于推送开始 → 保留（真实的未推送增量）', () => {
    expect(shouldDropPendingDraft(300, 200)).toBe(false)
  })

  it('登记与推送开始同一时刻 → 丢弃（保守侧；M-2 已记录）', () => {
    expect(shouldDropPendingDraft(200, 200)).toBe(true)
  })
})
