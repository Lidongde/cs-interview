# HarmonyMD Web 原型（Phase 1+2）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在桌面浏览器中跑通核心闭环：打开题库 markdown（含 `<details>` 折叠块）→ Typora 式阅读/编辑 → 一键 commit+push 回 GitHub 原分支，且回写零格式漂移。

**Architecture:** Vite + TypeScript 单页应用（无 UI 框架）。GitHub 访问封装在 `githubClient` 后面（Phase 3 换成 JSBridge 原生实现）；编辑器封装在 `EditorAdapter` 接口后面（探针二选一）。`<details>` 按三明治结构解析，markdown 字符串是唯一数据源。

**Tech Stack:** Vite + TypeScript 5 + Vitest；编辑器候选 `@milkdown/crepe`（Milkdown 7.x）/ `vditor`（探针定）；GitHub REST API + fine-grained PAT。

**Spec:** [docs/superpowers/specs/2026-12-11-harmonyos-markdown-reader-design.md](../specs/2026-12-11-harmonyos-markdown-reader-design.md)（执行者须同时阅读）

**工程位置:** `harmonymd/`（本仓库子目录，同一 git 提交；Phase 3 时整体迁入鸿蒙工程）

**范围:** 仅设计文档 Phase 1+2（Web 原型）。Phase 0 无代码任务（DevEco/签名属 Plan 2 前置）。Plan 2（Phase 3+4 鸿蒙壳）待本计划探针结论产出后另写。

## Global Constraints

- Markdown 字符串是唯一数据源；编辑器内部状态 ↔ md 字符串无损互转
- `<details>` 三明治结构保真；`open` 属性永不序列化；不支持嵌套 details（题库无此格式，遇到视为数据异常）
- LaTeX 公式原文（`\(...\)`）逐字透传：不渲染、不转义、不重排
- 阅读态任务列表勾选只读；仅编辑态可勾选并随文件保存（spec §5.6）
- 一键直推，推送完成后变更摘要提示，不阻断、不强制二次确认
- commit message 模板默认 `docs: update {path} via HarmonyMD`
- 冲突（PUT 409 / 422 "does not match"）：先备份远端版本 → 带新 sha 用本地内容覆盖重试 → 横幅提示
- 草稿 debounce 800ms；key 格式 `harmonymd:draft/{repo}/{branch}/{path}`；备份 key `harmonymd:backup/{repo}/{branch}/{path}/{isoTimestamp}`
- token 存 localStorage **仅限原型期**（UI 常驻"原型模式"警示条；Phase 3 迁 Asset Store Kit）
- Node ≥ 22.12（vitest 5 engines 要求；本机 v24.15.0 已核实满足）；包管理用 npm；测试用 Vitest（node 环境）；不引入 React/Vue 等框架
- 一切内容比较/diff 前先过 `normalizeEol`（Windows CRLF 是伪漂移的头号来源）

## Review Focus

1. **details 正文含 `---`/代码围栏时回写被吞**（F1）→ 用户会直接看到解析内容消失。钉住：Task 1 逐字节恒等测试 + Task 13 GitHub 网页 diff 复核
2. **CRLF 伪漂移**：Windows 下编辑器/git 把 `\n` 变 `\r\n`，导致"没改也显示全文件变更"→ 钉住：Task 2 `normalizeEol` 测试，Task 10/13 所有 diff 前强制归一
3. **阅读态勾选可点**：读卷时误点选项会静默改掉答案键 `[x]` → 钉住：Task 5 `setMode('read')` 行为 + Task 7 手测 + Task 13 清单项
4. **冲突覆盖前远端备份丢失**：覆盖后无法找回别人/别的设备的改动 → 钉住：Task 11 mock 序列断言备份先于覆盖写入
5. **6000 行文档输入卡顿**：spec 隐含要求但无自动化测试 → 钉住：Task 6 探针硬指标 + Task 13 全文手测

## File Structure

