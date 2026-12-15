# HarmonyMD VSCode 风格界面改造规格

日期：2026-12-15
状态：已定稿（用户裁决：UI 直接重做，风格参考 VSCode；左侧窗口可左右拉伸、可收起/显示）

---

## 1. 背景与目标

现状问题：应用界面是「浅色后台管理页」风格——顶部黄条提示、左侧固定 280px 面板、右上角一排按钮、浅灰白配色。用户评价「太丑」，要求参考 VSCode 重做。

目标：
1. 视觉与结构对齐 VSCode（Light+ 浅色主题，2026-12-15 用户裁决「浅色主题即可」）：活动栏、侧栏、标签栏、状态栏、浅色正文。
2. 左侧面板可**左右拉伸**（拖拽调宽）与**收起/显示**（一键切换），宽度与折叠状态本地持久化。
3. 现有全部功能零回归（打开/编辑/保存/草稿/冲突/推送/图片上传/目录跳转/折叠块展开）。

非目标（本次不做）：主题切换器（只做浅色一套）、多标签页并行、引入 UI 框架或图标字体依赖、移动端窄屏专项布局（平板横屏为主场景）。

---

## 2. 设计语言（VSCode Light+ 色板与度量）

```css
--md-bg-editor: #ffffff;      /* 编辑区底色 */
--md-bg-side:   #f8f8f8;      /* 标题栏 / 活动栏底色 */
--md-bg-sidebar:#f3f3f3;      /* 侧栏底色 */
--md-border:    #e5e5e5;      /* 面板分隔线 */
--md-border-strong: #cecece;  /* 输入框边框 */
--md-text:      #3b3b3b;      /* 主文本 */
--md-text-muted:#6f6f6f;      /* 次要文本 */
--md-text-strong:#1f1f1f;     /* 标题 */
--md-accent:    #0090f1;      /* 焦点/激活蓝条 */
--md-accent-strong:#007acc;   /* 按钮 / 状态栏 / 徽标蓝 */
--md-hover:     #e8e8e8;      /* 行悬停 */
--md-active:    #e4e6f1;      /* 选中行 */
--md-input-bg:  #ffffff;
--md-status-bg: #007acc;      /* 状态栏蓝 */
--md-warn:      #bf8803;
--md-error:     #cd3131;
--md-success:   #388a34;
--md-code-bg:   #f5f5f5;
```

度量：标题栏 35px、活动栏宽 48px、标签栏 35px、状态栏 22px、侧栏默认宽 280px、最小 220px、最大 640px（且不超过视口 60%）。

字体：UI 用 `system-ui, "Segoe UI", "Microsoft YaHei"`；正文同族 15px/1.75；代码 `Cascadia Code, Consolas, "JetBrains Mono", monospace`。

---

## 3. 布局结构

```
┌──────────────────────────────────────────────────────────────┐
│ 标题栏 35px  ☰ HarmonyMD │ 仓库 owner/repo @ main │   [设置?]  │
├────┬───────────────┬──────────────────────────────────────┤
│活动 │ 侧栏（可拉伸）  │ 标签栏 35px  Linux-01.md ● │[编辑][推] │
│栏  │ ┌───────────┐ ├──────────────────────────────────────┤
│48px│ │资源管理器/ │ │                                      │
│ 📄 │ │大纲        │ │        正文（浅色 Markdown）           │
│ ☰ │ │           │ │                                      │
│    │ │  树/目录  │ │                                      │
│    │ └───────────┘ │                                      │
│ ⚙  │               │                                      │
├────┴───────────────┴──────────────────────────────────────┤
│ 状态栏 22px  owner/repo/path @ main        阅读 · 已保存 · 渲染中 │
└──────────────────────────────────────────────────────────────┘
```

DOM 约定（在 index.html 静态骨架 + main.ts 动态区上改造）：

