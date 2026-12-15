import { describe, it, expect } from 'vitest'
import {
  sidebarTitleFor,
  statusBranchText,
  statusModeText,
  statusSaveText,
  tabState,
  tabTitleFor,
  tocStatusText,
} from '../src/ui/shell'

/*
 * 外壳接线纯函数单测（vitest environment: 'node'，无 DOM）。
 * 这些函数是 renderTabs()/updateStatusBar()/活动栏标题的唯一数据来源，
 * main.ts 只做「读 state → 调纯函数 → 写 DOM」，故在此覆盖全部分支。
 */

describe('tabTitleFor', () => {
  it('取路径最后一段作为标签名（正斜杠）', () => {
    expect(tabTitleFor('docs/guide/index.md')).toBe('index.md')
    expect(tabTitleFor('README.md')).toBe('README.md')
  })

  it('兼容反斜杠分隔符', () => {
    expect(tabTitleFor('docs\\guide\\index.md')).toBe('index.md')
  })

  it('空路径返回空字符串', () => {
    expect(tabTitleFor('')).toBe('')
  })

  it('路径以分隔符结尾时返回空字符串', () => {
    expect(tabTitleFor('docs/')).toBe('')
    expect(tabTitleFor('docs\\')).toBe('')
  })
})

describe('tabState', () => {
  it('有文件时返回标签名与脏标记', () => {
    expect(tabState('docs/a.md', false)).toEqual({ title: 'a.md', dirty: false })
    expect(tabState('docs/a.md', true)).toEqual({ title: 'a.md', dirty: true })
  })

  it('null 或空路径返回 null（调用方应清空标签栏）', () => {
    expect(tabState(null, false)).toBeNull()
    expect(tabState(null, true)).toBeNull()
    expect(tabState('', true)).toBeNull()
  })
})

describe('statusModeText', () => {
  it('read → 阅读，edit → 编辑', () => {
    expect(statusModeText('read')).toBe('阅读')
    expect(statusModeText('edit')).toBe('编辑')
  })
})

describe('statusSaveText', () => {
  it('脏 → 未保存，非脏 → 已保存', () => {
    expect(statusSaveText(true)).toBe('未保存')
    expect(statusSaveText(false)).toBe('已保存')
  })
})

describe('statusBranchText', () => {
  it('空字符串或纯空白 → 未配置仓库', () => {
    expect(statusBranchText('')).toBe('未配置仓库')
    expect(statusBranchText('   ')).toBe('未配置仓库')
  })

  it('非空分支名原样返回', () => {
    expect(statusBranchText('main')).toBe('main')
    expect(statusBranchText('feature/ui-phase2')).toBe('feature/ui-phase2')
  })
})

describe('sidebarTitleFor', () => {
  it('explorer → 仓库文件（仅 .md）', () => {
    expect(sidebarTitleFor('explorer')).toBe('仓库文件（仅 .md）')
  })

  it('outline → 题目目录', () => {
    expect(sidebarTitleFor('outline')).toBe('题目目录')
  })
})

describe('tocStatusText', () => {
  it('无文档时返回空字符串（隐藏右侧状态项）', () => {
    expect(tocStatusText(0, false)).toBe('')
    expect(tocStatusText(12, false)).toBe('')
  })

  it('有文档时返回 标题 N', () => {
    expect(tocStatusText(0, true)).toBe('标题 0')
    expect(tocStatusText(128, true)).toBe('标题 128')
  })
})
