/**
 * 原型期草稿与备份存储（localStorage）。
 *
 * - 草稿键 `harmonymd:draft/{repo}/{branch}/{path}`，内容原文直存。
 * - 备份键 `harmonymd:backup/{repo}/{branch}/{path}`（形状同草稿键，仅前缀不同），
 *   值为 JSON `{ts, content}`。
 * - 存取异常自然传播，不吞错误（quota 等由调用层兜底）。
 * - 模块顶层不访问 localStorage（node 环境无此全局），只在函数体内访问。
 */

export function draftKey(repo: string, branch: string, path: string): string {
  return `harmonymd:draft/${repo}/${branch}/${path}`
}

export function saveDraft(k: string, content: string): void {
  localStorage.setItem(k, content)
}

export function loadDraft(k: string): string | null {
  return localStorage.getItem(k)
}

export function clearDraft(k: string): void {
  localStorage.removeItem(k)
}

function backupKey(repo: string, branch: string, path: string): string {
  return `harmonymd:backup/${repo}/${branch}/${path}`
}

export function saveBackup(repo: string, branch: string, path: string, content: string, ts: string): void {
  localStorage.setItem(backupKey(repo, branch, path), JSON.stringify({ ts, content }))
}
