/**
 * 用户可见错误/提示的唯一出口（Task 7 钉死：一切失败落成 toast 文案，不允许静默）。
 *
 * - 固定右下角容器，最多同时 5 条，超出移除最旧的；
 * - info 默认 3.5s 自动消失，error 6.5s（错误需要更长的阅读时间）；
 * - 容器空时由 CSS 隐藏（:empty），不占布局。
 */

export type ToastKind = 'info' | 'success' | 'error'

const CONTAINER_ID = 'harmonymd-toast-container'
const CONTAINER_CLASS = 'harmonymd-toast-container'
const TOAST_CLASS = 'harmonymd-toast'
const DEFAULT_DURATION_MS = 3500
const ERROR_DURATION_MS = 6500
const MAX_TOASTS = 5

function ensureContainer(): HTMLElement {
  let container = document.getElementById(CONTAINER_ID)
  if (!container) {
    container = document.createElement('div')
    container.id = CONTAINER_ID
    container.className = CONTAINER_CLASS
    document.body.appendChild(container)
  }
  return container
}

/**
 * 弹出一条提示。
 *
 * @param message 用户可读文案（直接展示，不做二次加工）
 * @param kind info/success/error，error 用 alert 语义（role）
 * @param durationMs 可覆盖自动消失时长；缺省按 kind 取值
 */
export function showToast(message: string, kind: ToastKind = 'info', durationMs?: number): void {
  const container = ensureContainer()
  const toast = document.createElement('div')
  toast.className = `${TOAST_CLASS} ${TOAST_CLASS}-${kind}`
  toast.setAttribute('role', kind === 'error' ? 'alert' : 'status')
  toast.textContent = message
  container.appendChild(toast)
  while (container.children.length > MAX_TOASTS) {
    container.firstElementChild?.remove()
  }
  const ttl = durationMs ?? (kind === 'error' ? ERROR_DURATION_MS : DEFAULT_DURATION_MS)
  window.setTimeout(() => toast.remove(), ttl)
}
