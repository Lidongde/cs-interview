/**
 * 挂载期互斥闸门（perf 修复：防「连点放大」）——纯逻辑，供 node 单测与 main.ts 共用。
 *
 * 背景（perf-diag 决定性结论）：单次 ir 挂载是 1.9–3.3s 的主线程不可切片长任务，
 * seq 守卫只丢弃过期结果、不取消进行中的工作——连续触发多次挂载会把这些长任务
 * 串行叠加（实测 6 个 longtask 累计 11.5s，最长单块 4.7s，正撞 Chrome「页面无响应」
 * 阈值）。闸门保证同一时刻只允许一个渲染在途：
 * - 在途时到达的打开请求不再并发堆叠，而是记为「待渲染项」（覆盖旧的，最新获胜）；
 * - 在途渲染结束后 leave() 取走待渲染项，由调用方立即接力打开。
 *
 * 模式切换（setMode）的挂载也经 tryEnter 占坑，防止「切换挂载 + 打开挂载」叠加。
 */

export interface RenderGate {
  /** 是否有渲染（挂载）在途 */
  readonly busy: boolean
  /** 当前排队中的待渲染项（覆盖语义：永远只保留最新一次请求） */
  readonly pendingPath: string | null
  /** 占坑开始一次渲染；已在途返回 false（调用方应改为排队或拒绝） */
  tryEnter(): boolean
  /** 把 path 记为待渲染项（覆盖旧的）；供在途时到达的请求使用 */
  queue(path: string): void
  /** 结束在途渲染：busy 复位，返回并清空待渲染项（无则 null） */
  leave(): string | null
  /** 丢弃待渲染项（如设置变更使路径失效） */
  clearPending(): void
}

export function createRenderGate(): RenderGate {
  let busy = false
  let pendingPath: string | null = null

  return {
    get busy(): boolean {
      return busy
    },
    get pendingPath(): string | null {
      return pendingPath
    },
    tryEnter(): boolean {
      if (busy) return false
      busy = true
      return true
    },
    queue(path: string): void {
      pendingPath = path
    },
    leave(): string | null {
      const next = pendingPath
      pendingPath = null
      busy = false
      return next
    },
    clearPending(): void {
      pendingPath = null
    },
  }
}
