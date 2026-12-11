/**
 * 尾沿防抖：ms 毫秒静默后才执行最后一次调用；期间再次调用则重新计时。
 * 用于草稿自动保存（plan 约定：草稿 debounce 800ms）。
 */
export function debounce(fn: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  return () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = setTimeout(fn, ms)
  }
}
