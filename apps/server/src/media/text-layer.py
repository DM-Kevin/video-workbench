"""只负责把文字绘制到指定大小的透明图片。文字从 JSON 读取，不进入命令行滤镜或脚本。"""
import json
import os
import sys
from PIL import Image, ImageDraw, ImageFont

# 优先选择系统中文字体。字号和定位由导演决定，放不下时提示调整，不能静默裁掉人名或数字。
font_file = next((p for p in (
    "/System/Library/Fonts/STHeiti Medium.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "C:/Windows/Fonts/msyh.ttc",
) if os.path.isfile(p)), None)
if not font_file:
    sys.exit("未找到中文系统字体，请安装 Noto Sans CJK")
with open(sys.argv[1], encoding="utf-8") as file:
    jobs = json.load(file)
for job in jobs:
    w, h, px = job["w"], job["h"], job["px"]
    image = Image.new("RGBA", (w, h))
    draw = ImageDraw.Draw(image)
    style = dict(font=ImageFont.truetype(font_file, px), align="center", spacing=round(px * 0.2))
    text = job["text"]
    x, y, right, bottom = draw.multiline_textbbox((0, 0), text, **style)
    if right - x > w or bottom - y > h:
        sys.exit("文字放不下，请减小字号、换行或放大文本框")
    draw.multiline_text(((w-right-x)//2, (h-bottom-y)//2), text, fill=job["color"], **style)
    image.save(job["file"])
