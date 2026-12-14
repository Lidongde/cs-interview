/**
 * 设置面板（token / repo / branch / commitTemplate）。
 *
 * 职责边界：本模块只负责"收集四个字段并回抛"，不碰 localStorage、不做业务校验。
 * 持久化由 main.ts 调 state/settings 的 saveSettings 完成；校验（仓库格式等）
 * 也在 main.ts 做——失败时保留面板打开，让用户能直接改。
 */

import type { Settings } from '../state/settings'

export interface SettingsPanel {
  /** 面板根元素（由调用方插入 DOM 插槽） */
  readonly element: HTMLElement
  /** 面板当前是否展开 */
  readonly isOpen: boolean
  open(): void
  close(): void
  toggle(): void
  /** 用已持久化的新值刷新表单（保存成功后调用，"取消"据此还原） */
  setValues(next: Settings): void
}

interface FieldSpec {
  key: keyof Settings
  label: string
  placeholder: string
  type?: string
  hint: string
}

const FIELDS: FieldSpec[] = [
  {
    key: 'token',
    label: '访问令牌（token）',
    placeholder: '粘贴 GitHub fine-grained PAT',
    type: 'password',
    hint: '仅保存在本机浏览器 localStorage，请勿在共享设备使用。',
  },
  {
    key: 'repo',
    label: '仓库（owner/name）',
    placeholder: '例如 owner/repository',
    hint: '仓库内需存在 markdown 文件，左侧树只显示 .md。',
  },
  {
    key: 'branch',
    label: '分支',
    placeholder: 'main',
    hint: '读取与后续推送都在该分支上进行。',
  },
  {
    key: 'commitTemplate',
    label: '提交信息模板',
    placeholder: 'docs: update {path} via HarmonyMD',
    hint: '{path} 会被替换为文件路径；该模板由后续推送任务使用。',
  },
]

function createField(spec: FieldSpec, value: string): { row: HTMLElement; input: HTMLInputElement } {
  const row = document.createElement('div')
  row.className = 'harmonymd-settings-field'

  const label = document.createElement('label')
  label.className = 'harmonymd-settings-label'
  label.textContent = spec.label
  label.htmlFor = `harmonymd-setting-${spec.key}`

  const input = document.createElement('input')
  input.className = 'harmonymd-settings-input'
  input.id = `harmonymd-setting-${spec.key}`
  input.type = spec.type ?? 'text'
  input.value = value
  input.placeholder = spec.placeholder
  if (spec.key === 'token') input.autocomplete = 'off'

  const hint = document.createElement('p')
  hint.className = 'harmonymd-settings-hint'
  hint.textContent = spec.hint

  row.appendChild(label)
  row.appendChild(input)
  row.appendChild(hint)
  return { row, input }
}

/**
 * 创建设置面板。
 *
 * @param initial 初始值（一般是 loadSettings() 的结果）
 * @param onSave 保存按钮点击时回调，回抛 trim 后的四字段
 */
export function createSettingsPanel(initial: Settings, onSave: (next: Settings) => void): SettingsPanel {
  const element = document.createElement('section')
  element.className = 'harmonymd-settings-panel'
  element.setAttribute('aria-label', '设置')

  // current 保存"已持久化"的值：取消时按它还原，避免还原到过期的初始快照。
  let current: Settings = { ...initial }

  const title = document.createElement('h3')
  title.className = 'harmonymd-settings-title'
  title.textContent = '设置'
  element.appendChild(title)

  const inputs = new Map<keyof Settings, HTMLInputElement>()
  for (const spec of FIELDS) {
    const { row, input } = createField(spec, initial[spec.key])
    inputs.set(spec.key, input)
    element.appendChild(row)
  }

  const actions = document.createElement('div')
  actions.className = 'harmonymd-settings-actions'

  const saveButton = document.createElement('button')
  saveButton.type = 'button'
  saveButton.className = 'harmonymd-btn harmonymd-btn-primary'
  saveButton.textContent = '保存'

  const cancelButton = document.createElement('button')
  cancelButton.type = 'button'
  cancelButton.className = 'harmonymd-btn'
  cancelButton.textContent = '取消'

  actions.appendChild(saveButton)
  actions.appendChild(cancelButton)
  element.appendChild(actions)

  let open = false
  const applyOpenState = (): void => {
    element.style.display = open ? 'block' : 'none'
  }
  applyOpenState()

  saveButton.addEventListener('click', () => {
    const read = (key: keyof Settings): string => inputs.get(key)?.value.trim() ?? ''
    onSave({
      token: read('token'),
      repo: read('repo'),
      branch: read('branch'),
      commitTemplate: read('commitTemplate'),
    })
  })

  cancelButton.addEventListener('click', () => {
    // 取消即放弃未保存的输入：恢复成已保存的值并收起面板
    for (const spec of FIELDS) {
      const input = inputs.get(spec.key)
      if (input) input.value = current[spec.key]
    }
    open = false
    applyOpenState()
  })

  return {
    element,
    get isOpen(): boolean {
      return open
    },
    open(): void {
      open = true
      applyOpenState()
    },
    close(): void {
      open = false
      applyOpenState()
    },
    toggle(): void {
      open = !open
      applyOpenState()
    },
    setValues(next: Settings): void {
      current = { ...next }
      for (const spec of FIELDS) {
        const input = inputs.get(spec.key)
        if (input) input.value = current[spec.key]
      }
    },
  }
}
