/**
 * 诊断专用：vite ?raw 模块声明（仅 repro 页使用，不进生产代码路径）。
 */
declare module '*?raw' {
  const src: string
  export default src
}
