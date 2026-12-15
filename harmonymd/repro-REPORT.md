# HarmonyMD 读态性能诊断报告（perf-diag）

诊断日期：2026-12-15。复现页：`repro.html` + `src/repro/main.ts`（诊断专用，构建期 ?raw 内联 Linux-01.md 全文 295,772B/7,698 行，无运行时 fetch、无 token 依赖）。
采集环境：本机 Windows（8C/16GB），agent-browser 驱动 Chromium 158（UA 为 HeadlessChrome；真窗口 Chrome 未验证，滚动卡死项需人工复核）。原始数据同步存于页面 `window.__REPRO__`（dev server http://localhost:5173/repro.html）。

## ① 挂载计时 + 滚动 longtask 对比

| 场景 | wall 总耗时 | 至「可交互」(settle+2rAF) | longtask | 备注 |
|---|---|---|---|---|
| ir 读态挂载（冷，含 unpkg lute 3.57MB 首载） | 5,709.6ms | 7,592.3ms | 0–2 个 / 共 4,157ms / 最长 **3,324ms** | 挂载尾段存在 2.9–3.3s 单块主线程阻塞（lute wasm 编译 + ir 全文渲染） |
| ir 读态重挂（lute 已缓存，暖） | 3,506–3,549ms | 3,549–3,692ms | 最长 2,866–3,324ms | 暖挂载仍有秒级长任务 |
| preview 静态渲染（Vditor.preview 静态方法） | 1,889–2,129ms | 1,984–2,129ms | 1 个 / 69–**76ms** | DOM 4,527 节点 |
| 空白对照 | 39ms | — | 0 | 框架开销基线 |
| 滚动压测 20×50ms（ir / preview） | — | — | **0 / 0** | scrollTop 步进 + WheelEvent |
| rAF 连续滚动 3s（ir / preview） | — | — | **0 / 0** | |
| 紧循环 300 步 scrollTop+=80（ir） | 1ms 完成 | — | 0 | 事件风暴压测 |

DOM 规模：ir 11,183 节点 / scrollHeight 102,165px；preview 4,527 节点 / 55,454px。

**滚动卡死结论：合成滚动（3 种方式 × 双模式）在本机 Chromium 上均零 longtask，未复现「页面无响应」。** vditor dist 无 wheel/mousemove handler，scroll 监听仅面板定位（轻）。真窗口 Chrome + 真实滚动条拖动未验证 → **需人工复核**，步骤：

1. 开 http://localhost:5173/repro.html，点「① ir 挂载全文」，等报告出现；
2. 用鼠标真实拖拽左侧帧滚动条反复上下 10 秒，观察是否弹「页面无响应」；
3. 点「② preview 静态渲染全文」，同样拖右侧帧对比；
4. 若复现，开 DevTools → Performance 录制拖动过程，看 Main 线程长任务；若仅左侧（ir）复现 → 卡死为 ir 特有，preview 替代即顺带消除；若两侧都复现 → 环境因素（GPU/扩展/驱动）。

## ② preview 五项行为核对（合成样本 + Linux-01 实文双验证）

