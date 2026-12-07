from PIL import Image, ImageDraw
from pathlib import Path

out = Path(__file__).resolve().parent.parent / 'public'
for size, name, maskable in [(192, 'icon-192.png', False), (512, 'icon-512.png', False), (512, 'icon-maskable.png', True)]:
    scale = 4
    im = Image.new('RGB', (size * scale, size * scale), '#39332e')
    draw = ImageDraw.Draw(im)
    def p(x, y): return (int(x / 100 * size * scale), int(y / 100 * size * scale))
    def line(points, fill='#f7f3eb', width=2.2): draw.line([p(x, y) for x, y in points], fill=fill, width=int(width / 100 * size * scale), joint='curve')
    line([(26, 36), (74, 36), (74, 69), (26, 69), (26, 36), (50, 54), (74, 36)])
    line([(26, 69), (43, 49)])
    line([(74, 69), (57, 49)])
    line([(50, 22), (50, 29)], '#ccb08e', 2.4)
    line([(34, 25), (38, 31)], '#ccb08e', 2.4)
    line([(66, 25), (62, 31)], '#ccb08e', 2.4)
    im.resize((size, size), Image.Resampling.LANCZOS).save(out / name)
