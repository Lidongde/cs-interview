/**
 * EOL 归一：一切内容比较/diff 前必须先过此函数。
 *
 * Windows CRLF（\r\n）是伪漂移的头号来源（编辑器/git 自动换行符转换会让
 * "没改也显示全文件变更"），统一归一为 LF（\n）。
 * 仅用于比较边界，不改变被保存/推送的原文内容本身。
 */
export function normalizeEol(s: string): string {
  return s.replace(/\r\n/g, '\n')
}