1. **标题锚点**：md2html 无条件 SetHeadingID(true)，h1–h6 全带 id（中文 kebab 化，样例 `<h1 id="标题一-Alpha">`）；Linux-01 渲染出的 101 个标题元素 100% 带 id。**无需自补 DOM walk**。注意：源文件 207 个标题只有 101 个成为标题元素——其余位于 `<details>` 裸 HTML 块内未被 markdown 化（ir 同样如此，故现状 TOC 的 207 项与 DOM 锚点本就不对齐，非 preview 引入的回归）。
2. **`<details>` 折叠**：原生 HTMLDetailsElement，click summary 可开合（合成样本 1/1，实文 98/98 全翻转）。
3. **任务列表**：checkbox 全部 disabled（合成样本 2/2，实文 390/390），click 0 个可翻转，预览态不可点符合预期。
4. **行内公式 `\(x\)`**：Lute 将其转为 `<span class="language-math">x^2…</span>`（`\(` 原文不保留），KaTeX 默认未渲染成 `.katex`（0 个）。**更重要的实测坑**：本文件含 shell 语法 `$!`，KaTeX 把 `$...$` 当公式解析并抛错，错误文本 `KaTeX parse error: Can't use function '$' in math mode` 直接落入 DOM —— **ir 与 preview 两态都有**。凡含 `$` 的计算机文档都可能踩中，切换渲染方案时需显式收紧 math 选项（如 `inlineMath` 关闭 `$..$`）。
5. **代码高亮**：`Vditor.preview(el, md, {})` 默认管线**不跑 highlightRender**（`pre>code.language-js` 有、`span.hljs-*` 0 个）；现状 ir 的着色来自 ir 渲染管线。切 preview 必须显式传 highlight 选项并引入样式。

**preview 换代最大风险**：visible text 实测 ir 154,929 chars vs preview 61,009 chars（39%）——preview 把约 94K chars 正文卷进 98 个闭合 `<details>` 元素内（innerHTML 132,766，默认收起不可见），ir 则平铺展开。直接切 preview 会**视觉上丢失大量正文**，必须先做 details 感知预处理（展开/补 summary/改写为 ir 同构）。

## ③ 树分层可行性（一句话）

`listTree` 走 `git/trees?recursive=1`，entries 的 `path` 即全路径（src/api/github.ts:263–274，truncated=true 已显式报错）→ **纯前端按 `/` 分组即可，无需改 API**。

## ④ getFileRaw 结论

src/api/github.ts:287–305 已显式带 `Accept: application/vnd.github.raw`（:292），**主路径 = 原文直传，不走 base64**；仅当服务端不按 raw 协商才回退 JSON 信封 base64 解码（decodeBase64Utf8，:98）。500KB 文件无明显传输低效；唯一小瑕疵是 ETag 提不出 sha 时会补发一次元数据请求（:311–315），正常 ETag 不触发。**加载慢主因不在网络层，在挂载渲染层（ir）+ 3.57MB lute 首载。**

## ⑤ 修复方向建议（只列方向与风险，未实现）

| 方向 | 收益 | 风险点 |
|---|---|---|
| 读态静态 preview 替代 ir | mount 2.0s/76ms longtask（vs 3.5–5.7s/3.3s） | ① details 卷入正文需预处理；② highlight 需显式选项；③ `$`-shell 触发 KaTeX 错误文本，需收紧 math 选项；④ TOC 锚点仅 101/207 对齐（存量问题） |
| 编辑态按需挂载 ir | 秒级长任务只在真正编辑时付出一次 | 实现小，风险低（首次 ir mount 仍 2.9–3.3s 阻塞，可接受或拆块） |
| 分层折叠目录 | 纯前端 path 分组 | 无实质风险；注意 truncated 树已被 github.ts 显式拦截 |
| raw URL 改造 | — | **现状已是 raw，无需改** |
| lute 本地化（cdn 选项指向本地静态拷贝） | 消除 unpkg 3.57MB 首载（冷挂载差 ≈2.2s） | node_modules/vditor/dist/js/lute/lute.min.js 本地已有，拷入 public/ 或 vite 静态服务即可 |
| 滚动卡死 | 待人工复核定位 | 合成滚动不复现；主嫌疑 = ir 11K 节点可编辑树规模 × 用户环境因素（GPU/扩展/真窗口合成路径） |

## 附：本诊断产生的文件（保留，勿混入生产路径）

- `harmonymd/repro.html`（诊断入口，多页 vite）
- `harmonymd/src/repro/main.ts` + `harmonymd/src/repro/raw.d.ts`（诊断代码，命名隔离）
- lute/CDN 数据：vditor@4.0.1，dist/js/lute/lute.min.js = 3.57MB；Vditor.preview/md2html 的 options 不可传 undefined（内部直读 options.cdn）
