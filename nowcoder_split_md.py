# -*- coding: utf-8 -*-
"""
nowcoder_split_md.py — 对牛客题库 Markdown 做分册切片
===================================================

背景：
  nowcoder_data/output/*.md 由 nowcoder_crawler.py 生成，早期版本把一个标签的全部
  题目写进单个文件，导致 Java.md / 操作系统.md 等文件达到 1.4 万行、2.4 MB，
  Obsidian 打开和编辑都很吃力。

本脚本对**已存在的** Markdown 做原地切片（不碰 JSON、不重新生成题目内容），
因此手工改过的题目（如 SQL.md 里勾选的选项、被替换过的解析文字）会原样保留。

分册规则（与 nowcoder_md_parts.py 保持一致）：
  - 单册题数上限 300
  - 均衡切分：份数 = ceil(总数 / 300)，每份 = ceil(总数 / 份数)
  - 命名：{slug}-01.md / {slug}-02.md ...
  - 题号与锚点全局连续，q-{slug}-{题号} 在任何分册里都指向同一题
  - 每份都有独立的文档头、进度统计表、目录、上下篇导航

用法：
  python nowcoder_split_md.py --dry-run     # 只报告将要发生的拆分
  python nowcoder_split_md.py               # 执行拆分并重建 README.md 索引

幂等性：
  - 已经分过册的标签会按当前分册内容重新合并再切分，因此对分册文件的后续手工
    修改不会丢失；重复执行结果稳定
  - 单文件且题数 ≤ 300 的标签完全不动
"""

import argparse
import os
import re
import sys
from datetime import datetime

# python -I 模式下脚本所在目录不在 sys.path 里，手动补上
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# Windows 控制台默认 GBK，输出 emoji 会报错
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding='utf-8', errors='replace')
    except (AttributeError, ValueError):
        pass

from nowcoder_md_parts import (
    INDEX_FILENAME,
    MAX_QUESTIONS_PER_FILE,
    build_header,
    build_index_readme,
    build_toc_heading,
    build_toc_tail,
    part_filename,
    split_ranges,
)

# 与题目锚点同构的 slug（从首个锚点反推，比从标题更可靠）
ANCHOR_RE = re.compile(r'<a id="q-(?P<slug>[^"]+)-(\d+)"></a>')
TOC_ENTRY_RE = re.compile(r'^(?P<num>\d+)\.\s')
H1_RE = re.compile(r'^#\s+📝\s+(?P<tag>.+?)\s+专项练习', re.M)
DATE_RE = re.compile(r'^>\s*共\s+(?P<total>\d+)\s+题\s*｜.*?｜\s*(?P<date>\d{4}-\d{2}-\d{2})\s*$', re.M)


def read_text(path):
    """读文件并统一为 LF 换行；同时返回原始换行符类型。"""
    raw = open(path, 'rb').read()
    eol = '\r\n' if b'\r\n' in raw else '\n'
    return raw.decode('utf-8').replace('\r\n', '\n'), eol

def parse_doc(text):
    """解析一个题集 Markdown。

    返回 (tag, slug, date, toc_entries, blocks)：
      - blocks[i] 是第 i+1 题的完整正文（含末尾的 --- 分隔线）
      - toc_entries 是 {题号: 目录行}
    """
    anchors = list(ANCHOR_RE.finditer(text))
    if not anchors:
        return None

    slug = anchors[0].group('slug')

    h1 = H1_RE.search(text)
    tag = h1.group('tag') if h1 else slug
    dm = DATE_RE.search(text)
    date_str = dm.group('date') if dm else ''

    # --- 目录区块：从「## 📑 目录」到首个锚点之前 ---
    toc_head = text.find('## 📑 目录')
    toc_region = text[toc_head if toc_head != -1 else 0:anchors[0].start()]

    toc_entries = {}
    for line in toc_region.split('\n'):
        m = TOC_ENTRY_RE.match(line)
        if m:
            toc_entries[int(m.group('num'))] = line

    # --- 题目区块：按锚点切分 ---
    blocks = {}
    for i, a in enumerate(anchors):
        end = anchors[i + 1].start() if i + 1 < len(anchors) else len(text)
        blocks[int(a.group(2))] = text[a.start():end]

    return tag, slug, date_str, toc_entries, blocks


def write_text(path, text, eol):
    data = text.encode('utf-8')
    if eol == '\r\n':
        data = data.replace(b'\n', b'\r\n')
    with open(path, 'wb') as f:
        f.write(data)


def build_part(tag, slug, date_str, total, toc_entries, blocks, part_idx, part_count,
               start, end):
    """组装一份分册的完整文本（LF 换行）。"""
    lines = build_header(tag, slug, part_idx, part_count, start, end, total, date_str)

    lines += build_toc_heading()
    for n in range(start, end + 1):
        entry = toc_entries.get(n)
        if entry is None:
            raise ValueError(f'{slug} 目录缺少第 {n} 题条目')
        lines.append(entry)
    lines += build_toc_tail()

    # 每题正文原样保留，仅统一块尾换行
    body = ''.join(blocks[n].rstrip('\n') + '\n\n' for n in range(start, end + 1))
    body = body.rstrip('\n') + '\n'

    # lines 以 ['---', ''] 结尾，join 后末尾已有换行，再补一个空行接正文
    return '\n'.join(lines) + '\n' + body


