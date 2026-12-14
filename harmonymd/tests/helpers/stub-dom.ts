/**
 * node 测试环境下加载 src/main.ts 所需的最小 DOM 桩（副作用模块）。
 *
 * main.ts 的 import 链（vditor/milkdown/@codemirror/view/@vue/runtime-dom）在模块
 * 顶层就访问 document：如 @codemirror/view dist/index.js:14 读 documentElement.style、
 * @vue/runtime-dom 顶层执行 doc.createElement("template")。node 测试环境没有 DOM。
 *
 * 用法：在 spec 文件里把 `import './helpers/stub-dom'` 放在所有 src 导入之前——
 * ES module 按导入顺序求值，本模块先执行、装好桩，main.ts 的顶层求值才不会崩。
 * 注意：桩只保证模块可加载、不模拟行为——依赖它的测试只测从 main.ts 导出的
 * 纯函数与快照/防抖流程，不依赖任何真实 UI。
 */
function makeAnything(): any {
  const target: any = function () {}
  return new Proxy(target, {
    get(t: any, prop) {
      if (prop === 'then') return undefined
      if (prop === Symbol.toPrimitive) return () => ''
      if (!(prop in t)) t[prop] = makeAnything()
      return t[prop]
    },
    apply() {
      return makeAnything()
    },
    has() {
      return true
    },
  })
}

const g = globalThis as unknown as { document?: unknown }

if (!g.document) {
  const doc: any = makeAnything()
  // readyState 桩成 'loading' 使 main.ts 尾部的 bootstrap() 只登记
  // DOMContentLoaded 监听、永不执行（测试不需要启动应用）
  doc.readyState = 'loading'
  doc.documentElement = { style: {} }
  g.document = doc
}

export {}
