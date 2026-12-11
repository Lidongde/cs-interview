# HarmonyMD（暂名）：鸿蒙平板 Markdown 工作台 · 设计文档

- 日期：2026-12-11
- 状态：v1 待用户批准（builder check 已完成并回填：真机 NEXT / 账号已实名 / 公式透传 / 有稳定代理）
- 撰写：lead（AI 结对）基于与用户的需求对话整理
- 基准测试文档：`nowcoder_data/output/RAG.md`（见附录 A）

## 1. 一句话与动机

华为平板（HarmonyOS NEXT / 5+）上的 Typora 式 Markdown 应用，直连 GitHub 仓库：打开仓库文档即所见即所得阅读/编辑，改完**一键自动 commit+push 回原分支**。核心价值 = **Typora 手感 + GitHub 双向 + 平板大屏**。

动机：用户的主要资料是自建 GitHub 仓库中的 markdown 文档，其中大量是"互动练习卷"型文档（典型如 `nowcoder_data/output/RAG.md`：191 道单选题、任务列表选项、`<details>` 折叠答案解析、6024 行 / 231 KB）。现有工具链（PC Typora + git）在平板上断裂：平板端既无 Typora 类所见即所得编辑器，也无顺手的 GitHub 文档读写工具。

## 2. 用户已拍板的决定（需求基线）

1. Typora 式 WYSIWYG（编辑态≈渲染态）是体验基准
2. GitHub 仓库读写都要；写 = 点一下自动 commit+push 回原分支
3. 不做完整 git 流程（选分支、PR、diff 审阅、冲突合并）——明确排除
4. MVP 个人自用；上架（签名、合规、应用市场）属后续阶段，不进 MVP
5. 技术选型由 AI 按最优路线定（用户零 App 开发经验）
6. 必须支持"折叠块"类格式（RAG.md 的 `<details>`）的阅读、编辑与回写保真（对话中追加的硬需求）

## 3. 目标 / 非目标 / 反目标

### 3.1 MVP 目标（按优先级）

- **G1 完整闭环**：PAT 登录 → 仓库/目录树浏览 → 打开 .md → WYSIWYG 阅读编辑 → 一键回推原分支
- **G2 折叠块一等公民**：`<details>/<summary>` 三明治结构的解析、渲染、编辑、逐字保真回写；`open` 展开状态不写盘
- **G3 GFM 常用集**：任务列表（阅读态勾选只读防误触，编辑态可勾选并随文件保存）、表格、代码块高亮、行内代码、引用、图片插入（本地上传入库）、目录锚点跳转、大纲面板
- **G4 平板体验**：lg 断点（≥840vp）左树/大纲 + 右编辑双栏；横竖屏；软键盘与手写笔输入可用
- **G5 安全与韧性**：token 存关键资产存储；断网草稿不丢字；冲突时"本地优先覆盖 + 远端版本自动备份到本地 + 横幅提示"
- **G6 长文档可用**：以 RAG.md（6024 行）为基准，打开流畅、打字无可感延迟

### 3.2 非目标（MVP 明确不做）

- N1 多分支操作、PR、diff 审阅、三方合并、git 历史图
- N2 **练习模式**（题目结构化交互卡片、本地进度数据库）——Phase 5 候选，默认不进 MVP（待用户确认后才启动设计）
- N3 上架与合规（签名分发、隐私政策、账号体系）
- N4 多用户/协同编辑
- N5 非 markdown 文件编辑（图片仅上传入库；其他类型仅列出不可编辑）
- N6 RAG.md 头部 `<span id>` 互动计数器的激活（无 script，纯静态；保持原样不动）
- N7 **LaTeX 公式渲染**（KaTeX/MathJax）——MVP 不渲染，阅读态显示公式源码原文（透传保证见 C5 红线）；Phase 5 候选。已核验题库确有公式：`ZooKeeper.md`、`操作系统-02.md`（`\(...\)` 行内式，多在折叠解析内）
- N8 **新建/删除/重命名 md 文件**——MVP 明确不做（内容由 PC 生成、平板消费），Phase 5 再评估

### 3.3 反目标（出现即算失败）

- F1 回写导致 markdown 格式漂移（缩进/列表符号/转义变化；折叠块内 markdown 正文被吞或被 HTML 转义）
- F2 任何编辑内容丢失（断网/崩溃/推送失败场景）
- F3 token 明文落盘或进入 Web 层
- F4 RAG.md 打开/编辑卡顿到不可用
- F5 回推后 GitHub 网页上折叠块失效

## 4. 约束