```
harmonymd/
  index.html                  # 应用入口
  probe.html                  # 探针页（Task 6，保留不删，Phase 3 复用为回归工具）
  package.json  tsconfig.json  vite.config.ts  vitest.config.ts
  public/                     # 空
  src/
    main.ts                   # 壳：布局装配、AppState、双态切换
    api/types.ts              # TreeEntry/FileDoc/CommitResult/LineDelta
    api/github.ts             # githubClient + ConflictError + toBase64Utf8
    editor/adapter.ts         # EditorAdapter 接口
    editor/milkdown.ts        # createMilkdownAdapter
    editor/vditor.ts          # createVditorAdapter
    editor/pick.ts            # 探针结论（chosenAdapter 常量）
    markdown/details.ts       # findDetailsBlocks / stripOpenAttributes
    util/eol.ts               # normalizeEol
    util/lineDelta.ts         # countLineChanges
    util/debounce.ts          # debounce
    state/settings.ts         # loadSettings/saveSettings/buildCommitMessage（localStorage）
    state/drafts.ts           # draftKey/saveDraft/loadDraft/clearDraft/saveBackup
    ui/settings.ts            # 设置面板（含"原型模式"警示条）
    ui/tree.ts                # 仓库树侧栏
    ui/toc.ts                 # 题目目录 + 跳转
    ui/toast.ts               # 摘要/横幅提示
  tests/                      # vitest 单测（*.spec.ts）
  tests/fixtures/rag-head.md  # RAG.md 第 1 题真实切片（Task 1 生成）
```

---

### Task 1: 工程脚手架 + details 三明治解析器

**Files:**
- Create: `harmonymd/package.json`、`tsconfig.json`、`vite.config.ts`、`vitest.config.ts`、`index.html`（空壳）
- Create: `harmonymd/src/markdown/details.ts`
- Create: `harmonymd/tests/details.spec.ts`
- Create: `harmonymd/tests/fixtures/rag-head.md`（由命令生成）

**Interfaces:**
- Produces: `findDetailsBlocks(src: string): DetailsBlock[]`、`stripOpenAttributes(src: string): string`；`interface DetailsBlock { start: number; end: number; openAttr: boolean; summary: string; body: string }`（start/end 为 0 基行号，含两端；body 为两标签行之间全部行 join('\n')，逐字保留；summary 取 `<summary>` 行去掉标签后的文本，无则 `''`）

- [ ] **Step 1: 脚手架**

`npm create vite@latest harmonymd -- --template vanilla-ts` 后安装 `vitest -D`；`package.json` scripts 钉为 `"dev": "vite"`、`"test": "vitest run"`；`vitest.config.ts` 环境 `node`。清理模板演示代码，`index.html` 只留 `<div id="app"></div>` + `<script type="module" src="/src/main.ts">`，`src/main.ts` 先写 `console.log('harmonymd')` 占位。

- [ ] **Step 2: 生成 RAG 第 1 题真实切片 fixture**

```powershell
$src = Get-Content nowcoder_data\output\RAG.md
$s = ($src | Select-String '^<a id="q-RAG-1">' | Select-Object -First 1).LineNumber
$e = $s; while (-not ($src[$e-1] -match '^</details>\s*$')) { $e++ }
$src[($s-1)..($e-1)] | Set-Content -Encoding utf8 harmonymd\tests\fixtures\rag-head.md
```

- [ ] **Step 3: 写失败测试 `tests/details.spec.ts`**

