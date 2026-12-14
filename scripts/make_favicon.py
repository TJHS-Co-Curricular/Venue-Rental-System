"""产生网页图标（ico + png）。只用 Python 标准库，不用装任何东西。

用法（在项目文件夹执行）：python scripts/make_favicon.py
产生在项目根目录：
  assets/favicon.ico / favicon.png      管理端（蓝底白色礼堂）
  favicon-table.ico / favicon-table.png 矩阵总表（绿底：礼堂屋顶 + 场地 × 日期的格子）
  favicon-view.ico / favicon-view.png   日历视图（青底：月历纸 + 礼堂）
改颜色或图形后重新执行，再把文件放到 CCA-LOGO 仓库推上 main。
"""
from __future__ import annotations

import os
import struct
import zlib
from typing import Callable, Optional

Color = tuple[int, int, int]
Shape = Callable[[float, float], Optional[Color]]

WHITE: Color = (0xFF, 0xFF, 0xFF)
BLUE: Color = (0x2F, 0x6F, 0xED)    # 管理端：跟矩阵总表的 --accent 同色
GREEN: Color = (0x19, 0x87, 0x54)   # 矩阵总表：跟管理端「总表视图」按钮同色系
CYAN: Color = (0x08, 0x91, 0xB2)    # 日历视图：跟管理端「日历视图」按钮同色系
CYAN_DARK: Color = (0x15, 0x5E, 0x75)
YELLOW: Color = (0xFD, 0xE0, 0x47)  # 矩阵里「有借用」的格子
ORANGE: Color = (0xFB, 0x92, 0x3C)

ICO_SIZES = [16, 32, 48, 64, 256]
PNG_SIZE = 512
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


def in_tile(x: float, y: float) -> bool:
    """所有图标共用的圆角方块外框（64×64 座标）"""
    return in_round_rect(x, y, 0, 0, 64, 64, 14)


# ---------- 三个图标的图形：在 64×64 座标里回传颜色，None = 透明 ----------

def shape_admin(x: float, y: float) -> Optional[Color]:
    """管理端：蓝底白色礼堂"""
    if not in_tile(x, y):
        return None
    building = (
        in_triangle(x, y, (32, 9), (8, 23), (56, 23))   # 屋顶三角
        or in_rect(x, y, 11, 24, 53, 28)                 # 横梁
        or in_rect(x, y, 15, 31, 22, 46)                 # 三根柱子
        or in_rect(x, y, 28.5, 31, 35.5, 46)
        or in_rect(x, y, 42, 31, 49, 46)
        or in_rect(x, y, 11, 48, 53, 51.5)               # 两级台阶
        or in_rect(x, y, 7, 53, 57, 56.5)
    )
    return WHITE if building else BLUE


# 矩阵：3 × 3 的格子，几格上色表示「有借用」
GRID_X0, GRID_X1, GRID_Y0, GRID_Y1, GRID_LINE = 9, 55, 23, 57, 3.5
GRID_FILLED = {(0, 0): YELLOW, (1, 2): YELLOW, (2, 1): ORANGE}


def shape_table(x: float, y: float) -> Optional[Color]:
    """矩阵总表：绿底，礼堂屋顶下面是「场地 × 日期」的格子"""
    if not in_tile(x, y):
        return None
    if in_triangle(x, y, (32, 7), (9, 20.5), (55, 20.5)):
        return WHITE
    if not in_rect(x, y, GRID_X0, GRID_Y0, GRID_X1, GRID_Y1):
        return GREEN
    cell_w = (GRID_X1 - GRID_X0 - 4 * GRID_LINE) / 3
    cell_h = (GRID_Y1 - GRID_Y0 - 4 * GRID_LINE) / 3
    for row in range(3):
        cy0 = GRID_Y0 + GRID_LINE + row * (cell_h + GRID_LINE)
        for col in range(3):
            cx0 = GRID_X0 + GRID_LINE + col * (cell_w + GRID_LINE)
            if in_rect(x, y, cx0, cy0, cx0 + cell_w, cy0 + cell_h):
                return GRID_FILLED.get((row, col), GREEN)
    return WHITE  # 格线


def shape_view(x: float, y: float) -> Optional[Color]:
    """日历视图：青底，白色月历纸（上面两个吊环），纸上一座小礼堂"""
    if not in_tile(x, y):
        return None
    if in_round_rect(x, y, 18.5, 7, 24.5, 19, 2.5) or in_round_rect(x, y, 39.5, 7, 45.5, 19, 2.5):
        return WHITE  # 吊环
    if not in_round_rect(x, y, 9, 13, 55, 57, 6):
        return CYAN
    if y < 24:
        return CYAN_DARK  # 月历的标题列
    building = (
        in_triangle(x, y, (32, 28), (16, 37), (48, 37))
        or in_rect(x, y, 19.5, 39.5, 24.5, 48)
        or in_rect(x, y, 29.5, 39.5, 34.5, 48)
        or in_rect(x, y, 39.5, 39.5, 44.5, 48)
        or in_rect(x, y, 16, 49.5, 48, 52.5)
    )
    return CYAN if building else WHITE


# ---------- 画图与存档 ----------

def render(shape: Shape, size: int) -> bytes:
    """把图形画成 size × size 的 PNG（RGBA）"""
    rows = []
    step = 64.0 / size
    total = SS * SS
    for py in range(size):
        row = bytearray([0])  # PNG 每行前面的过滤类型
        for px in range(size):
            acc = [0, 0, 0]
            cover = 0
            for sy in range(SS):
                for sx in range(SS):
                    c = shape((px + (sx + 0.5) / SS) * step, (py + (sy + 0.5) / SS) * step)
                    if c is None:
                        continue
                    cover += 1
                    for i in range(3):
                        acc[i] += c[i]
            if cover == 0:
                row += bytes(4)
                continue
            row += bytes([round(acc[i] / cover) for i in range(3)] + [round(255 * cover / total)])
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(tag: bytes, data: bytes) -> bytes:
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


ICONS: list[tuple[str, Shape]] = [
    ("favicon", shape_admin),
    ("favicon-table", shape_table),
    ("favicon-view", shape_view),
]

if __name__ == "__main__":
    root = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets")
    for name, shape in ICONS:
        ico = os.path.join(root, name + ".ico")
        with open(ico, "wb") as f:
            f.write(build_ico([(s, render(shape, s)) for s in ICO_SIZES]))
        png = os.path.join(root, name + ".png")
        with open(png, "wb") as f:
            f.write(render(shape, PNG_SIZE))
        print("已产生：" + ico + "、" + name + ".png")
