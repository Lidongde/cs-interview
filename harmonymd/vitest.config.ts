import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    // DSH 沙箱内 child_process.spawn 被禁止（EPERM），forks 池无法启动；
    // threads 池基于 worker_threads，不走子进程，可正常运行。
    pool: 'threads',
  },
})
