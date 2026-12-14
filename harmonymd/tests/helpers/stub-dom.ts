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

const g = globalThis as unknown as { document?: unknown; window?: unknown }

if (!g.document) {
  const doc: any = makeAnything()
  // readyState 桩成 'loading' 使 main.ts 尾部的 bootstrap() 只登记
  // DOMContentLoaded 监听、永不执行（测试不需要启动应用）
  doc.readyState = 'loading'
  doc.documentElement = { style: {} }
  g.document = doc
}

// Task 11：src/ui/toast.ts:47 在 window.setTimeout 上排队自动消失；失败路径的
// handleConflict 会调 showToast，node 下没有 window——补一个最小桩。
// setTimeout 用真计时器、延迟置 0（回调立即排队：toast.remove 走 document 桩，无害），
// 不用 makeAnything 代理：代理的「函数即返回值」会让 await 链拿到不可控对象。
if (!g.window) {
  g.window = { setTimeout: (fn: () => void) => setTimeout(fn, 0), clearTimeout: (id: unknown) => clearTimeout(id as never) }
}

export {}
