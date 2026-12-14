/**
 * 原型期设置存储（localStorage）。
 *
 * - 存储键 `harmonymd:settings`，值为 JSON.stringify(Settings)。
 * - loadSettings 对存储值做字段级默认合并：部分字段缺失或类型不符时回落默认值；
 *   存储内容解析失败时整体回落默认值并 console.warn（不抛错，避免启动即崩）。
 * - 模块顶层不访问 localStorage（node 环境无此全局），只在函数体内访问。
 */

export interface Settings {
  token: string
  repo: string
  branch: string
  commitTemplate: string
}

const SETTINGS_KEY = 'harmonymd:settings'

const DEFAULT_SETTINGS: Settings = {
  token: '',
  repo: '',
  branch: 'main',
  commitTemplate: 'docs: update {path} via HarmonyMD',
}

function defaults(): Settings {
  return { ...DEFAULT_SETTINGS }
}

export function loadSettings(): Settings {
  const raw = localStorage.getItem(SETTINGS_KEY)
  if (raw === null) return defaults()

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    // 固定文案、不携带 err：SyntaxError 消息会回显存储片段前若干字符（含 token 前缀），不进 console
    console.warn('HarmonyMD: 设置存储内容不是合法 JSON，已回落默认值')
    return defaults()
  }
  if (parsed === null || typeof parsed !== 'object') {
    console.warn('HarmonyMD: 设置存储内容格式异常，已回落默认值')
    return defaults()
  }

  const stored = parsed as Record<string, unknown>
  const pick = (v: unknown, fallback: string) => (typeof v === 'string' ? v : fallback)
  return {
    token: pick(stored.token, DEFAULT_SETTINGS.token),
    repo: pick(stored.repo, DEFAULT_SETTINGS.repo),
    branch: pick(stored.branch, DEFAULT_SETTINGS.branch),
    commitTemplate: pick(stored.commitTemplate, DEFAULT_SETTINGS.commitTemplate),
  }
}

export function saveSettings(s: Settings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))
}

export function buildCommitMessage(tpl: string, path: string): string {
  return tpl.replaceAll('{path}', path)
}
