#!/usr/bin/env python3
"""
生成「简体专用字表」与「简体→繁体对照」。

原理：
  1) 候选：全部 CJK 汉字做 简→繁 转换，字形变了的即为候选（简体专用字）。
  2) 剔除两类会误报的字：
     a) 繁体本来就就这么写（游 in 上游/游泳、着 in 着急、只 in 一只、里 in 公里）
        —— 在「简→繁词组表」里出现过「转换前后完全一样」的词，那些字就是。
     b) 一简对多繁（发 in 头发→頭髮、划 in 划一划→劃一劃）
        —— 同一个简体字在不同词对应不同繁体字（目标字与默认转换结果不同），字形判断不可靠。
     宁可漏检也不误报：误报会让人白改。
  3) 其余字入表，并记录 简体→繁体 对照（给提示用）。

用法（需要 opencc）：
    pip install opencc-python-reimplemented
    python3 scripts/tools/gen-simp-table.py            # 打印统计
    python3 scripts/tools/gen-simp-table.py --write scripts/lib/rules.mjs

说明：这是生成物，不要手改 rules.mjs 里的表；要改就改本脚本后重新生成。
"""
import sys
import re
import os
import glob

try:
    from opencc import OpenCC
except ImportError:
    print('需要 opencc：pip install opencc-python-reimplemented', file=sys.stderr)
    sys.exit(2)

S2T = OpenCC('s2t')
PKG = os.path.dirname(__import__('opencc').__file__)

def dict_path(name):
    hits = glob.glob(os.path.join(PKG, '**', name), recursive=True)
    return hits[0] if hits else None

def read_pairs(path):
    out = []
    if not path:
        return out
    with open(path, 'r', encoding='utf-8') as f:
        for line in f:
            parts = line.rstrip('\n').split('\t')
            if len(parts) >= 2:
                out.append((parts[0], parts[1]))
    return out

def only_chinese(s):
    return all('\u4e00' <= c <= '\u9fff' for c in s)

# STPhrases.txt 在本包里是「简→繁」词组表
legit = set()   # 繁体本来就这么写的字（词条转换前后完全一样）
ctx = set()     # 一简对多繁（目标字与默认转换结果不同）
for src, dst in read_pairs(dict_path('STPhrases.txt')):
    if src == dst and len(src) >= 2:
        legit.update(src)
    for i, ch in enumerate(src):
        if i >= len(dst):
            continue
        if dst[i] != ch and dst[i] != S2T.convert(ch):
            ctx.add(ch)

simp_only = []
pairs = []
skipped = []
for code in range(0x4e00, 0xa000):
    ch = chr(code)
    t = S2T.convert(ch)
    if t == ch or len(t) != 1 or not only_chinese(t):
        continue
    if ch in legit or ch in ctx:
        skipped.append(ch)
        continue
    simp_only.append(ch)
    pairs.append(ch + t)

simp_str = ''.join(simp_only)
pairs_str = ''.join(pairs)
SKIP = ''.join(skipped)

if '--write' in sys.argv:
    path = sys.argv[sys.argv.index('--write') + 1]
    with open(path, 'r', encoding='utf-8') as f:
        src = f.read()
    src = re.sub(r"export const SIMP_ONLY = '[^']*';",
                 "export const SIMP_ONLY = '" + simp_str + "';", src)
    src = re.sub(r"const SIMP_PAIRS = '[^']*';",
                 "const SIMP_PAIRS = '" + pairs_str + "';", src)
    src = re.sub(r"export const SIMP_SKIPPED = '[^']*';",
                 "export const SIMP_SKIPPED = '" + SKIP + "';", src)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(src)
    print('已写入', path)

print('简体专用字（会报警）：' + str(len(simp_only)) + ' 个')
print('剔除（繁体本来就这么写 / 一简对多繁）：' + str(len(skipped)) + ' 个')
for probe in '蜗壳叶游划发干里后吓着只云':
    t = S2T.convert(probe)
    mark = '会报警' if probe in simp_only else ('剔除' if probe in skipped else '繁简同形')
    print('  ' + probe + ' -> ' + t + '  [' + mark + ']')
