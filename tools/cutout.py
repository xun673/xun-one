# 立绘抠图 v2：从画面边缘播种，按「邻域颜色相似度」扩散出背景区域
# 相比 v1 的 HSV 类别规则，能正确处理渐变天空、暖色云与青绿山坡；
# 并通过「深色保护」避免侵蚀人物的帽子/裙子/描边。
# 用法： python tools/cutout.py <源图> <输出PNG> [--tol N] [--protect V] [--dilate N]
import argparse
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

DIRS = ((1, 0), (-1, 0), (0, 1), (0, -1))


def roll_mask(mask, dy, dx):
    m = np.roll(mask, (dy, dx), axis=(0, 1))
    if dy > 0: m[0, :] = False
    if dy < 0: m[-1, :] = False
    if dx > 0: m[:, 0] = False
    if dx < 0: m[:, -1] = False
    return m


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('dst')
    ap.add_argument('--tol', type=int, default=48, help='邻域颜色容差(0-255)')
    ap.add_argument('--protect', type=float, default=0.30, help='亮度低于此值视为人物深色，不侵蚀')
    ap.add_argument('--scale', type=int, default=2, help='下采样倍数(加速)')
    ap.add_argument('--iters', type=int, default=900, help='最大扩散迭代')
    ap.add_argument('--dilate', type=int, default=1)
    ap.add_argument('--feather', type=float, default=0.8)
    args = ap.parse_args()

    img = Image.open(args.src).convert('RGB')
    W, H = img.size
    s = max(1, args.scale)
    small = img.resize((max(1, W // s), max(1, H // s)), Image.LANCZOS)
    arr = np.asarray(small).astype(np.int16)

    # 深色保护：帽子/斗篷/描边等，扩散不允许进入
    vmax = arr.max(axis=-1) / 255.0
    ok = vmax >= args.protect

    mask = np.zeros(arr.shape[:2], bool)
    mask[0, :] = True
    mask[-1, :] = True
    mask[:, 0] = True
    mask[:, -1] = True

    for it in range(args.iters):
        new = mask.copy()
        for dy, dx in DIRS:
            nm = roll_mask(mask, dy, dx)
            if not nm.any():
                continue
            na = np.roll(arr, (dy, dx), axis=(0, 1))
            diff = np.abs(arr - na).max(axis=-1)
            new |= nm & (diff < args.tol) & ok
        if new.sum() == mask.sum():
            break
        mask = new

    # 回到原分辨率
    if s > 1:
        mask = ndimage.zoom(mask.astype(np.float32), s, order=1) > 0.5

    full = np.asarray(img).astype(np.int16)
    h, w = mask.shape[:2]
    if (h, w) != (H, W)[::-1]:
        mask = mask[:H, :W]

    bg = ndimage.binary_dilation(mask, iterations=args.dilate)
    alpha = np.where(bg, 0, 255).astype(np.uint8)
    alpha_img = Image.fromarray(alpha).filter(ImageFilter.GaussianBlur(args.feather))

    rgba = np.dstack([np.asarray(img), np.asarray(alpha_img)])
    out = Image.fromarray(rgba, 'RGBA')

    solid = np.asarray(alpha_img) > 12
    ys, xs = np.where(solid)
    if len(ys):
        pad = 6
        y0, y1 = max(0, ys.min() - pad), min(H, ys.max() + pad)
        x0, x1 = max(0, xs.min() - pad), min(W, xs.max() + pad)
        out = out.crop((x0, y0, x1, y1))

    out.save(args.dst)
    print('尺寸 %dx%d -> %dx%d | 迭代 %d | 背景 %.1f%% | 保留 %.1f%%' % (
        W, H, out.width, out.height, it + 1,
        bg.mean() * 100, 100 - bg.mean() * 100))


if __name__ == '__main__':
    main()