```html
<div class="harmonymd-root">
  <div class="harmonymd-titlebar">
    <span class="harmonymd-titlebar-brand">HarmonyMD</span>
    <span class="harmonymd-titlebar-context" id="harmonymd-repo-context"></span>
    <div class="harmonymd-titlebar-actions">…</div>
  </div>
  <div class="harmonymd-banner">…原型模式提示…</div>
  <div class="harmonymd-layout">
    <nav class="harmonymd-activitybar" id="harmonymd-activitybar">
      <button class="harmonymd-activity-btn is-active" data-view="explorer" title="资源管理器">📄</button>
      <button class="harmonymd-activity-btn" data-view="outline" title="大纲">☰</button>
      <button class="harmonymd-activity-btn harmonymd-activity-settings" id="harmonymd-btn-settings" title="设置">⚙</button>
    </nav>
    <aside class="harmonymd-sidebar" id="harmonymd-sidebar">
      <div class="harmonymd-sidebar-head">…视图标题 + meta…</div>
      <div class="harmonymd-sidebar-body">
        <section class="harmonymd-view harmonymd-view-explorer">…文件树…</section>
        <section class="harmonymd-view harmonymd-view-outline">…目录…</section>
      </div>
      <div class="harmonymd-sidebar-resizer" id="harmonymd-sidebar-resizer" role="separator"
           aria-orientation="vertical" tabindex="0" aria-label="调整侧栏宽度"></div>
    </aside>
    <main class="harmonymd-main">
      <div class="harmonymd-tabs" id="harmonymd-tabs">…</div>
      <div class="harmonymd-toolbar" id="harmonymd-toolbar">…</div>
      <div id="harmonymd-settings-slot"></div>
      <section class="harmonymd-guide" id="harmonymd-guide">…</section>
      <div class="harmonymd-editor" id="harmonymd-editor"></div>
    </main>
  </div>
  <footer class="harmonymd-statusbar" id="harmonymd-statusbar">…</footer>
</div>
```

---

## 4. 交互规格

### 4.1 侧栏拉伸
- 手柄位于侧栏右缘，视觉 1px，命中区 8px（平板触控友好），`cursor: col-resize`。
- `pointerdown` 捕获指针 → `pointermove` 实时改宽度 → `pointerup` 持久化。
- 宽度夹取：`clamp(px, 220, min(640, 视口宽*0.6))`。
- 双击手柄 → 复位默认 280px。
- 键盘：手柄 focus 后 `←/→` 每次 ±16px，`Home` 复位。
- 持久化键：`harmonymd.ui.sidebarWidth`（数字字符串）。

### 4.2 侧栏收起/显示
- 点击活动栏当前激活图标 → 收起侧栏；再点 → 展开（VSCode 行为）。
- 快捷键 `Ctrl+B` / `Cmd+B`。
- 收起时侧栏宽度保留（仅隐藏），活动栏保留。
- 持久化键：`harmonymd.ui.sidebarCollapsed`（'1'/'0'）、`harmonymd.ui.sidebarView`（'explorer'/'outline'）。

### 4.3 活动栏视图
- 顶部两个图标切换侧栏视图：资源管理器（仓库文件树）/ 大纲（当前文档题目目录）。
- 底部齿轮按钮 = 现有「设置」入口（保留原 id `harmonymd-btn-settings`，点击打开设置面板）。

### 4.4 标签栏与工具栏
- 标签栏显示当前文件名；未保存时标签右侧显示圆点（dirty）。
- 工具栏按钮（右对齐）：「切换到编辑」「推送到 GitHub」「展开全部折叠块」；原 id 全部保留：`harmonymd-btn-mode` / `harmonymd-btn-push` / `harmonymd-btn-details`。
- 渲染状态提示「渲染中…」保留。

### 4.5 状态栏
- 左：仓库/文件路径、分支。
- 右：模式（阅读/编辑）、文件状态（未打开文件 / 已保存 / 未保存 / 草稿）、渲染状态。
- 原 `#harmonymd-file-status` / `#harmonymd-render-status` 元素保留（仅换位置与样式）。