- **C1 平台**：HarmonyOS NEXT（HarmonyOS 5+）平板；ArkTS/ArkUI 原生壳；DevEco Studio；真机调试用免费自动签名。环境事实（2026-12-11 用户确认）：**已有 HarmonyOS 5（NEXT）平板真机，开发者账号已实名**——Phase 0 可真机起步
- **C2 开发者**：零 App 开发经验、前端/TS 基础待补，AI 结对开发，业余时间投入；Phase 0–2 全程无需鸿蒙知识（纯 Web 即可推进）
- **C3 网络**：中国大陆访问 GitHub API 不稳定。环境事实（用户确认）：**已有稳定且基本常开的代理**——按"HTTP 代理配置项 + 请求重试 + 草稿兜底"设计即可，无需镜像/中转兜底方案；代理断开时给出连接失败提示
- **C4 成本**：全链路免费（DevEco Studio、调试证书、GitHub API、开源编辑器）
- **C5 设计不变量（红线）**：
  - Markdown 字符串是唯一数据源；编辑器内部状态 ↔ md 字符串无损互转
  - `<details>` 必须按**三明治结构**解析与序列化（开标签块 / 空行 / markdown 正文 / 空行 / 闭标签块），`open` 属性永不序列化
  - LaTeX 公式原文（`\(...\)` 等写法）打开→保存**逐字透传**：不渲染、不转义、不重排（见 N7）
  - GitHub token 只存原生侧关键资产存储（Asset Store Kit），永不进 Web 层
  - 所有 GitHub HTTP 请求在原生侧执行，Web 层一律经 JSBridge 取数

## 5. 技术方案（已定部分；标注〔我的选择〕为 AI 决定，用户可否决）

### 5.1 总体架构：ArkTS 原生壳 + ArkWeb 内嵌 Web 编辑器

选型理由：WYSIWYG 编辑器是全项目最难点，现成最优实现全在 Web 生态（Typora 本身即 Web 技术）；纯 ArkTS 自研不可控；Flutter/RNOH 在鸿蒙上引擎可用但三方插件适配是"最后一公里"痛点（缺 OHOS 原生实现、包能装功能静默失效），单人项目排除；混合路线让壳只承担 20% 的简单工作。

- **原生壳职责**：ArkWeb 容器、JSBridge、PAT 安全存储、GitHub HTTP、草稿沙箱、设置页（代理 / commit message 模板 / 仓库收藏 / 主题）、断点布局（Navigation 分栏）
- **Web 层职责**：编辑器、markdown 渲染、目录/大纲 UI、与桥的数据交换
- **桥**：H5→原生 `javaScriptProxy` 注入对象（如 `harmonyBridge.getRepoTree / getFile / putFile / saveDraft / toast`）；原生→H5 `runJavaScript` 事件派发
- Web 资源打包进 rawfile 加载；注册桥遵循"空 src → 注册 → loadUrl"时机或直接用 `javaScriptProxy` 属性（规避 onPageEnd 注册失效坑，见 5.5）

### 5.2 编辑器（Phase 1 探针二选一）

- **候选 A：Milkdown**（ProseMirror + remark，markdown-first；Crepe 预设包快速起步，`getMarkdown()` / `setReadonly()` 一行调用）。折叠块走**自定义 node view**（ProseMirror 官方 fold 示例技术）；社区已有先例：knowledge-hub 项目用 Milkdown 7.22.2 实现 `<details>/<summary>` 端到端管道（子集解析器 + 原生 disclosure + **逐字回写保真** + open 状态持久化）
- **候选 B：Vditor IR 模式**（MIT，TypeScript，中文文档齐全；IR=官方定位"即时渲染（类似 Typora）"；大纲内置）。阅读态（预览 / Lute 引擎）details 预计可用；**IR 编辑态对 HTML 折叠块的支持与三明治保真无确定性证据，必须探针实测**
- **探针实验**（Phase 1 第一个任务，半天）：载入完整 RAG.md，实测 ①折叠交互手感 ②编辑解析正文→导出 md→与原文 diff（必须零漂移）③整卷打字延迟；另用含公式的 `ZooKeeper.md` / `操作系统-02.md` 验证**公式原文透传**。胜者进 MVP
- **降级方案**（两家都不达标时）：折叠块编辑态降级为"原子块 + 弹出源码编辑面板"（保真红线仍满足，编辑体验降级）
- 注意：`@xz-summer/milkdown-container` 有 details 容器插件，但其存储语法是自定义 `details[标题]` 指令，**不可用作存储格式**（破坏 GitHub 兼容），仅借鉴其折叠 UI 交互实现

### 5.3 GitHub 集成