def group_by_slug(out_dir):
    """把输出目录里的题集文件按 slug 分组。

    返回 {slug: {'files': [...], 'tag': ..., 'date': ..., 'toc': {...}, 'blocks': {...}}}
    """
    groups = {}
    for name in sorted(os.listdir(out_dir)):
        if not name.endswith('.md') or name == INDEX_FILENAME:
            continue
        path = os.path.join(out_dir, name)
        text, eol = read_text(path)
        parsed = parse_doc(text)
        if not parsed:
            continue
        tag, slug, date_str, toc_entries, blocks = parsed
        g = groups.setdefault(slug, {
            'slug': slug, 'tag': tag, 'date': date_str, 'eol': eol,
            'files': [], 'toc': {}, 'blocks': {},
        })
        # 换行符以组内第一个 CRLF 文件为准，避免反复重跑时把 CRLF 降级成 LF
        if eol == '\r\n':
            g['eol'] = '\r\n'
        g['files'].append(name)
        # 目录条目与题目正文：后写的文件不覆盖先写的（先写的优先）
        for k, v in toc_entries.items():
            g['toc'].setdefault(k, v)
        for k, v in blocks.items():
            g['blocks'].setdefault(k, v)
    return groups


def process_group(g, out_dir, dry_run):
    """处理一个 slug 分组，返回 (动作, 说明, [(文件名, 题数, 起, 止)])。"""
    slug = g['slug']
    blocks = g['blocks']
    total = len(blocks)
    files = g['files']

    if total <= MAX_QUESTIONS_PER_FILE and len(files) == 1:
        return 'keep', f'{total} 题 ≤ {MAX_QUESTIONS_PER_FILE}，保持原样', []

    ranges = split_ranges(total, MAX_QUESTIONS_PER_FILE)
    part_count = len(ranges)

    wanted = [part_filename(slug, i, part_count) for i in range(1, part_count + 1)]
    stale = [f for f in files if f not in wanted]

    if not dry_run:
        for part_idx, (start, end) in enumerate(ranges, 1):
            content = build_part(g['tag'], slug, g['date'], total, g['toc'], g['blocks'],
                                 part_idx, part_count, start, end)
            write_text(os.path.join(out_dir, wanted[part_idx - 1]), content, g['eol'])
        # 全部写成功后再删除多余文件
        for name in stale:
            os.remove(os.path.join(out_dir, name))

    action = 'split' if part_count > 1 else 'merge'
    detail = f'{total} 题 -> {part_count} 份'
    if stale:
        detail += f'（清理 {", ".join(stale)}）'
    parts = [(wanted[i], e - s + 1, s, e) for i, (s, e) in enumerate(ranges)]
    return action, detail, parts


def collect_index(out_dir):
    """扫描输出目录，按标签分组，整理成 README 索引所需的行。"""
    by_tag = {}
    for name in sorted(os.listdir(out_dir)):
        if not name.endswith('.md') or name == INDEX_FILENAME:
            continue
        path = os.path.join(out_dir, name)
        text, _ = read_text(path)
        parsed = parse_doc(text)
        if not parsed:
            continue
        tag, slug, _, _, blocks = parsed
        nums = sorted(blocks)
        by_tag.setdefault(tag, []).append({
            'tag': tag,
            'filename': name,
            'count': len(nums),
            'start': nums[0],
            'end': nums[-1],
            'slug': slug,
        })

    rows = []
    for tag in sorted(by_tag):
        parts = sorted(by_tag[tag], key=lambda r: r['start'])
        part_count = len(parts)
        for i, r in enumerate(parts, 1):
            r['part_idx'] = i
            r['part_count'] = part_count
            rows.append(r)
    return rows


def main():
    parser = argparse.ArgumentParser(
        description='把超过 300 题的牛客题集 Markdown 拆成多个分册')
    parser.add_argument('--dir', default=os.path.join(
        os.path.dirname(os.path.abspath(__file__)), 'nowcoder_data', 'output'),
        help='Markdown 输出目录（默认 nowcoder_data/output）')
    parser.add_argument('--dry-run', action='store_true', help='只报告，不写文件')
    args = parser.parse_args()

    out_dir = args.dir
    if not os.path.isdir(out_dir):
        print(f'❌ 目录不存在: {out_dir}')
        return 1

    groups = group_by_slug(out_dir)
    print(f'📂 扫描 {len(groups)} 个题集\n')

    for slug in sorted(groups):
        g = groups[slug]
        action, detail, parts = process_group(g, out_dir, args.dry_run)
        if action == 'keep':
            print(f'  ✅ {g["files"][0]}: {detail}')
        else:
            print(f'  ✂️  {", ".join(g["files"])}: {detail}')
            for fn, cnt, s, e in parts:
                print(f'      {fn}  {cnt} 题  ({s}-{e})')

    if args.dry_run:
        print('\n(dry-run，未写入任何文件)')
        return 0

    rows = collect_index(out_dir)
    readme = build_index_readme(rows, datetime.now().strftime('%Y-%m-%d'))
    write_text(os.path.join(out_dir, INDEX_FILENAME), readme, '\n')
    print(f'\n📇 已重建 {INDEX_FILENAME}（{len(rows)} 个文件）')
    return 0


if __name__ == '__main__':
    sys.exit(main())
