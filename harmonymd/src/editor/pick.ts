/**
 * Task 6 探针结论（2026-12-14 复测定案，用户确认）。
 *
 * 证据: .superpowers/sdd/2026-12-11-harmonymd-web-prototype/t6-retest-report.md
 * （CDP 自动化探针，三样本：compliant-details.md / RAG.md / ZooKeeper.md）
 *
 * - Milkdown (crepe 7.25.0)：折叠 ❌（details 恒字面文本）、公式 ❌（ZK 13/13 被改写）、
 *   diff=0 ❌（`---` 再序列化为 `***`）→ 三硬指标全不满足，出局。
 * - Vditor 4.0.1 (ir)：合规完整 details 块上折叠 ✅（summary 点击开合、内部
 *   TABLE/CODE/BLOCKQUOTE 保留）、diff=0 ✅（908 码元逐位一致）、公式逐字 ✅（13/13）。
 *   真实管线悬空 details 渲为空壳（正文在块外）——源内容问题，由内容管道改造
 *   （details 块完整化）解决，非编辑器缺陷；表格 GFM 规范化重排为两库共有行为，
 *   应用层以「未编辑不回写」规避。
 */
export const chosenAdapter: 'milkdown' | 'vditor' = 'vditor';