- **授权**：fine-grained PAT；Repository access 勾选具体仓库；Permissions 仅 `Contents: Read and write` + `Metadata: Read-only`（自动附带）；90 天过期，App 内支持换新。PAT 存 Asset Store Kit
- **API 清单**：
  - 全树：`GET /repos/{owner}/{repo}/git/trees/{branch}?recursive=1`（本地缓存，进入仓库时刷新）
  - 读文件：`GET /repos/{owner}/{repo}/contents/{path}`；`Accept: application/vnd.github.raw` 直取原文
  - 回写：`PUT /repos/{owner}/{repo}/contents/{path}`，body `{message, content(base64), sha, branch}`；默认 commit message `docs: update <path> via HarmonyMD`（设置页可改模板）〔我的选择〕
  - 图片：插入时 PUT 到文档同目录 `assets/`（可配置），以相对路径写入 md
- **冲突处理**（PUT 返回 409 或 422 "sha does not match"）：重读远端 → 本地无新改动则带新 sha 重试一次 → 仍有冲突则**本地优先覆盖**（用新 sha PUT），覆盖前把远端版本备份到应用沙箱（带时间戳文件名）并顶部横幅提示〔我的选择：个人 MVP 不做三方合并〕
- 限流：认证后 5000 次/小时，失败指数退避；>1MB 文件切 raw 媒体类型（Blobs API 兜底，MVP 后置）

### 5.4 离线与草稿

编辑 debounce 落沙箱草稿（key = repo + branch + path）；打开文件时若存在未推送草稿，提示"继续草稿 / 放弃草稿用远端"；推送成功清草稿，失败保留可重推。

### 5.5 平板大屏适配与 ArkWeb 坑清单

- 断点按**窗口宽度**（非机型）：sm [320,600) 单栏+抽屉；md [600,840) 双栏候选；lg [840,1440) **左树右文双栏**；xl ≥1440。MatePad 横屏全屏 1137×711vp 落 lg。官方建议 600vp 起分栏、840vp 起侧边导航；`module.json5` deviceTypes 含 `tablet`
- 必测项：横竖屏、分屏/悬浮窗、窗口缩放时状态不丢失
- **ArkWeb 已知坑（Phase 3 checklist，逐项验收）**：
  1. 本地 H5 资源跨域默认被禁——需配置允许跨域路径白名单
  2. `registerJavaScriptProxy` 在 `onPageEnd` 里注册失效（页面脚本已跑完，H5 拿到 undefined）——用"空 src → 注册 → loadUrl"或 `javaScriptProxy` 属性
  3. `module.json5` 必须声明网络权限
  4. ArkWeb UA 含 OpenHarmony 关键字，必要时 `setCustomUserAgent` 兼容
  5. 软键盘遮挡、中文输入法合成事件——真机专项测试

### 5.6 阅读/编辑双态与推送交互（设计者拍板，用户可否决）

- 文档打开默认**阅读态**：任务列表勾选只读不可点（防止读卷时误改答案键 `[x]`），折叠/滚动/锚点跳转正常
- 顶部"编辑"开关进入**编辑态**：勾选可改、正文可编辑；改完仍按需求基线第 2 条**一键直推**
- 推送完成后展示变更摘要提示（文件 + 增删行数），不阻断流程、不强制二次确认
- G3 的"任务列表可勾选保存"仅在编辑态生效

## 6. 路线图（阶段 + 验收标准）

| 阶段 | 内容 | 验收 | 预估 |
|---|---|---|---|
| Phase 0 | 华为开发者账号实名 + DevEco Studio + 自动签名真机 HelloWorld | 平板跑起 HelloWorld（真机已备、账号已实名，无前置阻塞） | 0.5 天 |
| Phase 1 | Web 原型·阅读（纯桌面浏览器）：折叠块探针 0.5 天 → 编辑器集成 → GitHub 只读（树+文件+渲染）→ 目录/大纲导航 | 浏览器打开真实 RAG.md：目录跳题、展开折叠、渲染正确（公式透传）；整卷打字流畅 | 1.5–2 周 |
| Phase 2 | Web 原型·回写：一键回推 + 冲突兜底 + 图片上传 | 改字回推 GitHub 见 commit；编辑折叠解析正文后回推，**GitHub 网页 diff 零格式漂移且折叠交互完好** | 1 周 |
| Phase 3 | 鸿蒙壳：ArkTS 工程 + ArkWeb + JSBridge + PAT 安全存储 + 原生侧 HTTP | 真机全闭环；断网草稿不丢字；token 安全存储；ArkWeb 坑清单逐项过 | 1–2 周 |
| Phase 4 | 平板打磨：lg 双栏、横竖屏、手写笔、暗色主题、设置完善 | 断点切换/分屏/旋转状态不丢；RAG.md 性能达标 | 1 周 |
| Phase 5 | 增强（按需另启设计）：练习模式（待用户确认）、公式渲染（KaTeX）、全文搜索、多仓库管理、新建文件、上架准备 | — | 持续 |

