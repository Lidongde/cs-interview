# 探针样例：合规完整 details 块（Task 6 Phase 1.5 配套）

用途：人工复测 Vditor 对完整块（单个 HTML block）的折叠渲染上限，与 Milkdown atom 行为对照。
约定：每个 <details> 块从 <details> 行开始到 </details> 行结束，内部无空行（空行会切断
CommonMark 的 HTML block 使其裂成多块），段内换行一律用 br 标签。三个块之间用空行分隔。
说明：本样例文件落盘不随 Phase 1.5 fix commit 提交，随 T6 收尾一起进。

---

<details>
<summary>块 1：预渲染 HTML（粗体 / 列表 / 表格 / 复选框）</summary>
<b>粗体预渲染文本</b> 与 <i>斜体预渲染文本</i>，段内换行用 br：<br>
<ul>
<li>列表项甲（含 <code>行内代码探针</code>）</li>
<li>列表项乙</li>
</ul>
<table>
<tr><th>列 A</th><th>列 B</th></tr>
<tr><td>1</td><td>2</td></tr>
<tr><td>3</td><td>4</td></tr>
</table>
<label><input type="checkbox"> 复选框探针（read 态应不可勾选）</label>
</details>

<details>
<summary>块 2：行内公式 + 引用块</summary>
行内公式原文（含定界符，导出后应逐字保留）：<br>
\(x^2+y^2=z^2\)<br>
另测 code 包裹形态：<code>\(x^2+y^2=z^2\)</code><br>
<blockquote>
引用块第一行<br>
引用块第二行
</blockquote>
</details>

<details>
<summary>块 3：最简纯文本</summary>
只有一行纯文本的 details 块，用于最小折叠交互验证。
</details>
