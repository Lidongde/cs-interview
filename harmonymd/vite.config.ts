import { defineConfig } from 'vite'

// 多页面入口：index.html（主应用骨架）+ probe.html（Task 6 探针页）。
// dev server 无需此配置即可直接访问 /probe.html；显式入口仅为了让
// `vite build` 把探针页一并打包（Task 6 Gate：证明探针页可构建）。
// 相对路径与 vite 默认入口 resolve('index.html') 同基准（npm/npx 在 harmonymd/ 内执行）。
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        probe: 'probe.html',
      },
    },
  },
})