### 4.6 正文浅色排版（VSCode Light+）
- 读态容器 `.harmonymd-static-preview` 与 IR 编辑器容器统一浅色：正文 `#3b3b3b`，标题 `#1f1f1f` 且 h2/h3 下加 1px `#e5e5e5` 分隔线，代码块 `#f5f5f5`，引用块左边框 `#cccccc` + 文字 `#6f6f6f`，链接 `#006ab1`，表格边框 `#cecece`，hr `#e5e5e5`。
- 题目块：md 中 `### 第 N 题 [类型]` 渲染为标题；紧随的 blockquote（`标签：… ｜ 类型：…`）渲染成小号 chip 行。
- 复选框列表（`- [x] **A.** ...`）保持原样但配色与正文一致。

---

## 5. 技术实现要点

1. **纯函数模块** `src/ui/sidebar.ts`（node 环境可测，vitest environment=node）：
   - `clampSidebarWidth(raw: number, viewportWidth: number): number`
   - `resolveSidebarView(current: string, clicked: string): string`
   - `nextSidebarCollapsed(current: boolean, activeView: string, clickedView: string): boolean`
   - `readSidebarWidth(raw: string | null): number`（解析 localStorage 值，非法值回默认 280）
   - 存储键常量 `SIDEBAR_WIDTH_KEY` / `SIDEBAR_COLLAPSED_KEY` / `SIDEBAR_VIEW_KEY`。
2. **控制器** `src/ui/sidebar-controller.ts`：绑 DOM（拖拽、快捷键、视图切换、持久化），只依赖纯函数做决策；不写业务逻辑。
3. **样式**：新增 `src/ui/theme.ts` 导出 CSS 字符串常量（`APP_THEME_CSS`），由 main.ts 注入；保持现状「不 import css 文件」的做法，避免影响 node 环境测试。原有 `APP_CSS` 拆分为：主题 token + 组件样式，整体重写为浅色（VSCode Light+）。
4. **Vditor 主题**：IR 编辑器与读态预览维持 vditor 默认浅色主题（本地 content-theme/light.css 已离线可用）；应用壳层改为 VSCode Light+ 浅色，正文排版在 `.vditor-reset` 上做少量对齐覆盖（字号/行高/标题分隔线），不引入暗色。
5. **现有 id/class 兼容**：测试依赖的 id/class 一律保留（`harmonymd-tree*`、`harmonymd-toc*`、`harmonymd-btn-*`、`harmonymd-file-status`、`harmonymd-render-status`、`harmonymd-guide` 等），只调整 DOM 位置与视觉。
6. **可访问性**：活动栏按钮带 `title`/`aria-label`；手柄 `role="separator"` + `aria-valuenow` 动态更新；折叠态给侧栏 `aria-hidden`。

---

## 6. 验收标准

1. 侧栏可拖拽调宽：拖到边界不越界，刷新后宽度保持；双击复位 280。
2. 侧栏可收起/显示：活动栏图标点击 + `Ctrl+B` 均生效，刷新后状态保持。
3. 活动栏可在「资源管理器 / 大纲」间切换；齿轮打开设置面板。
4. 全站浅色（VSCode Light+）：标题栏、活动栏、侧栏、标签栏、状态栏为浅色壳层，正文与 IR 编辑器保持浅色且对比度可读。
5. 零回归：`npm test` 全绿（当前基线 170 例，且新增用例全绿）、`npm run build` 绿；打开/编辑/保存/草稿横幅/冲突横幅/推送/图片上传/目录跳转/折叠块展开全部可用。
6. 平板触控：拖拽手柄与活动栏按钮在触摸下可用（Pointer Events）。
7. 交付附：改造前后截图对比（同一文档同一位置）。

---

## 7. 实施拆分

- 阶段一（可并行）：`src/ui/sidebar.ts` 纯函数 + 单测、`src/ui/theme.ts` 浅色主题 CSS、`src/ui/sidebar-controller.ts` 控制器 + 单测。
- 阶段二（串行）：index.html 骨架改造 + main.ts 接线（视图切换、标签栏、状态栏、浅色正文），全量回归 + 截图验收。