```ts
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { findDetailsBlocks, stripOpenAttributes } from '../src/markdown/details'
const rag = readFileSync('tests/fixtures/rag-head.md', 'utf8').replace(/\r\n/g, '\n') // eol.ts 属 Task 2，此处内联

describe('findDetailsBlocks', () => {
  it('RAG 第 1 题切片恰好 1 个 details 块', () => {
    const b = findDetailsBlocks(rag)
    expect(b).toHaveLength(1)
    expect(b[0].summary).toContain('点击查看答案与解析')
    expect(b[0].body.length).toBeGreaterThan(20)
    expect(b[0].openAttr).toBe(false)
  })
  it('open 属性被识别', () => {
    const b = findDetailsBlocks('<details open>\n\n正文\n\n</details>')
    expect(b[0].openAttr).toBe(true)
  })
  it('body 逐字保留含 --- 与代码围栏的正文', () => {
    const src = '<details>\n\n前\n\n---\n\n```js\nlet a = 1\n```\n\n后\n\n</details>'
    expect(findDetailsBlocks(src)[0].body).toContain('---')
    expect(findDetailsBlocks(src)[0].body).toContain('```js')
  })
})
describe('stripOpenAttributes', () => {
  it('仅去掉 details 标签上的 open，其余逐字节恒等', () => {
    expect(stripOpenAttributes('<details open>\nX\n</details>')).toBe('<details>\nX\n</details>')
  })
  it('无 open 的文档恒等', () => {
    expect(stripOpenAttributes(rag)).toBe(rag)
  })
  it('公式原文透传', () => {
    const src = '<details>\n\\(\\frac{7}{8} = 87.5\\%\\)\n</details>'
    expect(stripOpenAttributes(src)).toBe(src)
  })
})
```

- [ ] **Step 4: 运行确认失败**

Run: `npm test`
Expected: FAIL（details.ts / eol.ts 不存在或未实现）

- [ ] **Step 5: 实现**（行扫描：`^<details[^>]*>$` 开、`^</details>\s*$` 闭；`stripOpenAttributes` 逐行替换 details 行上的 ` open`）

- [ ] **Step 6: 运行确认通过**

Run: `npm test`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add harmonymd
git commit -m "feat(harmonymd): 脚手架 + details 三明治解析器（保真红线）"
```

### Task 2: EOL 归一与行变更计数

**Files:**
- Create: `harmonymd/src/util/eol.ts`、`harmonymd/src/util/lineDelta.ts`、`harmonymd/src/util/debounce.ts`
- Create: `harmonymd/tests/util.spec.ts`

**Interfaces:**
- Produces: `normalizeEol(s: string): string`；`countLineChanges(before: string, after: string): { added: number; removed: number }`（多重集合行差算法：公共行 = 行内容计数交集，added/removed = 各侧剩余计数；顺序变化算 0——仅用于推送摘要展示）；`debounce(fn: () => void, ms: number): () => void`

- [ ] **Step 1: 写失败测试**——`normalizeEol('a\r\nb\n') === 'a\nb\n'`；`countLineChanges('a\nb\n','a\nc\n')` → `{added:1,removed:1}`；相同输入 → `0/0`；纯重排 → `0/0`；空串→空串 `{0,0}`
- [ ] **Step 2: `npm test` 确认 FAIL**
- [ ] **Step 3: 实现三个纯函数**
- [ ] **Step 4: `npm test` 确认 PASS**
- [ ] **Step 5: Commit** `git commit -m "feat(harmonymd): eol/debounce/行变更计数工具"`

### Task 3: GitHub REST 客户端

**Files:**
- Create: `harmonymd/src/api/types.ts`、`harmonymd/src/api/github.ts`
- Create: `harmonymd/tests/github.spec.ts`

**Interfaces:**
- Produces:
```ts
export interface TreeEntry { path: string; type: 'blob' | 'tree'; size?: number; sha: string }
export interface FileDoc { path: string; sha: string; content: string }
export interface CommitResult { sha: string; htmlUrl: string }
export class ConflictError extends Error {}
export function toBase64Utf8(content: string): string   // TextEncoder，中文安全
export function githubClient(token: string): {
  listTree(repo: string, branch: string): Promise<TreeEntry[]>   // GET /repos/{repo}/git/trees/{branch}?recursive=1；truncated=true 则 throw
  getFileRaw(repo: string, path: string, ref: string): Promise<FileDoc>   // Accept: application/vnd.github.raw
  putFile(repo: string, path: string, content: string, sha: string, message: string, branch: string): Promise<CommitResult>
}
```
- repo 格式 `"owner/name"`；所有请求带 `Authorization: Bearer`、`X-GitHub-Api-Version: 2022-11-28`；PUT body `{message, content: toBase64Utf8(content), sha, branch}`，**sha 为空字符串时省略 sha 字段（新建文件，Task 12 图片依赖）**
- 重试钉死：网络错误与 403/429 限流按 1s/2s/4s 退避自动重试最多 3 次；4xx 其他错误不重试
- 错误映射钉死：PUT 响应 409 → `ConflictError`；422 且 body message 含 `does not match` → `ConflictError`；其他非 2xx → `Error(statusText + status)`

