/**
 * GitHub REST 客户端用到的数据契约。
 *
 * 这些类型是"远端形状"与"应用内形状"之间的唯一翻译层：
 * GitHub 的 snake_case 字段（html_url）在进入应用前统一转成 camelCase（htmlUrl），
 * 避免 UI 层到处做字段名转换。
 */

/** 仓库树条目（来自 GET /repos/{repo}/git/trees/{branch}?recursive=1） */
export interface TreeEntry {
  path: string
  type: 'blob' | 'tree'
  /** 仅 blob 有：字节数 */
  size?: number
  sha: string
}

/** 一个已读取的 markdown 文件（原文内容 + 远端 sha，供后续 PUT 使用） */
export interface FileDoc {
  path: string
  /** 远端 blob sha；PUT 时带上它做乐观并发校验 */
  sha: string
  /** 原始文本内容（未做任何转换） */
  content: string
}

/** 一次提交的结果 */
export interface CommitResult {
  /** 提交后文件 blob 的新 sha */
  sha: string
  /** 提交在 GitHub 网页上的地址（用于"查看提交"链接） */
  htmlUrl: string
}

/** 行变更计数（推送摘要用，与 util/lineDelta 的返回值同构） */
export interface LineDelta {
  added: number
  removed: number
}

/** githubClient() 返回的客户端接口 */
export interface GitHubClient {
  /** 列出仓库整棵树；GitHub 截断（truncated=true）时抛错 */
  listTree(repo: string, branch: string): Promise<TreeEntry[]>
  /** 读取单个文件原文 */
  getFileRaw(repo: string, path: string, ref: string): Promise<FileDoc>
  /** 写回文件；sha 为空字符串表示新建文件；rawContentBase64=true 时 content 已是裸 base64（二进制图片），不再做 UTF-8 编码 */
  putFile(
    repo: string,
    path: string,
    content: string,
    sha: string,
    message: string,
    branch: string,
    opts?: { rawContentBase64?: boolean },
  ): Promise<CommitResult>
}
