"""产生网页图标 favicon.ico（蓝底白色礼堂）。只用 Python 标准库，不用装任何东西。

用法（在项目文件夹执行）：python scripts/make_favicon.py
产生的 favicon.ico 放在项目根目录；改颜色或图形后重新执行，再提交、推上 GitHub main。
"""
from __future__ import annotations

import os
import struct
import zlib

BG = (0x2F, 0x6F, 0xED)  # 跟矩阵总表的 --accent 同色
FG = (0xFF, 0xFF, 0xFF)
SIZES = [16, 32, 48, 64, 256]
SS = 4  # 每个像素取 4×4 个点算覆盖率（抗锯齿）


def in_round_rect(x: float, y: float, x0: float, y0: float, x1: float, y1: float, r: float) -> bool:
    if not (x0 <= x <= x1 and y0 <= y <= y1):
        return False
    cx = min(max(x, x0 + r), x1 - r)
    cy = min(max(y, y0 + r), y1 - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def in_triangle(x: float, y: float, a: tuple, b: tuple, c: tuple) -> bool:
    def side(p, q):
        return (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])
    s1, s2, s3 = side(a, b), side(b, c), side(c, a)
    return (s1 >= 0 and s2 >= 0 and s3 >= 0) or (s1 <= 0 and s2 <= 0 and s3 <= 0)


def in_rect(x: float, y: float, x0: float, y0: float, x1: float, y1: float) -> bool:
    return x0 <= x <= x1 and y0 <= y <= y1


def shape(x: float, y: float) -> int:
    """在 64×64 的座标里：0 = 透明，1 = 蓝底，2 = 白色礼堂"""
    if not in_round_rect(x, y, 0, 0, 64, 64, 14):
        return 0
    building = (
        in_triangle(x, y, (32, 9), (8, 23), (56, 23))   # 屋顶三角
        or in_rect(x, y, 11, 24, 53, 28)                 # 横梁
        or in_rect(x, y, 15, 31, 22, 46)                 # 三根柱子
        or in_rect(x, y, 28.5, 31, 35.5, 46)
        or in_rect(x, y, 42, 31, 49, 46)
        or in_rect(x, y, 11, 48, 53, 51.5)               # 两级台阶
        or in_rect(x, y, 7, 53, 57, 56.5)
    )
    return 2 if building else 1


def render(size: int) -> bytes:
    rows = []
    step = 64.0 / size
    for py in range(size):
        row = bytearray([0])  # PNG 每行前面的过滤类型
        for px in range(size):
            bg = fg = 0
            for sy in range(SS):
                for sx in range(SS):
                    k = shape((px + (sx + 0.5) / SS) * step, (py + (sy + 0.5) / SS) * step)
                    if k == 1:
                        bg += 1
                    elif k == 2:
                        fg += 1
            total = SS * SS
            cover = bg + fg
            if cover == 0:
                row += bytes(4)
                continue
            rgb = [round((BG[i] * bg + FG[i] * fg) / cover) for i in range(3)]
            row += bytes(rgb + [round(255 * cover / total)])
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9))
            + chunk(b"IEND", b""))


def build_ico(pngs: list[tuple[int, bytes]]) -> bytes:
    header = struct.pack("<HHH", 0, 1, len(pngs))
    offset = 6 + 16 * len(pngs)
    entries, blobs = b"", b""
    for size, data in pngs:
        dim = 0 if size >= 256 else size
        entries += struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(data), offset)
        offset += len(data)
        blobs += data
    return header + entries + blobs


if __name__ == "__main__":
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out = os.path.join(root, "favicon.ico")
    with open(out, "wb") as f:
        f.write(build_ico([(s, render(s)) for s in SIZES]))
    print("已产生：" + out)