- [ ] **Step 1: 写失败测试（global.fetch 用 vi.stubGlobal 打桩）**——listTree 解析 `data.tree`；truncated 抛错；getFileRaw 返回 `{path, sha, content}`；putFile 断言请求体含 base64 后内容且结果映射 `{sha, html_url→htmlUrl}`；409 → ConflictError；422+does not match → ConflictError；`toBase64Utf8('中文a')` 经 `atob` + TextDecoder 还原相等
- [ ] **Step 2: `npm test` 确认 FAIL**
- [ ] **Step 3: 实现 types + github.ts**
- [ ] **Step 4: `npm test` 确认 PASS**
- [ ] **Step 5: Commit** `git commit -m "feat(harmonymd): GitHub REST 客户端（树/读/写/冲突映射）"`

### Task 4: 设置与草稿存储（原型 localStorage）

**Files:**
- Create: `harmonymd/src/state/settings.ts`、`harmonymd/src/state/drafts.ts`
- Create: `harmonymd/tests/state.spec.ts`

**Interfaces:**
- Produces:
```ts
export interface Settings { token: string; repo: string; branch: string; commitTemplate: string }
export function loadSettings(): Settings   // 默认 {token:'', repo:'', branch:'main', commitTemplate:'docs: update {path} via HarmonyMD'}
export function saveSettings(s: Settings): void
export function buildCommitMessage(tpl: string, path: string): string   // 替换 {path}
export function draftKey(repo: string, branch: string, path: string): string   // harmonymd:draft/{repo}/{branch}/{path}
export function saveDraft(k: string, content: string): void
export function loadDraft(k: string): string | null
export function clearDraft(k: string): void
export function saveBackup(repo: string, branch: string, path: string, content: string, ts: string): void   // harmonymd:backup/...，值 JSON {ts, content}
```

- [ ] **Step 1: 写失败测试**——默认值断言；`buildCommitMessage('docs: update {path} via HarmonyMD','a/b.md')` → `'docs: update a/b.md via HarmonyMD'`；draft 保存/读取/清除往返；backup 落盘结构含 ts+content
- [ ] **Step 2: FAIL → Step 3: 实现 → Step 4: PASS**
- [ ] **Step 5: Commit** `git commit -m "feat(harmonymd): 原型期设置与草稿/备份存储"`

### Task 5: EditorAdapter 接口 + 两个编辑器适配器

**Files:**
- Create: `harmonymd/src/editor/adapter.ts`、`harmonymd/src/editor/milkdown.ts`、`harmonymd/src/editor/vditor.ts`
- Modify: `harmonymd/package.json`（`npm i @milkdown/crepe @milkdown/kit vditor`）
- Test: 无 jsdom 单测（编辑器为重 DOM 组件，验证走 Task 6 探针；接口类型由 tsc 保证）

**Interfaces:**
- Produces（后续所有 UI 任务的依赖核心）:
```ts
export type EditorMode = 'read' | 'edit'
export interface EditorAdapter {
  mount(container: HTMLElement, markdown: string): Promise<void>
  getMarkdown(): string
  setMode(mode: EditorMode): void      // read：整体只读且任务列表勾选不可点；edit：可编辑可勾选
  onChange(cb: () => void): void
  insertAtCursor(md: string): void     // Task 12 图片用
  destroy(): void
}
export function createMilkdownAdapter(): EditorAdapter
export function createVditorAdapter(): EditorAdapter
```
- 实现要点（留给实现者发挥，但行为钉死）：read 态必须同时锁正文编辑与任务列表勾选；onChange 在用户输入（含勾选切换）后触发；`getMarkdown()` 输出前由适配器内部调用 `stripOpenAttributes`（open 不序列化红线）。Vditor 用 `ir` 模式；Milkdown 用 Crepe 预设，details 支持可先原样透传 HTML 节点，交互增强在探针后视结论加。

