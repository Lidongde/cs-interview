/**
 * VSCode Light+ 风格主题（整站浅色）——阶段一交付。
 *
 * 背景与裁决（见 docs/superpowers/specs/2026-12-15-harmonymd-vscode-ui-design.md §2；
 * 2026-12-15 用户裁决：放弃暗色，整体改为 VSCode Light+ 浅色主题，布局/交互不变）：
 * - 视觉与结构对齐 VSCode Light+：标题栏、活动栏、侧栏、标签栏、状态栏、浅色正文；
 * - 本文件只导出一个 CSS 字符串常量 APP_THEME_CSS，由 main.ts 注入 <style>
 *   （保持「不 import css 文件」的现状做法，避免影响 node 环境测试）。
 *
 * 覆盖范围（对应规格 §3 DOM 约定的全部 class）：
 * - 布局骨架：.harmonymd-root / -layout / -titlebar / -activitybar / -sidebar / -main / -statusbar；
 * - 侧栏：-sidebar-head / -sidebar-body / -view / -sidebar-resizer（右缘 8px 命中区）；
 * - 文件树与目录：-tree* / -toc*（沿用现有 class，测试依赖它们，只换配色）；
 * - 标签栏与工具栏：-tabs / -tab（含 -tab-dirty 圆点）/ -toolbar；
 * - 横幅 / 按钮 / 引导页 / 设置面板 / toast：-banner / -draft-banner / -btn / -guide / -settings / -toast；
 * - 正文排版：.harmonymd-static-preview 与 .vditor-reset 的浅色对齐；
 *   IR 编辑器维持 vditor 默认浅色主题（不传 theme:'dark'，不写 .vditor--dark 覆盖）。
 *
 * 硬约束：
 * 1. 不使用外部字体/图标资源（emoji 当图标，系统字体栈）；
 * 2. 不写破坏性全局 reset——所有选择器都落在既有 class 上，`box-sizing` 也只作用于
 *    .harmonymd-root 内部；toast 容器挂在 body 下，因此单独用 class 约束；
 * 3. prefers-reduced-motion 下关闭过渡动画；
 * 4. 不覆盖 vditor 的功能样式（只做视觉配色层面的补齐）。
 */

