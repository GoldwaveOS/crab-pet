import sys, os
from PIL import Image, ImageDraw
d = sys.argv[1]; out = sys.argv[2]
names = sys.argv[3:]
imgs = []
for n in names:
    im = Image.open(os.path.join(d, n + '.png')).convert('RGBA')
    bg = Image.new('RGBA', im.size, (58, 64, 74, 255)); bg.alpha_composite(im)
    bg = bg.crop((0, 90, 320, 390))
    ImageDraw.Draw(bg).text((6, 4), n, fill=(255, 255, 255, 255))
    imgs.append(bg)
cols = 5; rows = (len(imgs) + cols - 1) // cols
sheet = Image.new('RGBA', (320 * cols, 300 * rows), (0, 0, 0, 255))
for i, im in enumerate(imgs): sheet.paste(im, ((i % cols) * 320, (i // cols) * 300))
sheet.convert('RGB').save(out)
