# HarmonyMD VSCode 风格 UI — 阶段二接线规格（index.html + main.ts）

前置：阶段一已交付 commit `6a79420`（src/ui/sidebar.ts、sidebar-controller.ts、theme.ts、tests/sidebar.spec.ts）。
本阶段把静态骨架与 main.ts 接到阶段一模块上，全站呈现 VSCode Light+ 浅色。
设计总纲见同目录 `2026-12-15-harmonymd-vscode-ui-design.md`（色板/度量/交互/验收）。

## 0. 红线约束（违反即打回）

1. 不 push；一个 commit（`feat(harmonymd): VSCode 风格界面接线（阶段二）`，SHA 以实际为准）。
2. 不碰：nowcoder_data/**、harmonymd/repro-REPORT.md、.ab-home/、.obsidian/、未命名*、其他 spec 文档。
3. 保留 main.ts 全部既有不变量：renderGate / modeToggleInFlight / pushInFlight 门控、tocSeq 竞态、
   openSeq 接力、draft/conflict 横幅、图片上传三重守卫、mountStaticPreview 读态路径、
   sanitize 收口与 checkPreviewRenderCompleteness（trunc-fix 轮产物，一律不动逻辑，只动外壳）。
4. 完成标准：`npm test` 全绿（>= 211 + 新增）、`npx tsc --noEmit` 0 错、浏览器实测截图。

## 1. index.html 目标骨架（整体替换 #app 内容）

```html
<div id="app">
  <div class="harmonymd-root" id="harmonymd-root">
    <div class="harmonymd-banner">原型模式：token 存于浏览器 localStorage</div>

    <header class="harmonymd-titlebar">
      <div class="harmonymd-brand">HarmonyMD</div>
      <div class="harmonymd-context">
        <span class="harmonymd-file-status" id="harmonymd-file-status">未打开文件</span>
        <span class="harmonymd-render-status" id="harmonymd-render-status"></span>
      </div>
      <div class="harmonymd-actions" id="harmonymd-actions">
        <button type="button" class="harmonymd-btn" id="harmonymd-btn-mode" disabled>切换到编辑</button>
        <button type="button" class="harmonymd-btn" id="harmonymd-btn-push" disabled
                title="原型占位：推送功能由后续任务提供">推送到 GitHub</button>
      </div>
    </header>

    <div class="harmonymd-workbench">
      <nav class="harmonymd-activitybar" id="harmonymd-activitybar" aria-label="视图切换">
        <button type="button" class="harmonymd-activitybar-btn is-active" data-view="explorer"
                title="资源管理器" aria-pressed="true">
          <!-- 内联 SVG：双文件图标 -->
        </button>
        <button type="button" class="harmonymd-activitybar-btn" data-view="outline"
                title="大纲（题目目录）" aria-pressed="false">
          <!-- 内联 SVG：列表图标 -->
        </button>
        <div class="harmonymd-activitybar-bottom">
          <button type="button" class="harmonymd-activitybar-btn" id="harmonymd-btn-settings"
                  title="设置" aria-label="设置">
            <!-- 内联 SVG：齿轮 -->
          </button>
        </div>
      </nav>

      <aside class="harmonymd-sidebar" id="harmonymd-sidebar">
        <div class="harmonymd-sidebar-head">
          <p class="harmonymd-sidebar-title" id="harmonymd-sidebar-title">仓库文件（仅 .md）</p>
        </div>
        <div class="harmonymd-sidebar-body">
          <section class="harmonymd-view is-active" data-view="explorer" aria-hidden="false">
            <p class="harmonymd-tree-meta" id="harmonymd-tree-meta"></p>
            <div class="harmonymd-tree" id="harmonymd-tree"></div>
            <p class="harmonymd-tree-message" id="harmonymd-tree-message"></p>
          </section>
          <section class="harmonymd-view" data-view="outline" aria-hidden="true">
            <p class="harmonymd-tree-meta" id="harmonymd-toc-meta"></p>
            <p class="harmonymd-toc-message" id="harmonymd-toc-message">打开文件后显示本文档的标题目录。</p>
            <div class="harmonymd-toc" id="harmonymd-toc"></div>
          </section>
        </div>
        <div class="harmonymd-resizer" id="harmonymd-resizer" role="separator" aria-orientation="vertical"
             tabindex="0" aria-label="调整侧栏宽度" aria-valuenow="280" aria-valuemin="220" aria-valuemax="640"></div>
      </aside>

      <main class="harmonymd-main" id="harmonymd-main">
        <div class="harmonymd-tabs" id="harmonymd-tabs" aria-label="打开的文件"></div>
        <div id="harmonymd-settings-slot"></div>
        <section class="harmonymd-guide" id="harmonymd-guide">
          <!-- 原有文案，两处更新：
               「请点击工具栏的『设置』按钮」→「请点击左下角齿轮『设置』按钮」；
               「展开/收起全部折叠块」位置描述改为标题栏按钮 -->
        </section>
        <div class="harmonymd-editor" id="harmonymd-editor"></div>
      </main>
    </div>

    <footer class="harmonymd-statusbar" id="harmonymd-statusbar">
      <span class="harmonymd-status-item" id="harmonymd-status-branch">未配置仓库</span>
      <span class="harmonymd-status-item" id="harmonymd-status-mode">阅读</span>
      <span class="harmonymd-status-item" id="harmonymd-status-save">已保存</span>
      <span class="harmonymd-statusbar-right" id="harmonymd-statusbar-right"></span>
    </footer>
  </div>
</div>
```

要点：
- 原 `.harmonymd-toolbar` 行取消：文件状态与渲染状态进标题栏 context，模式/推送按钮进标题栏 actions。
  **`#harmonymd-btn-mode` / `#harmonymd-btn-push` / `#harmonymd-btn-settings` id 不变**，main.ts 引用不受影响。
- 图标一律内联 SVG（stroke=currentColor，14–16px），禁止外链图标字体。
- 树/目录各自视图容器带自己的 meta（文件数 / 标题数）与 message。
- resizer 是独立元素挂在 sidebar 末尾（贴右缘），controller 会写它的 aria-valuenow/min/max。

## 2. main.ts 接线点清单

1. **样式替换**：`import { APP_THEME_CSS } from './ui/theme'`；删除 APP_CSS（main.ts:127–193）。
   buildDom 的注入逻辑不变（style#harmonymd-style）。删完后全局 grep `harmonymd-` 每个 className，
   逐一确认 theme.ts 有对应规则；缺的补进 theme.ts（本阶段允许改 theme.ts）。
2. **Elements 接口增项**：activityBar、resizer、sidebarTitle、tabs、statusBranch、statusMode、
   statusSave、statusRight、explorerView、outlineView。删除 toolbar 相关引用。
3. **createTocSection() 删除**：目录区骨架已入 index.html；
   elements.toc/tocMessage/tocMeta 改取 `#harmonymd-toc` / `#harmonymd-toc-message` / `#harmonymd-toc-meta`。
4. **buildDom()**：
   - detailsButton / renderStatus 不再运行时创建（已在骨架中），改 requireElement 取引用；
     事件注册逻辑（detailsButton 点击、editor capture 监听）原样保留。
   - 新增 `createSidebarController({ sidebar, resizer, activityBar,
     views: { explorer, outline }, storage: localStorage,
     getViewportWidth: () => window.innerWidth, document,
     onViewChange })`，存模块级 `sidebarController`；onViewChange 里更新
     `#harmonymd-sidebar-title`（explorer→『仓库文件（仅 .md）』，outline→『题目目录』）。
   - 初始化顺序：先 buildDom 骨架，再 controller，再 refreshTree/bootstrap 其余。
5. **标签栏**：新增 `renderTabs()`（读 app.state.path/dirty）：
   - 无文件 → tabs.replaceChildren()（空）；
   - 有文件 → 单个 `.harmonymd-tab.is-active`：`<span class="harmonymd-tab-name">basename</span>`
     + dirty 时 `<span class="harmonymd-tab-dirty"></span>`。
   调用点：finishOpenDocument / updateFileStatus / handleConflict 后。不做多标签。
6. **状态栏**：新增 `updateStatusBar()`：branch←app.state.branch（空→『未配置仓库』）、
   mode→『阅读/编辑』、dirty→『未保存/已保存』、right←TOC 条目数（`app.state.path ? \`标题 ${n}\` : ''`，
   n 取最近一次 renderTocFor/resetToc 的条目数，模块级缓存）。updateChrome() 末尾调用它；
   renderTocFor/resetToc 也调用。handleSaveSettings 后 updateChrome 已会刷新分支。
7. **Ctrl+B 兜底**：浏览器实测读态/编辑态各一次；若编辑态（vditor 吞键）不折叠，
   允许把 sidebar-controller.ts 的快捷键监听改为 capture 阶段并同步更新其单测（唯一例外）。

## 3. 新模块 src/ui/shell.ts（纯函数，node 可测）+ tests/ui-shell.spec.ts

TDD：先写测试再实现。导出：
- `tabTitleFor(path: string): string`（取 basename，空/非法→''）
- `tabState(path: string | null, dirty: boolean): { title: string; dirty: boolean } | null`
  （null = 无打开文件，标签栏应清空）
- `statusModeText(mode: 'read' | 'edit'): string`（'阅读' | '编辑'）
- `statusSaveText(dirty: boolean): string`（'已保存' | '未保存'）
- `statusBranchText(branch: string): string`（空/空白→'未配置仓库'，否则原样）
- `sidebarTitleFor(view: 'explorer' | 'outline'): string`（'仓库文件（仅 .md）' | '题目目录'）
- `tocStatusText(count: number, hasDoc: boolean): string`（无文档→''，否则 `标题 ${count}`）

main.ts 的 renderTabs/updateStatusBar 只做「读 state → 调纯函数 → 写 DOM」。

## 4. 验收清单（完成后逐项自检并在交付报告贴证据）

1. `npm test` 全绿；`npx tsc --noEmit` 0 输出。
2. 读态打开大文件：标题栏路径、标签栏文件名+脏圆点（编辑后出现）、状态栏 branch/阅读/已保存/标题 N。
3. 侧栏：拖拽 220–640 夹取、双击复位 280、←/→ ±16、Ctrl+B 折叠展开（读态+编辑态各验一次）、
   刷新后宽度/折叠态/视图保持（localStorage 三键）。
4. 活动栏：点当前激活图标折叠/展开，点另一图标切视图并展开；侧栏标题随视图切换。
5. 全站浅色 Light+：标题栏/活动栏/侧栏/状态栏/正文无残留暗色或旧样式（旧 APP_CSS 已删干净）。
6. 截图：读态全览、拖拽中、折叠态、大纲视图、编辑态，共 5 张存 `docs/superpowers/screenshots/`。
7. 回归抽查：设置面板打开/保存、推送流程 toast、草稿横幅、冲突横幅、目录跳转、图片上传守卫提示。
