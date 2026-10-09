# 抠图 v3：针对棋盘格"假透明"背景。低饱和亮色=背景；只删边缘连通分量；
# 再只保留最大前景分量（清除水印与碎片）。用法： python tools/cutout2.py <src> <dst>
import argparse
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage


def rgb_to_hsv(arr):
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    mx = np.max(arr, axis=-1)
    mn = np.min(arr, axis=-1)
    diff = mx - mn + 1e-9
    hue = np.zeros_like(mx)
    m = mx == r
    hue[m] = ((g - b)[m] / diff[m]) % 6
    m = (mx == g) & (mx != r)
    hue[m] = ((b - r)[m] / diff[m]) + 2
    m = (mx == b) & (mx != r) & (mx != g)
    hue[m] = ((r - g)[m] / diff[m]) + 4
    return hue * 60, np.where(mx > 0, diff / (mx + 1e-9), 0), mx


ap = argparse.ArgumentParser()
ap.add_argument('src')
ap.add_argument('dst')
ap.add_argument('--vmin', type=float, default=0.68)
ap.add_argument('--smax', type=float, default=0.14)
ap.add_argument('--dilate', type=int, default=1)
ap.add_argument('--feather', type=float, default=0.8)
args = ap.parse_args()

img = Image.open(args.src).convert('RGB')
a = np.asarray(img).astype(np.float32) / 255.0
hue, s, v = rgb_to_hsv(a)
h, w = s.shape

checker = (s <= args.smax) & (v >= args.vmin)
lab, n = ndimage.label(checker)
edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
edge = edge[edge != 0]
bg = np.isin(lab, edge)

fg = ~ndimage.binary_dilation(bg, iterations=args.dilate)
flab, fn = ndimage.label(fg)
if fn > 0:
    sizes = ndimage.sum(fg, flab, range(1, fn + 1))
    fg = flab == (int(np.argmax(sizes)) + 1)
    print('前景分量 %d 个，保留最大 %d px' % (fn, int(sizes.max())))

alpha = np.where(fg, 255, 0).astype(np.uint8)
alpha_img = Image.fromarray(alpha).filter(ImageFilter.GaussianBlur(args.feather))
out = Image.fromarray(np.dstack([np.asarray(img), np.asarray(alpha_img)]), 'RGBA')

solid = np.asarray(alpha_img) > 12
ys, xs = np.where(solid)
if len(ys):
    pad = 6
    out = out.crop((max(0, xs.min() - pad), max(0, ys.min() - pad),
                    min(w, xs.max() + pad), min(h, ys.max() + pad)))
out.save(args.dst)
print('尺寸 %dx%d -> %dx%d | 背景 %.1f%% | 保留 %.1f%%' % (
    w, h, out.width, out.height, bg.mean() * 100, fg.mean() * 100))
