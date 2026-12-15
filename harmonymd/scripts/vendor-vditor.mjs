#!/usr/bin/env node
/**
 * vendor:vditor —— 把 node_modules/vditor/dist 拷到 public/vditor/dist，
 * 使应用以 cdn='/vditor' 完全离线加载 vditor 运行时（lute/i18n/icons/
 * highlight/katex 等全部资产），不再依赖 unpkg。
 *
 * 裁决（perf 必做 3）：public/vditor 不入库（体积大、随依赖版本走），
 * dev/build 前经 predev/prebuild 自动执行本脚本。整个 dist 必须拷全——
 * 缺 lute.min.js（md2html 引擎）即复现「读态静默挂起」。
 * vditor@4.x 的 dist 无 wasm 文件（lute 为单文件 JS），无需额外处理。
 *
 * 跨平台：纯 node:fs，无 shell 依赖（PowerShell/bash 皆可跑）。
 */
import { cpSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url)) // harmonymd/scripts
const pkgRoot = resolve(here, '..') // harmonymd
const src = join(pkgRoot, 'node_modules', 'vditor', 'dist')
const dest = join(pkgRoot, 'public', 'vditor', 'dist')

if (!existsSync(src)) {
  console.error('[vendor:vditor] 缺少 node_modules/vditor/dist —— 请先 npm install')
  process.exit(1)
}

// 幂等：先清后拷，避免残留旧版本的散件
rmSync(dest, { recursive: true, force: true })
mkdirSync(dest, { recursive: true })
cpSync(src, dest, { recursive: true })

const lute = join(dest, 'js', 'lute', 'lute.min.js')
if (!existsSync(lute)) {
  console.error('[vendor:vditor] 拷贝后缺少 dist/js/lute/lute.min.js —— 资产不完整，读态渲染会静默挂起')
  process.exit(1)
}

const mb = (statSync(lute).size / 1024 / 1024).toFixed(1)
console.log(`[vendor:vditor] OK: node_modules/vditor/dist -> public/vditor/dist (lute.min.js ${mb}MB)`)