export const APP_THEME_CSS = `
/* ================================================================
 * 设计令牌（VSCode Light+）
 * ================================================================ */
.harmonymd-root {
  --md-bg-editor: #ffffff;        /* 编辑区底色 */
  --md-bg-side: #f8f8f8;          /* 标题栏 / 活动栏底色 */
  --md-bg-sidebar: #f3f3f3;       /* 侧栏底色 */
  --md-border: #e5e5e5;           /* 面板分隔线 / h2、h3 分隔线 / hr */
  --md-border-strong: #cecece;    /* 输入框边框 / 表格边框 */
  --md-text: #3b3b3b;             /* 主文本 */
  --md-text-muted: #6f6f6f;       /* 次要文本 */
  --md-text-strong: #1f1f1f;      /* 标题 */
  --md-accent: #0090f1;           /* 焦点 / 激活蓝条 */
  --md-accent-strong: #007acc;    /* 按钮蓝 / 状态栏蓝 */
  --md-hover: #e8e8e8;            /* 行悬停 */
  --md-active: #e4e6f1;           /* 选中行 */
  --md-input-bg: #ffffff;         /* 输入框底色 */
  --md-status-bg: #007acc;        /* 状态栏蓝 */
  --md-warn: #bf8803;             /* 警示（横幅 / 未保存） */
  --md-error: #cd3131;            /* 错误（toast） */
  --md-success: #388a34;          /* 成功（toast） */
  --md-code-bg: #f5f5f5;          /* 行内代码 / 代码块底色 */
  --md-font-ui: system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  --md-font-mono: "Cascadia Code", Consolas, "JetBrains Mono", monospace;
}

/* ================================================================
 * 布局骨架：root 纵向 100vh，titlebar / layout / statusbar 三段
 * ================================================================ */
.harmonymd-root {
  display: flex;
  flex-direction: column;
  height: 100vh;
  min-height: 0;
  background: var(--md-bg-editor);
  color: var(--md-text);
  font-family: var(--md-font-ui);
  font-size: 13px;
  line-height: 1.6;
}
.harmonymd-root *,
.harmonymd-root *::before,
.harmonymd-root *::after {
  box-sizing: border-box;
}

.harmonymd-layout {
  display: flex;
  flex: 1 1 0;
  min-height: 0;
}

.harmonymd-main {
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--md-bg-editor);
}

/* ================================================================
 * 标题栏（35px）
 * ================================================================ */
.harmonymd-titlebar {
  flex: 0 0 35px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 12px;
  background: var(--md-bg-side);
  border-bottom: 1px solid var(--md-border);
  user-select: none;
}
.harmonymd-titlebar-brand {
  font-size: 13px;
  font-weight: 600;
  color: var(--md-text-strong);
  letter-spacing: .2px;
  white-space: nowrap;
}
.harmonymd-titlebar-context {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--md-text-muted);
}
.harmonymd-titlebar-actions {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
}

/* ================================================================
 * 活动栏（48px 竖排图标，激活项左侧 2px 蓝条）
 * ================================================================ */
.harmonymd-activitybar {
  flex: 0 0 48px;
  width: 48px;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 4px 0;
  background: var(--md-bg-side);
  border-right: 1px solid var(--md-border);
}
.harmonymd-activity-btn {
  position: relative;
  width: 48px;
  height: 44px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--md-text-muted);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: color .1s ease, background-color .1s ease;
}
.harmonymd-activity-btn:hover {
  color: var(--md-text-strong);
  background: var(--md-hover);
}
.harmonymd-activity-btn:focus-visible {
  outline: 1px solid var(--md-accent);
  outline-offset: -1px;
}
.harmonymd-activity-btn.is-active {
  color: var(--md-text-strong);
}
.harmonymd-activity-btn.is-active::before {
  content: "";
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 2px;
  background: var(--md-accent);
}
/* 贴底的设置入口（齿轮） */
.harmonymd-activity-settings {
  margin-top: auto;
}

/* ================================================================
 * 侧栏（默认宽 280，可拖拽；is-collapsed 隐藏但宽度状态保留）
 * ================================================================ */
.harmonymd-sidebar {
  position: relative;
  width: 280px;
  flex: 0 0 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--md-bg-sidebar);
}
/* 折叠：整体隐藏；行内 width 样式仍保留，展开后恢复原宽度 */
.harmonymd-sidebar.is-collapsed {
  display: none;
}
.harmonymd-sidebar-head {
  flex: 0 0 auto;
  padding: 8px 12px;
  border-bottom: 1px solid var(--md-border);
}
.harmonymd-sidebar-title {
  margin: 0;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .5px;
  text-transform: uppercase;
  color: var(--md-text-muted);
}
.harmonymd-sidebar-body {
  position: relative;
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
/* 视图容器：同时只显示一个（控制器切换 is-active / aria-hidden） */
.harmonymd-view {
  display: none;
  flex: 1 1 0;
  min-height: 0;
  flex-direction: column;
}
.harmonymd-view.is-active {
  display: flex;
}

/* 拖拽手柄：右缘 8px 命中区，中间 1px 可见线，hover/聚焦变蓝 */
.harmonymd-sidebar-resizer {
  position: absolute;
  top: 0;
  right: -4px;
  width: 8px;
  height: 100%;
  cursor: col-resize;
  z-index: 20;
  touch-action: none;
}
.harmonymd-sidebar-resizer::after {
  content: "";
  position: absolute;
  left: 3.5px;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--md-border);
  transition: background-color .12s ease;
}
.harmonymd-sidebar-resizer:hover::after,
.harmonymd-sidebar-resizer:focus-visible::after {
  background: var(--md-accent);
}
.harmonymd-sidebar-resizer:focus-visible {
  outline: none;
}

/* ================================================================
 * 文件树（资源管理器视图）
 * ================================================================ */
.harmonymd-tree {
  flex: 1 1 0;
  min-height: 0;
  overflow: auto;
  padding: 4px 0;
}
.harmonymd-tree-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.harmonymd-tree-item {
  margin: 0;
}
.harmonymd-tree-btn {
  position: relative;
  display: block;
  width: 100%;
  text-align: left;
  padding: 4px 10px 4px 16px;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--md-text);
  font-family: inherit;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: background-color .1s ease;
}
.harmonymd-tree-btn:hover {
  background: var(--md-hover);
}
.harmonymd-tree-btn:focus-visible {
  outline: 1px solid var(--md-accent);
  outline-offset: -1px;
}
/* 当前打开的文件：选中行底色 + 左侧 2px 蓝条 */
.harmonymd-tree-btn.is-active,
.harmonymd-tree-btn.harmonymd-tree-current {
  background: var(--md-active);
  color: var(--md-text-strong);
}
.harmonymd-tree-btn.is-active::before,
.harmonymd-tree-btn.harmonymd-tree-current::before {
  content: "";
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 2px;
  background: var(--md-accent);
}
.harmonymd-tree-dir-btn {
  font-weight: 600;
  color: var(--md-text);
}
/* 子级缩进参考线 */
.harmonymd-tree-sublist {
  list-style: none;
  margin: 0;
  padding: 0 0 2px 12px;
  border-left: 1px solid var(--md-border-strong);
}
.harmonymd-tree-meta {
  margin: 4px 0 0;
  font-size: 11px;
  color: var(--md-text-muted);
  word-break: break-all;
}
.harmonymd-tree-message {
  margin: 0;
  padding: 8px 12px;
  font-size: 12px;
  color: var(--md-text-muted);
  line-height: 1.7;
}
.harmonymd-tree-busy {
  pointer-events: none;
  opacity: .55;
}

/* ================================================================
 * 目录（大纲视图）
 * ================================================================ */
.harmonymd-toc-section {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--md-border);
}
.harmonymd-toc-head {
  padding: 8px 12px 0;
}
.harmonymd-toc-message {
  margin: 0;
  padding: 6px 12px;
  font-size: 12px;
  color: var(--md-text-muted);
  line-height: 1.7;
}
.harmonymd-toc-message:empty {
  display: none;
}
.harmonymd-toc {
  flex: 1 1 0;
  min-height: 0;
  overflow: auto;
  padding: 2px 0 8px;
}
.harmonymd-toc-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.harmonymd-toc-item {
  margin: 0;
}
.harmonymd-toc-btn {
  position: relative;
  display: block;
  width: 100%;
  text-align: left;
  padding: 3px 10px 3px 16px;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--md-text);
  font-family: inherit;
  font-size: 12.5px;
  line-height: 1.6;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  word-break: break-all;
  transition: background-color .1s ease;
}
.harmonymd-toc-btn:hover {
  background: var(--md-hover);
}
.harmonymd-toc-btn:focus-visible {
  outline: 1px solid var(--md-accent);
  outline-offset: -1px;
}
/* 刚被点击的目录项：选中行底色 + 左侧 2px 蓝条 */
.harmonymd-toc-btn.harmonymd-toc-active {
  background: var(--md-active);
  color: var(--md-text-strong);
  font-weight: 600;
}
.harmonymd-toc-btn.harmonymd-toc-active::before {
  content: "";
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 2px;
  background: var(--md-accent);
}
/* 层级缩进（lv1–lv6，沿用现有 class） */
.harmonymd-toc-lv1 .harmonymd-toc-btn {
  font-weight: 600;
  color: var(--md-text-strong);
}
.harmonymd-toc-lv2 .harmonymd-toc-btn { padding-left: 26px; }
.harmonymd-toc-lv3 .harmonymd-toc-btn { padding-left: 36px; }
.harmonymd-toc-lv4 .harmonymd-toc-btn { padding-left: 46px; }
.harmonymd-toc-lv5 .harmonymd-toc-btn { padding-left: 56px; }
.harmonymd-toc-lv6 .harmonymd-toc-btn { padding-left: 66px; }
/* 跳转命中高亮（编辑器内标题 + 目录项共用） */
.harmonymd-toc-hit {
  outline: 1px solid var(--md-accent);
  outline-offset: 1px;
  background: rgba(0, 144, 241, .14);
  border-radius: 2px;
}

/* ================================================================
 * 标签栏（35px）与工具栏
 * ================================================================ */
.harmonymd-tabs {
  flex: 0 0 35px;
  display: flex;
  align-items: stretch;
  background: var(--md-bg-side);
  border-bottom: 1px solid var(--md-border);
  overflow-x: auto;
  overflow-y: hidden;
}
.harmonymd-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 12px;
  border: 0;
  border-right: 1px solid var(--md-border);
  background: transparent;
  color: var(--md-text-muted);
  font-family: inherit;
  font-size: 12.5px;
  cursor: default;
  white-space: nowrap;
}
.harmonymd-tab.is-active {
  background: var(--md-bg-editor);
  color: var(--md-text-strong);
  box-shadow: inset 0 1px 0 var(--md-accent);
}
/* 未保存圆点：作为独立元素渲染（<span class="harmonymd-tab-dirty"></span>） */
.harmonymd-tab-dirty {
  display: inline-block;
  flex: 0 0 auto;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
}
.harmonymd-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--md-border);
  flex-wrap: wrap;
  background: var(--md-bg-editor);
}

/* ================================================================
 * 状态栏（22px 蓝，白字）
 * ================================================================ */
.harmonymd-statusbar {
  flex: 0 0 22px;
  height: 22px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 10px;
  background: var(--md-status-bg);
  color: #ffffff;
  font-size: 11.5px;
}
.harmonymd-status-item {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.harmonymd-statusbar-right {
  margin-left: auto;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
}

/* 工具栏内的文件状态 / 渲染状态（沿用现有 class） */
.harmonymd-file-status {
  margin-left: auto;
  font-size: 12px;
  color: var(--md-text-muted);
}
.harmonymd-file-status.harmonymd-dirty {
  color: var(--md-warn);
  font-weight: 600;
}
.harmonymd-render-status {
  display: none;
  font-size: 12px;
  color: var(--md-accent-strong);
  font-weight: 600;
}
.harmonymd-render-status.harmonymd-rendering {
  display: inline;
}

/* ================================================================
 * 横幅（原型提示 / 草稿、冲突提示）
 * ================================================================ */
.harmonymd-banner {
  flex: 0 0 auto;
  padding: 4px 14px;
  background: rgba(191, 136, 3, .1);
  border-bottom: 1px solid var(--md-border);
  color: var(--md-warn);
  font-size: 12px;
}
.harmonymd-draft-banner {
  display: none;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  background: rgba(191, 136, 3, .1);
  border-bottom: 1px solid var(--md-border);
  color: var(--md-warn);
  font-size: 12.5px;
  flex-wrap: wrap;
}
.harmonymd-draft-banner.harmonymd-visible {
  display: flex;
}
.harmonymd-draft-banner-text {
  flex: 1 1 auto;
  min-width: 220px;
  line-height: 1.6;
}

/* ================================================================
 * 按钮（浅色：白底描边；主按钮 accent 蓝）
 * ================================================================ */
.harmonymd-btn {
  padding: 4px 12px;
  border: 1px solid var(--md-border-strong);
  border-radius: 2px;
  background: var(--md-input-bg);
  color: var(--md-text);
  font-family: inherit;
  font-size: 12.5px;
  cursor: pointer;
  transition: background-color .1s ease, border-color .1s ease;
}
.harmonymd-btn:hover:not(:disabled) {
  background: var(--md-hover);
  border-color: var(--md-text-muted);
}
.harmonymd-btn:focus-visible {
  outline: 1px solid var(--md-accent);
  outline-offset: 1px;
}
.harmonymd-btn:disabled {
  opacity: .5;
  cursor: not-allowed;
}
.harmonymd-btn-primary {
  background: var(--md-accent-strong);
  border-color: var(--md-accent-strong);
  color: #ffffff;
}
.harmonymd-btn-primary:hover:not(:disabled) {
  background: #0062a3;
  border-color: #0062a3;
}

/* ================================================================
 * 引导页
 * ================================================================ */
.harmonymd-guide {
  margin: auto;
  padding: 24px 32px;
  max-width: 560px;
  font-size: 14px;
  line-height: 1.9;
  color: var(--md-text);
}
.harmonymd-guide h2 {
  margin: 0 0 12px;
  font-size: 16px;
  color: var(--md-text-strong);
}
.harmonymd-guide ul {
  margin: 8px 0 0;
  padding-left: 20px;
}
.harmonymd-guide li {
  margin-bottom: 6px;
}
.harmonymd-guide code {
  padding: 1px 5px;
  border-radius: 3px;
  background: var(--md-code-bg);
  font-family: var(--md-font-mono);
  font-size: 12.5px;
  color: var(--md-text-strong);
}
.harmonymd-guide .harmonymd-guide-note {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--md-border);
  font-size: 12.5px;
  color: var(--md-text-muted);
}

/* ================================================================
 * 设置面板
 * ================================================================ */
.harmonymd-settings-panel {
  margin: 12px;
  padding: 14px 16px;
  border: 1px solid var(--md-border-strong);
  border-radius: 4px;
  background: var(--md-bg-side);
}
.harmonymd-settings-title {
  margin: 0 0 12px;
  font-size: 13px;
  font-weight: 600;
  color: var(--md-text-strong);
}
.harmonymd-settings-field {
  margin-bottom: 12px;
}
.harmonymd-settings-label {
  display: block;
  margin-bottom: 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--md-text);
}
.harmonymd-settings-input {
  width: 100%;
  box-sizing: border-box;
  padding: 5px 8px;
  border: 1px solid var(--md-border-strong);
  border-radius: 2px;
  background: var(--md-input-bg);
  color: var(--md-text-strong);
  font-family: inherit;
  font-size: 12.5px;
}
.harmonymd-settings-input::placeholder {
  color: var(--md-text-muted);
}
.harmonymd-settings-input:focus {
  outline: none;
  border-color: var(--md-accent);
}
.harmonymd-settings-hint {
  margin: 4px 0 0;
  font-size: 11.5px;
  color: var(--md-text-muted);
}
.harmonymd-settings-actions {
  display: flex;
  gap: 8px;
}

/* ================================================================
 * toast（右下角；容器在 body 下，样式不依赖 .harmonymd-root）
 * ================================================================ */
.harmonymd-toast-container {
  position: fixed;
  right: 16px;
  bottom: 30px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 9999;
  max-width: 420px;
}
.harmonymd-toast-container:empty {
  display: none;
}
.harmonymd-toast {
  padding: 9px 14px;
  border: 1px solid var(--md-border-strong);
  border-left-width: 3px;
  border-radius: 3px;
  background: var(--md-bg-side);
  color: var(--md-text-strong);
  font-family: var(--md-font-ui);
  font-size: 12.5px;
  line-height: 1.6;
  box-shadow: 0 4px 14px rgba(31, 31, 31, .16);
}
.harmonymd-toast-success {
  border-left-color: var(--md-success);
}
.harmonymd-toast-error {
  border-left-color: var(--md-error);
}

/* ================================================================
 * 正文（编辑器容器与静态预览）
 * ================================================================ */
.harmonymd-editor {
  flex: 1 1 0;
  min-height: 0;
  overflow: auto;
  padding: 8px 16px 24px;
  background: var(--md-bg-editor);
}
.harmonymd-static-preview {
  max-width: 980px;
  margin: 0 auto;
  padding: 8px 8px 48px;
}

/* —— 浅色排版（.vditor-reset 由读态预览与 IR 编辑器共用） —— */
.harmonymd-static-preview,
.vditor-reset {
  color: var(--md-text);
  font-family: var(--md-font-ui);
  font-size: 15px;
  line-height: 1.75;
  word-break: break-word;
}
.vditor-reset h1,
.vditor-reset h2,
.vditor-reset h3,
.vditor-reset h4,
.vditor-reset h5,
.vditor-reset h6 {
  margin: 1.6em 0 .8em;
  color: var(--md-text-strong);
  font-weight: 600;
  line-height: 1.4;
}
.vditor-reset h1 { font-size: 1.7em; }
.vditor-reset h2 { font-size: 1.45em; }
.vditor-reset h3 { font-size: 1.25em; }
.vditor-reset h4 { font-size: 1.1em; }
.vditor-reset h5 { font-size: 1em; }
.vditor-reset h6 { font-size: .95em; color: var(--md-text-muted); }
/* h2 / h3 下 1px 分隔线 */
.vditor-reset h2,
.vditor-reset h3 {
  padding-bottom: .3em;
  border-bottom: 1px solid var(--md-border);
}
.vditor-reset p {
  margin: .8em 0;
}
.vditor-reset ul,
.vditor-reset ol {
  margin: .8em 0;
  padding-left: 1.8em;
}
.vditor-reset li {
  margin: .3em 0;
}
.vditor-reset li > input[type="checkbox"] {
  margin-right: .45em;
  accent-color: var(--md-accent-strong);
}
/* 引用块：左边框 #cccccc，文字次要色 */
.vditor-reset blockquote {
  margin: 1em 0;
  padding: 4px 16px;
  border-left: 3px solid #cccccc;
  color: var(--md-text-muted);
}
.vditor-reset blockquote p {
  margin: .4em 0;
}
/* 行内代码与代码块 */
.vditor-reset code {
  padding: .15em .4em;
  border-radius: 3px;
  background: var(--md-code-bg);
  color: var(--md-text-strong);
  font-family: var(--md-font-mono);
  font-size: .875em;
}
.vditor-reset pre {
  margin: 1em 0;
  padding: 12px 14px;
  border: 1px solid var(--md-border);
  border-radius: 4px;
  background: var(--md-code-bg);
  overflow: auto;
}
.vditor-reset pre code {
  padding: 0;
  background: transparent;
  font-size: 13px;
  line-height: 1.6;
}
/* 链接 */
.vditor-reset a {
  color: #006ab1;
  text-decoration: none;
}
.vditor-reset a:hover {
  text-decoration: underline;
}
.vditor-reset img {
  max-width: 100%;
  border-radius: 3px;
}
/* 表格 */
.vditor-reset table {
  margin: 1em 0;
  max-width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}
.vditor-reset th,
.vditor-reset td {
  padding: 6px 12px;
  border: 1px solid var(--md-border-strong);
}
.vditor-reset th {
  background: var(--md-hover);
  color: var(--md-text-strong);
  font-weight: 600;
  text-align: left;
}
/* 分隔线（hr 及紧随其后的代码块，收紧间距） */
.vditor-reset hr {
  margin: 1.6em 0;
  border: 0;
  border-top: 1px solid var(--md-border);
}
.vditor-reset hr + code,
.vditor-reset hr + pre {
  margin-top: .4em;
}

/* ================================================================
 * 无障碍与偏好：系统开启"减少动态效果"时关闭过渡
 * ================================================================ */
@media (prefers-reduced-motion: reduce) {
  .harmonymd-root,
  .harmonymd-root *,
  .harmonymd-toast-container,
  .harmonymd-toast-container * {
    transition: none !important;
    animation: none !important;
    scroll-behavior: auto !important;
  }
}
`