- [ ] **Step 1: 实现 adapter.ts + 两个适配器（npm i 依赖）**
- [ ] **Step 2: `npx tsc --noEmit` 无类型错误**
- [ ] **Step 3: Commit** `git commit -m "feat(harmonymd): EditorAdapter 接口与 Milkdown/Vditor 适配器"`

### Task 6: 探针页 + 运行探针 + 结论落地（人工 gate）

**Files:**
- Create: `harmonymd/probe.html`、`harmonymd/src/probe/main.ts`
- Modify: `harmonymd/src/editor/pick.ts`（新建，结论写入）

**Interfaces:**
- Produces: `export const chosenAdapter: 'milkdown' | 'vditor' = ...`（探针结论）

- [ ] **Step 1: 探针页**——文件选择框（用户选真实 md，无路径依赖）→ 左右两容器分别 mount 两个适配器 → 每侧「导出并 diff」按钮：`getMarkdown()` 与输入经 `normalizeEol + stripOpenAttributes` 后比较，相等显示"零漂移 ✅"，不等显示首个差异点前后各 50 字符 → 页面含判定规则清单
- [ ] **Step 2: 跑探针（人工，约半天）**——对 `nowcoder_data/output/RAG.md`（6024 行全文）：①阅读态点 summary 可展开/收起 ②编辑态改解析正文 ③导出 diff=0 ④全文连续输入 200 字无明显卡顿；再选 `nowcoder_data/output/ZooKeeper.md` 验证 `\(...\)` 公式导出后逐字保留
- [ ] **Step 3: 结论落地**——硬指标（diff=0、折叠交互）任一不满足者出局；双满足则默认 Milkdown（保真先例更强，spec §5.2）；双出局 → 在计划文件追加执行降级方案 Task 5b（原子块+源码面板）后再继续 Task 7
- [ ] **Step 4: 结论（含差异样例截图/文本）贴入本任务执行记录，写入 pick.ts**
- [ ] **Step 5: Commit** `git commit -m "chore(harmonymd): 探针结论落地 pick.ts"`

> **执行记录（2026-12-14，人工 gate 由 CDP 自动化探针替代，用户授权 agent-browser 驱动）**
> 样本与判定矩阵见 `.superpowers/sdd/2026-12-11-harmonymd-web-prototype/t6-retest-report.md`：
> - Milkdown：折叠① ❌（details 恒字面文本）、diff=0③ ❌、公式④ ❌（ZK 13/13 被改写）→ 出局
> - Vditor(ir)：合规完整块 折叠① ✅、diff=0③ ✅（908 码元逐位一致）、公式④ ✅（13/13 逐字）；
>   真实管线悬空 details 为空壳（147/147 无正文，源内容问题）；表格重排两库共有（「未编辑不回写」规避）
> - 混合结果既非「双满足默认 Milkdown」也非「双出局」→ 用户拍板（2026-12-14）：**chosenAdapter='vditor'**；
>   悬空 details 走管道改造（下方 Task 6b），**Task 5b 降级方案不触发**。

### Task 6b: 内容管道 details 块完整化（追加 2026-12-14，用户拍板「不放弃折叠，后续只调 md 内容」）

