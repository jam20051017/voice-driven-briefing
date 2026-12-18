# -*- coding: utf-8 -*-
"""生成演示用的媒体素材：PPT 页图 + 宣传片 mp4。

输出到 web/media/
"""
import os, math
from PIL import Image, ImageDraw, ImageFont

W, H = 1920, 1080
PAPER = (246, 245, 241)
INK = (27, 31, 39)
INK2 = (92, 99, 112)
ACCENT = (229, 83, 61)
LINE = (219, 217, 210)

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'web', 'media')
os.makedirs(OUT, exist_ok=True)

F = 'C:/Windows/Fonts/msyh.ttc'
FB = 'C:/Windows/Fonts/msyhbd.ttc'


def font(size, bold=False):
    try:
        return ImageFont.truetype(FB if bold else F, size)
    except Exception:
        return ImageFont.load_default()


def canvas():
    im = Image.new('RGB', (W, H), PAPER)
    return im, ImageDraw.Draw(im)


def kicker(d, x, y, text):
    d.rectangle([x, y + 6, x + 26, y + 8], fill=ACCENT)
    d.text((x + 38, y), text, font=font(26), fill=ACCENT)


def footer(d, page, total, note):
    d.line([(120, H - 96), (W - 120, H - 96)], fill=LINE, width=2)
    d.text((120, H - 78), note, font=font(22), fill=INK2)


TOTAL = 5


def s1():
    im, d = canvas()
    kicker(d, 120, 300, '云启科技 · 2024')
    d.text((118, 350), '让数据成为', font=font(104, True), fill=INK)
    d.text((118, 470), '决策的起点', font=font(104, True), fill=INK)
    d.text((122, 610), '数据中台 · 智能风控 · 行业解决方案', font=font(34), fill=INK2)
    d.rectangle([120, 700, 236, 704], fill=ACCENT)
    d.text((122, 730), '2024 年度经营汇报', font=font(26), fill=INK2)
    # 右下角淡色圆环
    for r in (420, 330, 240):
        d.ellipse([W - 380 - r, H - 320 - r, W - 380 + r, H - 320 + r], outline=(232, 226, 220), width=2)
    footer(d, 1, TOTAL, '内部资料 · 请勿外传')
    im.save(os.path.join(OUT, 'deck-1.png'))


def s2():
    im, d = canvas()
    kicker(d, 120, 120, '三年增长')
    d.text((118, 160), '营收连续三年复合增长 41%', font=font(56, True), fill=INK)
    # 折线
    x0, y0, x1, y1 = 180, 780, 1200, 380
    d.line([(x0, y0), (x1, y0)], fill=LINE, width=2)
    vals = [3.2, 5.1, 8.9, 12.8]
    labels = ['2021', '2022', '2023', '2024']
    pts = []
    for i, v in enumerate(vals):
        x = x0 + i * ((x1 - x0) / (len(vals) - 1))
        y = y0 - (v / 14.0) * (y0 - y1)
        pts.append((x, y))
    d.line(pts, fill=ACCENT, width=5, joint='curve')
    for i, (x, y) in enumerate(pts):
        d.ellipse([x - 9, y - 9, x + 9, y + 9], fill=PAPER, outline=ACCENT, width=5)
        v = vals[i]
        t = '%.1f' % v
        tw = d.textlength(t, font=font(30, True))
        d.text((x - tw / 2, y - 58), t, font=font(30, True), fill=INK)
        lw = d.textlength(labels[i], font=font(24))
        d.text((x - lw / 2, y0 + 22), labels[i], font=font(24), fill=INK2)
    d.text((140, 846), '单位：亿元', font=font(22), fill=INK2)
    # 右侧要点
    items = [('41%', '三年复合增速'), ('68%', '标品收入占比'), ('96%', '客户续约率')]
    for i, (v, l) in enumerate(items):
        y = 300 + i * 150
        d.text((1360, y), v, font=font(64, True), fill=ACCENT)
        d.text((1360, y + 78), l, font=font(24), fill=INK2)
    footer(d, 2, TOTAL, '数据来源：2024 年度审计报告')
    im.save(os.path.join(OUT, 'deck-2.png'))


def s3():
    im, d = canvas()
    kicker(d, 120, 120, '标杆客户')
    d.text((118, 160), '星河银行：从 4.2 天到 11 分钟', font=font(52, True), fill=INK)
    rows = [
        ('合作范围', '全行数据中台 + 智能风控，覆盖 38 家分行、2200 万零售客户'),
        ('落地效果', '授信审批时长从 4.2 天压缩到 11 分钟，模型迭代从 6 周降到 3 天'),
        ('商业价值', '首年合同 8,600 万元，续约率 100%，已复制到 2 家同类银行'),
    ]
    y = 330
    for i, (h, t) in enumerate(rows):
        d.text((120, y), '0%d' % (i + 1), font=font(26, True), fill=ACCENT)
        d.text((200, y - 6), h, font=font(30, True), fill=INK)
        # 自动折行
        words = t
        maxw = 1400
        line = ''
        yy = y + 46
        for ch in words:
            if d.textlength(line + ch, font=font(26)) > maxw:
                d.text((200, yy), line, font=font(26), fill=INK2)
                line = ch
                yy += 42
            else:
                line += ch
        d.text((200, yy), line, font=font(26), fill=INK2)
        y = yy + 110
    footer(d, 3, TOTAL, '客户授权引用，已脱敏')
    im.save(os.path.join(OUT, 'deck-3.png'))


def s4():
    im, d = canvas()
    kicker(d, 120, 120, '产品矩阵')
    d.text((118, 160), '一个底座，三条产品线', font=font(56, True), fill=INK)
    cols = [
        ('数据中台', '统一采集、治理与资产目录', '58%'),
        ('智能风控', '实时决策引擎，毫秒级响应', '27%'),
        ('行业方案', '金融 / 能源两条纵深线', '15%'),
    ]
    w = 500
    for i, (h, t, p) in enumerate(cols):
        x = 120 + i * (w + 60)
        d.rectangle([x, 330, x + w, 760], outline=LINE, width=2)
        d.text((x + 40, 380), '0%d' % (i + 1), font=font(24, True), fill=ACCENT)
        d.text((x + 40, 420), h, font=font(40, True), fill=INK)
        # 折行
        line = ''
        yy = 500
        for ch in t:
            if d.textlength(line + ch, font=font(24)) > w - 80:
                d.text((x + 40, yy), line, font=font(24), fill=INK2)
                line = ch
                yy += 38
            else:
                line += ch
        d.text((x + 40, yy), line, font=font(24), fill=INK2)
        d.text((x + 40, 680), p, font=font(54, True), fill=ACCENT)
        d.text((x + 40 + d.textlength(p, font=font(54, True)) + 12, 706), '收入占比', font=font(20), fill=INK2)
    footer(d, 4, TOTAL, '口径：2024 年确认收入')
    im.save(os.path.join(OUT, 'deck-4.png'))


def s5():
    im, d = canvas()
    d.text((118, 400), '谢谢', font=font(120, True), fill=INK)
    d.rectangle([120, 560, 236, 564], fill=ACCENT)
    d.text((122, 596), '云启科技 · 数据与智能事业部', font=font(30), fill=INK2)
    for r in (300, 220):
        d.ellipse([W - 300 - r, 300 - r, W - 300 + r, 300 + r], outline=(232, 226, 220), width=2)
    footer(d, 5, TOTAL, '2024 年度经营汇报')
    im.save(os.path.join(OUT, 'deck-5.png'))


if __name__ == '__main__':
    s1(); s2(); s3(); s4(); s5()
    print('slides ok ->', OUT)
