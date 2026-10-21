# -*- coding: utf-8 -*-
"""
nowcoder_md_parts.py — 牛客题库 Markdown 分册公共模块
=====================================================

被 nowcoder_crawler.py（从 JSON 重新生成）与 nowcoder_split_md.py（对已有 MD 切片）
共同使用，保证两条产出路径的文档结构完全一致。

分册规则：
  - 单册题数上限 MAX_QUESTIONS_PER_FILE（默认 300）
  - 均衡切分：份数 = ceil(总数 / 上限)，每份 = ceil(总数 / 份数)
  - 命名：单份 {slug}.md，多份 {slug}-01.md / {slug}-02.md ...
  - 题号与锚点全局连续，跨分册不重排（q-{slug}-{题号} 始终指向同一题）
  - 每份都有独立的文档头、进度统计表、目录与分册导航
"""

import math
import re

# 单个 Markdown 文件的题目数上限
MAX_QUESTIONS_PER_FILE = 300

# 与原生成器保持一致的交互提示语
INTERACTION_HINT = '> 交互功能：勾选选项自测 → 写下回答 → 点击展开答案解析'

# 进度数据在 localStorage 中的 key 前缀
LOCAL_STORAGE_PREFIX = 'nowcoder_'

# 索引文件（各分册的「📑 总目录」指向它）
INDEX_FILENAME = 'README.md'


def slugify(tag_name):
    """标签名 -> 文件名/锚点前缀（与历史生成规则一致）"""
    return re.sub(r'[^\w一-鿿]', '-', tag_name).strip('-')

def split_ranges(total, limit=MAX_QUESTIONS_PER_FILE):
    """均衡切分题号区间。

    返回 [(start, end), ...]，1-based 闭区间。份数 = ceil(total / limit)，
    每份 = ceil(total / 份数)，避免出现「300 / 300 / 11」这种残片。
    """
    if total <= 0:
        return []
    part_count = max(1, math.ceil(total / limit))
    per_part = math.ceil(total / part_count)
    ranges = []
    start = 1
    while start <= total:
        end = min(start + per_part - 1, total)
        ranges.append((start, end))
        start = end + 1
    return ranges


def part_filename(slug, part_idx, part_count):
    """分册文件名。单份保持 {slug}.md，多份使用两位序号后缀。"""
    if part_count <= 1:
        return f'{slug}.md'
    return f'{slug}-{part_idx:02d}.md'


def part_title(tag_name, part_idx, part_count):
    """分册标题。"""
    base = f'{tag_name} 专项练习'
    if part_count <= 1:
        return base
    return f'{base}（第 {part_idx}/{part_count} 部分）'


def local_storage_key(slug, part_idx, part_count):
    """每份分册独立的 localStorage key，进度互不干扰。"""
    if part_count <= 1:
        return f'{LOCAL_STORAGE_PREFIX}{slug}'
    return f'{LOCAL_STORAGE_PREFIX}{slug}-{part_idx:02d}'


def build_nav(slug, part_idx, part_count):
    """分册之间的上下篇导航。单份时为空。"""
    if part_count <= 1:
        return ''
    if part_idx > 1:
        left = f'[⬅️ 上一部分]({part_filename(slug, part_idx - 1, part_count)})'
    else:
        left = '⬅️ 已是第一部分'
    if part_idx < part_count:
        right = f'[下一部分 ➡️]({part_filename(slug, part_idx + 1, part_count)})'
    else:
        right = '下一部分 ➡️ 已是最后一部分'
    return f'{left} ｜ [📑 总目录]({INDEX_FILENAME}) ｜ {right}'


def build_header(tag_name, slug, part_idx, part_count, part_start, part_end, total, date_str):
    """生成分册文档头（返回行列表，不含换行符）。"""
    lines = [
        f'# 📝 {part_title(tag_name, part_idx, part_count)}',
        '',
    ]
    nav = build_nav(slug, part_idx, part_count)
    if nav:
        lines += [nav, '']

    if part_count <= 1:
        lines.append(f'> 共 {total} 题 ｜ 牛客网爬取 ｜ {date_str}')
    else:
        lines.append(
            f'> 共 {total} 题 ｜ 本册第 {part_start}–{part_end} 题 ｜ 牛客网爬取 ｜ {date_str}')
    lines += [
        INTERACTION_HINT,
        '',
        '## 📊 进度统计',
        '',
        '| 指标 | 数值 |',
        '|------|------|',
        f'| 总题数 | {part_end - part_start + 1} |',
        '| 已练习 | <span id="done-count">0</span> |',
        '| 已掌握 | <span id="mastered-count">0</span> |',
        '| 正确率 | <span id="accuracy">—</span> |',
        '',
        f'> 💡 进度数据保存在浏览器 localStorage（key: `{local_storage_key(slug, part_idx, part_count)}`）',
        '',
        '---',
        '',
    ]
    return lines


def build_toc_heading():
    """目录小节标题。"""
    return ['## 📑 目录', '']


def build_toc_tail():
    """目录小节结尾（分隔线 + 空行），随后紧接正文。"""
    return ['', '---', '']

def assemble(lines, body):
    """把文档头/目录行与正文拼成完整文本。

    正文是原样保留的切片，这里只保证分隔符正确：
    目录区以「---」结尾，其后空一行再接第一道题的锚点。
    """
    return '\n'.join(lines) + '\n' + body


def build_index_readme(rows, crawled_at):
    """生成 output/README.md 总目录。

    rows: [{'tag', 'filename', 'count', 'start', 'end', 'part_idx', 'part_count'}, ...]
    """
    lines = [
        '# 牛客网专项练习题集',
        '',
        f'> 更新时间：{crawled_at}',
        '> 数据来源：nowcoder.com 专项练习',
        '',
        '## 题集',
        '',
        '| 标签 | 分册 | 文件 | 题数 | 题号范围 |',
        '|------|------|------|------|----------|',
    ]
    for r in rows:
        part = f"{r['part_idx']}/{r['part_count']}" if r.get('part_count', 1) > 1 else '—'
        lines.append(
            f"| {r['tag']} | {part} | `{r['filename']}` | {r['count']} | {r['start']}–{r['end']} |")
    lines += [
        '',
        '## 交互功能说明',
        '',
        '- **勾选选项**：点击选项前的方框勾选你的答案',
        '- **填写回答**：在"我的回答"下划线处写下思路',
        '- **查看答案**：点击"💡 点击查看答案与解析"展开',
        '- **进度统计**：顶部表格显示练习进度（需支持 localStorage 的编辑器）',
        '',
        '## 难度与类型',
        '',
        '- [单选] 单选题',
        '- [多选] 多选题',
        '- [判断] 判断题',
        '',
    ]
    return '\n'.join(lines)
