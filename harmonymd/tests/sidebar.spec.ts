import { describe, it, expect } from 'vitest'
import {
  clampSidebarWidth,
  DEFAULT_SIDEBAR_WIDTH,
  isSidebarView,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  nextSidebarCollapsed,
  readSidebarWidth,
  resolveSidebarView,
  SIDEBAR_COLLAPSED_KEY,
  SIDEBAR_VIEW_KEY,
  SIDEBAR_WIDTH_KEY,
  SIDEBAR_WIDTH_STEP,
} from '../src/ui/sidebar'

/*
 * 侧栏纯函数单测（vitest environment: 'node'，无 DOM）。
 * 覆盖：宽度夹取上下限与非法输入、视口过窄、持久化解析、视图解析、折叠态推演、
 * 以及 localStorage 键名常量（键名是持久化契约，改名会让老用户丢状态）。
 */

describe('存储键常量', () => {
  it('键名固定不变（改名会导致已持久化的状态丢失）', () => {
    expect(SIDEBAR_WIDTH_KEY).toBe('harmonymd.ui.sidebarWidth')
    expect(SIDEBAR_COLLAPSED_KEY).toBe('harmonymd.ui.sidebarCollapsed')
    expect(SIDEBAR_VIEW_KEY).toBe('harmonymd.ui.sidebarView')
  })

  it('度量常量符合规格（默认 280 / 最小 220 / 最大 640 / 步长 16）', () => {
    expect(DEFAULT_SIDEBAR_WIDTH).toBe(280)
    expect(MIN_SIDEBAR_WIDTH).toBe(220)
    expect(MAX_SIDEBAR_WIDTH).toBe(640)
    expect(SIDEBAR_WIDTH_STEP).toBe(16)
  })
})

describe('clampSidebarWidth', () => {
  it('区间内的宽度原样返回', () => {
    expect(clampSidebarWidth(280, 1920)).toBe(280)
    expect(clampSidebarWidth(400, 1920)).toBe(400)
  })

  it('小于下限的宽度夹到下限 220', () => {
    expect(clampSidebarWidth(100, 1920)).toBe(220)
    expect(clampSidebarWidth(0, 1920)).toBe(220)
    expect(clampSidebarWidth(219, 1920)).toBe(220)
  })

  it('大于上限的宽度夹到上限 640', () => {
    expect(clampSidebarWidth(1000, 1920)).toBe(640)
    expect(clampSidebarWidth(640, 1920)).toBe(640)
  })

  it('非有限输入回落到默认宽度 280', () => {
    expect(clampSidebarWidth(Number.NaN, 1920)).toBe(280)
    expect(clampSidebarWidth(Number.POSITIVE_INFINITY, 1920)).toBe(280)
    expect(clampSidebarWidth(Number.NEGATIVE_INFINITY, 1920)).toBe(280)
  })

  it('视口过窄时上限按视口 60% 收紧', () => {
    // 视口 1000 → 上限 min(640, 600) = 600
    expect(clampSidebarWidth(800, 1000)).toBe(600)
    // 视口 700 → 上限 min(640, 420) = 420
    expect(clampSidebarWidth(500, 700)).toBe(420)
  })

  it('视口过窄导致上限低于下限时取下限 220（不塌陷为 0）', () => {
    // 视口 400 → 60% = 240 < 220？不，240 > 220；用更窄的视口
    expect(clampSidebarWidth(300, 400)).toBe(240)
    // 视口 300 → 60% = 180 < 下限 220 → 取 220
    expect(clampSidebarWidth(300, 300)).toBe(220)
    expect(clampSidebarWidth(500, 200)).toBe(220)
  })

  it('视口宽度非法或为 0 时不施加视口约束（上限 640）', () => {
    expect(clampSidebarWidth(1000, 0)).toBe(640)
    expect(clampSidebarWidth(1000, Number.NaN)).toBe(640)
    expect(clampSidebarWidth(100, 0)).toBe(220)
  })
})

describe('readSidebarWidth', () => {
  it('合法数字字符串按区间夹取', () => {
    expect(readSidebarWidth('300')).toBe(300)
    expect(readSidebarWidth(' 320 ')).toBe(320)
    expect(readSidebarWidth('9999')).toBe(640)
    expect(readSidebarWidth('100')).toBe(220)
  })

  it('缺省（null / 空串 / 空白）回默认宽度 280', () => {
    expect(readSidebarWidth(null)).toBe(280)
    expect(readSidebarWidth('')).toBe(280)
    expect(readSidebarWidth('   ')).toBe(280)
  })

  it('非法值回默认宽度 280', () => {
    expect(readSidebarWidth('abc')).toBe(280)
    expect(readSidebarWidth('12px')).toBe(280)
    expect(readSidebarWidth('NaN')).toBe(280)
    expect(readSidebarWidth('Infinity')).toBe(280)
  })
})

describe('isSidebarView', () => {
  it('只接受 explorer 与 outline', () => {
    expect(isSidebarView('explorer')).toBe(true)
    expect(isSidebarView('outline')).toBe(true)
    expect(isSidebarView('settings')).toBe(false)
    expect(isSidebarView('')).toBe(false)
    expect(isSidebarView(undefined)).toBe(false)
    expect(isSidebarView(null)).toBe(false)
    expect(isSidebarView(42)).toBe(false)
  })
})

describe('resolveSidebarView', () => {
  it('点击合法视图即激活该视图', () => {
    expect(resolveSidebarView('explorer', 'outline')).toBe('outline')
    expect(resolveSidebarView('outline', 'outline')).toBe('outline')
    expect(resolveSidebarView('outline', 'explorer')).toBe('explorer')
  })

  it('点击非法视图时保持当前视图', () => {
    expect(resolveSidebarView('explorer', 'settings')).toBe('explorer')
    expect(resolveSidebarView('outline', 'settings')).toBe('outline')
  })

  it('当前与点击都非法时回默认视图 explorer', () => {
    expect(resolveSidebarView('', 'settings')).toBe('explorer')
    expect(resolveSidebarView('nope', 'nope')).toBe('explorer')
  })
})

describe('nextSidebarCollapsed', () => {
  it('点击当前激活视图的图标：折叠态取反', () => {
    expect(nextSidebarCollapsed(false, 'explorer', 'explorer')).toBe(true)
    expect(nextSidebarCollapsed(true, 'explorer', 'explorer')).toBe(false)
    expect(nextSidebarCollapsed(false, 'outline', 'outline')).toBe(true)
    expect(nextSidebarCollapsed(true, 'outline', 'outline')).toBe(false)
  })

  it('点击另一个视图的图标：展开侧栏', () => {
    expect(nextSidebarCollapsed(true, 'explorer', 'outline')).toBe(false)
    expect(nextSidebarCollapsed(false, 'explorer', 'outline')).toBe(false)
    expect(nextSidebarCollapsed(true, 'outline', 'explorer')).toBe(false)
  })

  it('点击非法视图：状态不变', () => {
    expect(nextSidebarCollapsed(false, 'explorer', 'settings')).toBe(false)
    expect(nextSidebarCollapsed(true, 'explorer', 'settings')).toBe(true)
  })
})