**Files:** nowcoder_data 管道生成器模板 + 存量 output/*.md 一次性迁移脚本（详见 `t7b-probe.md` 方案 B）

**背景:** nowcoder_data/output/*.md 的 details 区为悬空碎片（`<details>` 行/空行/正文/空行/`</details>` 行），CommonMark html block 止于空行 → details 永非完整元素 → Vditor ir 渲为空壳。方案 B：details 块完整化（块内禁空行、换行用 `<br>`），改造后 Vditor ir 原生渲染可折叠块且 html block 原样往返 diff=0 天然成立（compliant-details.md 已实证该形态）。

- [ ] 生成器模板修改（新产物合规）
- [ ] 存量迁移脚本 + 抽查（RAG.md / ZooKeeper.md 折叠恢复、公式逐字不破坏）
- 注：属内容管道侧，与 harmonymd 原型解耦；执行时点由用户定（可后置到 T12 后）

### Task 7: 应用壳——布局/设置面板/仓库树/打开文件/双态切换

**Files:**
- Create: `harmonymd/src/ui/settings.ts`、`harmonymd/src/ui/tree.ts`、`harmonymd/src/ui/toast.ts`
- Modify: `harmonymd/src/main.ts`（装配 + AppState）

**Interfaces:**
- Consumes: Task 3–6 全部（githubClient、settings、EditorAdapter、chosenAdapter）
- Produces: `main.ts` 内 `interface AppState { repo: string; branch: string; path: string; sha: string; loadedContent: string; dirty: boolean; mode: EditorMode }`（Task 9–12 依赖此状态与 `app` 单例引用）

- [ ] **Step 1: 布局**——`#sidebar`（树+目录）+ `#main`（工具栏+编辑容器）；工具栏：设置、阅读/编辑切换、推送到 GitHub（dirty 才可用）；常驻"原型模式：token 存于浏览器 localStorage"警示条
- [ ] **Step 2: 设置面板**——token/repo/branch/commitTemplate 四输入 + 保存（saveSettings）；首次未配置 token 时主区显示引导
- [ ] **Step 3: 仓库树**——`listTree` → 仅 `.md` 排序渲染；点击项 `getFileRaw` → `adapter.mount`（read 态）→ 记录 `{path, sha, loadedContent}`；切换文件先 `destroy()` 旧实例
- [ ] **Step 4: 双态切换**——工具栏开关 → `setMode('read'|'edit')`；edit 态才允许产生 dirty
- [ ] **Step 5: 手动验收**——`npm dev` 后：配 PAT → 选真实私有仓库 → 树出现 md 列表 → 打开 RAG.md 阅读态：折叠可展开、点选项勾选**不变** → 切编辑态：勾选可变且 dirty 标记出现
- [ ] **Step 6: Commit** `git commit -m "feat(harmonymd): 应用壳（树/设置/双态/打开文件）"`

### Task 8: 题目目录（TOC）与锚点跳转

**Files:**
- Create: `harmonymd/src/ui/toc.ts`；Modify: `src/main.ts`（挂载）

**Interfaces:**
- Consumes: `findDetailsBlocks`（跳过块内行）、`AppState`
- Produces: `renderToc(markdown: string, jump: (headingText: string) => void)`——扫描 `###` 标题行（位于 details 块外的行）生成列表

- [ ] **Step 1: 实现**——跳转 = 在编辑器 DOM 中找 `textContent` 含标题文本的 `h3` → `scrollIntoView({block:'start'})`
- [ ] **Step 2: 手动验收**——打开真实 RAG.md，目录列出全部"第 N 题"，点击"第 50 题"滚动到位且高亮目标标题
- [ ] **Step 3: Commit** `git commit -m "feat(harmonymd): 题目目录与锚点跳转"`

### Task 9: 草稿自动保存与恢复

**Files:**
- Modify: `harmonymd/src/main.ts`

**Interfaces:**
- Consumes: `debounce`、`saveDraft/loadDraft/clearDraft/draftKey`、`adapter.onChange`

- [ ] **Step 1: 实现**——edit 态 onChange → `debounce(() => saveDraft(draftKey(...), getMarkdown()), 800)`；打开文件时若 `loadDraft` 非空且 ≠ loadedContent → 顶部横幅「检测到未推送草稿」+ 两按钮：继续草稿（用草稿内容重建编辑器）/ 用远端（clearDraft 保持远端内容）；推送成功后 clearDraft（Task 10 接线）
- [ ] **Step 2: 手动验收**——编辑若干字 → 刷新页面 → 横幅出现 → "继续草稿"后内容恢复
- [ ] **Step 3: Commit** `git commit -m "feat(harmonymd): 草稿自动保存与恢复横幅"`

### Task 10: 一键回推 + 变更摘要

**Files:**
- Modify: `harmonymd/src/main.ts`、`src/ui/toast.ts`

**Interfaces:**
- Consumes: `putFile`、`buildCommitMessage(loadSettings().commitTemplate, path)`、`countLineChanges(normalizeEol(loadedContent), normalizeEol(current))`、`AppState.sha`

- [ ] **Step 1: 实现**——推送 = `putFile(repo, path, getMarkdown(), sha, message, branch)` → toast「已推送：+A −B 行」→ `clearDraft`、`dirty=false`、`loadedContent/sha` 更新为刚推内容与返回 sha；失败 toast 错误并保留草稿
- [ ] **Step 2: 手动验收（先沙盒仓库！）**——在测试仓库上：改 2 行推送 → GitHub 网页看到 commit 且 diff 仅 2 行（无全文件噪声 = CRLF 红线过）
- [ ] **Step 3: Commit** `git commit -m "feat(harmonymd): 一键回推与变更摘要"`

### Task 11: 冲突兜底（TDD）+ 横幅接线

**Files:**
- Modify: `harmonymd/src/api/github.ts`（无改动，仅消费）、`harmonymd/src/main.ts`
- Create: `harmonymd/tests/conflict.spec.ts`

**Interfaces:**
- Consumes: `ConflictError`、`getFileRaw`、`saveBackup`、`putFile`

- [ ] **Step 1: 写失败测试（mock fetch 序列：PUT 409 → GET raw → PUT 200）**——断言：①备份先于第二次 PUT 写入 localStorage（saveBackup 被以远端新内容+isoTs 调用）②第二次 PUT 的 sha == 远端新 sha、content == 本地内容 ③横幅文案函数返回含"已覆盖/备份"字样
- [ ] **Step 2: FAIL → Step 3: 实现 handleConflict 流程（spec §5.3 顺序）→ Step 4: PASS**
- [ ] **Step 5: 手动验收**——GitHub 网页手改已打开文件 → App 内再推送 → 横幅出现、远端旧版本可在 localStorage 备份中找到、本地内容获胜
- [ ] **Step 6: Commit** `git commit -m "feat(harmonymd): 冲突兜底（备份+新sha覆盖+横幅）"`

### Task 12: 图片上传入库

**Files:**
- Modify: `harmonymd/src/main.ts`、`harmonymd/src/api/github.ts`（加二进制助手）

**Interfaces:**
- Consumes: `adapter.insertAtCursor`、`putFile`（sha 置空 = 新建）、`Settings.repo/branch`
- Produces: `export function arrayBufferToBase64(buf: ArrayBuffer): string`

- [ ] **Step 1: 实现**——编辑容器 paste/drop 捕获 image 文件 → 文件名 `${Date.now()}-${原始名净化}` → `putFile(repo, dirOf(path)/assets/名, arrayBufferToBase64 内容, '', 'docs: add image via HarmonyMD', branch)` → `insertAtCursor('![](assets/' + 名 + ')')`
- [ ] **Step 2: 手动验收**——沙盒仓库：粘贴截图 → 推送 → GitHub 网页上图片相对路径渲染成功
- [ ] **Step 3: Commit** `git commit -m "feat(harmonymd): 图片粘贴上传入库"`

### Task 13: Phase 1+2 端到端验收（真实仓库）

**Files:** 无新文件（验收记录追加到本计划文件末尾）

- [ ] **Step 1: 阅读验收**——真实仓库打开 RAG.md 全文：目录跳题、折叠展开、勾选只读、渲染（表格/代码高亮/行内代码）
- [ ] **Step 2: 公式透传验收**——打开 ZooKeeper.md → 不作任何编辑 → 推送 → GitHub 网页 diff 显示无变更
- [ ] **Step 3: 回写保真验收**——编辑 RAG.md 某题解析正文（加一行）→ 推送 → **GitHub 网页 diff 仅该一行；折叠块在网页上可展开且内部格式完好**（spec F1/F5）
- [ ] **Step 4: 韧性验收**——断网（devtools offline）编辑若干字 → 刷新 → 草稿恢复；恢复网络重推成功
- [ ] **Step 5: 性能验收**——RAG.md 全文打开 < 3s、连续输入无卡顿（不达标则记录，优化属 Phase 4）
- [ ] **Step 6: 验收记录 Commit** `git commit -m "test(harmonymd): Phase 1+2 端到端验收记录"`