## 7. 风险清单

- R1 折叠块编辑态体验/保真不达标 → 探针前置暴露；降级"原子块+源码面板"方案
- R2 长文档性能 → 探针实测 RAG.md；Phase 4 优化窗口（虚拟化/分段加载）
- R3 GitHub 国内网络不稳 → 代理配置 + 重试 + 草稿兜底（用户已有稳定常开代理，风险降级）
- R4 ArkWeb 平台坑 → 5.5 清单逐项验收
- R5 IME/软键盘/手写笔在 WebView 的边角行为 → 真机专项测试
- R6 学习曲线 → AI 结对抵消；Phase 0–2 零鸿蒙知识

## 8. 留给 builder 自行决定（文档不再规定）

- Milkdown/Vditor 具体版本与插件清单、前端构建工具（如 Vite）与工程结构
- JSBridge 消息 schema 与错误码、草稿文件命名与清理策略
- UI 视觉细节（间距/图标/色板/暗色主题）
- 探针实验具体用例集与 diff 工具选型

## 附录 A：RAG.md 格式档案（基准测试文档）

- 路径：`nowcoder_data/output/RAG.md`；6024 行；236,906 字节（≈231 KB）；191 题；**191 个 `<details>` 块**（grep 统计 573 处 = 191×3 行标签）
- 每题结构：`<a id="q-RAG-N"></a>` 锚点 → `### 第 N 题 [单选]` → blockquote 元数据（标签/类型）→ 题干 → 任务列表选项（**注意：正确答案在源文件中已 `[x]` 勾选**）→ "**我的回答**：" + 下划线填充行 → `<details>` / `<summary>💡 点击查看答案与解析</summary>` / markdown 正文 / `</details>` → `---` 分隔
- **关键机制**：折叠块是三明治结构——CommonMark 规则下 `<details>` 开标签块止于空行，正文作为正常 markdown 解析，`</details>` 是独立 HTML 块。这是 GitHub 能正确渲染折叠+内部格式的原因，也是编辑器"打开→保存"保真的难点（naive 实现将整块当原始 HTML 吞掉会毁掉正文格式）
- 折叠正文含完整 markdown：粗体、列表、行内代码、甚至 `---` 分隔线（最复杂样例见第 55 题解析，1852–1877 行）
- 头部进度表含 3 个内联 HTML 计数器（`<span id="done-count">0</span>` 等）：全文件无 `<script>`，纯 markdown 下为静态死文本；原设计依赖外部 HTML 壳 + localStorage，本应用不做激活（见 N6）
- RAG.md 本身无公式/Mermaid/脚注；公式存在于其他卷（ZooKeeper.md、操作系统-02.md，见 N7）

## 附录 B：外部参考

- 鸿蒙生态时间线与现状：https://developer.huawei.com/consumer/cn/blog/topic/03228656323473563 、https://developer.huawei.com/consumer/cn/forum/topic/0207232369201004015
- ArkWeb 混合开发实战（JSBridge 全链路）：https://developer.huawei.com/consumer/cn/forum/topic/0208223551483218890
- ArkWeb UA/本地跨域/网络权限排查：https://developer.huawei.com/consumer/cn/forum/topic/0202219182619982041
- registerJavaScriptProxy 时机坑：https://developer.huawei.com.cn/consumer/cn/forum/topic/0208225282288937244
- 跨平台框架鸿蒙"最后一公里"痛点：https://developer.huawei.com/consumer/cn/forum/topic/0207227226149378067 、白皮书 https://atomgit.com/OpenHarmony-CrossPlatformFramework/community/tree/main/guides
- 断点与"一多"规范：https://developer.huawei.com/consumer/cn/blog/topic/03224162380500410
- 手机/平板适配四步法：https://developer.huawei.com.cn/consumer/cn/forum/topic/0201222690855623509
- GitHub PAT 管理（fine-grained）：https://docs.github.com/zh/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
- Milkdown 文档：https://milkdown.dev/docs/guide/getting-started
- Vditor：https://github.com/vvhh2002/vditor 、https://b3log.org/vditor
- `<details>` 端到端先例（knowledge-hub，Milkdown 7.22.2）：https://github.com/mike840609/knowledge-hub/blob/afcd6632df31d6c5c48c66fe2edb4da0243fcf74/docs/superpowers/plans/2026-10-14-toggle-details.md
- ProseMirror 折叠节点官方示例：https://prosemirror.net/examples/fold/
- milkdown-container（仅借鉴折叠 UI，勿用其存储语法）：https://www.npmjs.com/package/@xz-summer/milkdown-container
