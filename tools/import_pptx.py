# -*- coding: utf-8 -*-
"""把 .pptx 转成网页能直接播的素材。

浏览器不认识 .pptx —— 它是「作者格式」（一堆 XML + 资源打包成 zip），不是「显示格式」。
所以这里做的是**一次性的构建步骤**：PPT → 图片序列 / PDF，运行时不碰 PPT。

两种后端，自动挑能用的：
  1. PowerPoint COM（装了 Office 就用这个，保真度最高，能出逐页 PNG）
  2. LibreOffice（没 Office 时用，只能出 PDF）

用法：
    python tools/import_pptx.py "D:\\资料\\产品介绍.pptx" --name deck
    python tools/import_pptx.py "产品介绍.pptx" --name deck --to pdf
    python tools/import_pptx.py --check          # 只看这台机器能用哪个后端

输出：
    web/media/deck-1.png … deck-N.png     （--to png，默认）
    web/media/deck.pdf                    （--to pdf）
并在最后打印一段可以直接粘进 kb.js 的配置。
"""
import os
import re
import sys
import glob
import shutil
import subprocess
import tempfile

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MEDIA = os.path.join(BASE, 'web', 'media')

SOFFICE_CANDIDATES = [
    r'C:\Program Files\LibreOffice\program\soffice.exe',
    r'C:\Program Files (x86)\LibreOffice\program\soffice.exe',
]

PP_SAVE_AS_PDF = 32


def arg(flag, default=None):
    if flag in sys.argv:
        i = sys.argv.index(flag)
        if i + 1 < len(sys.argv):
            return sys.argv[i + 1]
    return default


def has_flag(flag):
    return flag in sys.argv


def find_soffice():
    for p in SOFFICE_CANDIDATES:
        if os.path.isfile(p):
            return p
    return shutil.which('soffice')


# ---------------------------------------------------------------- COM 后端

def _ppt_app():
    """拿到 PowerPoint 应用对象，拿不到就抛异常。"""
    import win32com.client
    try:
        import pythoncom
        pythoncom.CoInitialize()
    except Exception:
        pass
    return win32com.client.Dispatch('PowerPoint.Application')


def com_available():
    if os.name != 'nt':
        return False, '非 Windows'
    try:
        app = _ppt_app()
        ver = getattr(app, 'Version', '?')
        try:
            app.Quit()
        except Exception:
            pass
        return True, 'PowerPoint ' + str(ver)
    except Exception as e:
        return False, str(e)[:120]


def _open(ppt, path):
    # FileName, ReadOnly, Untitled, WithWindow
    return ppt.Presentations.Open(os.path.abspath(path), True, False, False)


def do_png(pptx, name, width, height, force):
    ok, info = com_available()
    if not ok:
        raise RuntimeError(
            'PNG 输出需要 PowerPoint。这台机器上不可用：%s\n'
            '  替代方案：改用 --to pdf（需要 LibreOffice），或手工在 PowerPoint 里\n'
            '  文件 → 导出 → 更改文件类型 → PNG，选「所有幻灯片」，宽 1920 高 1080。' % info)

    tmp = tempfile.mkdtemp(prefix='pptx_')
    print('用 PowerPoint 导出 %d×%d PNG…' % (width, height))
    ppt = _ppt_app()
    try:
        pres = _open(ppt, pptx)
        try:
            n = int(pres.Slides.Count)
            # Export 的宽高是像素；不传则按幻灯片原始尺寸出图
            pres.Export(tmp, 'PNG', width, height)
        finally:
            try:
                pres.Close()
            except Exception:
                pass
    finally:
        try:
            ppt.Quit()
        except Exception:
            pass

    files = sorted(glob.glob(os.path.join(tmp, '*.PNG')) + glob.glob(os.path.join(tmp, '*.png')), key=slide_key)
    if not files:
        raise RuntimeError('导出没有生成任何图片')

    if not os.path.isdir(MEDIA):
        os.makedirs(MEDIA)

    written = []
    for i, f in enumerate(files, 1):
        dst = os.path.join(MEDIA, '%s-%d.png' % (name, i))
        if os.path.exists(dst) and not force:
            print('  跳过已存在：%s' % os.path.basename(dst))
        else:
            shutil.copyfile(f, dst)
        written.append('media/%s-%d.png' % (name, i))
    shutil.rmtree(tmp, ignore_errors=True)
    print('  源文件 %d 页，导出 %d 张' % (n, len(files)))
    return written


def do_pdf(pptx, name, force):
    dst = os.path.join(MEDIA, '%s.pdf' % name)
    if not os.path.isdir(MEDIA):
        os.makedirs(MEDIA)

    ok, _ = com_available()
    if ok:
        print('用 PowerPoint 导出 PDF…')
        tmp = tempfile.mkdtemp(prefix='pptx_')
        out = os.path.join(tmp, 'out.pdf')
        ppt = _ppt_app()
        try:
            pres = _open(ppt, pptx)
            try:
                pres.SaveAs(out, PP_SAVE_AS_PDF)
            finally:
                try:
                    pres.Close()
                except Exception:
                    pass
        except Exception as e:
            print('  PowerPoint 导出失败（%s），改用 LibreOffice' % str(e)[:80])
        finally:
            try:
                ppt.Quit()
            except Exception:
                pass
        if os.path.isfile(out):
            shutil.copyfile(out, dst)
            shutil.rmtree(tmp, ignore_errors=True)
            return dst
        shutil.rmtree(tmp, ignore_errors=True)

    so = find_soffice()
    if not so:
        raise RuntimeError('PowerPoint 与 LibreOffice 都不可用，无法转 PDF')
    print('用 LibreOffice 导出 PDF…')
    tmp = tempfile.mkdtemp(prefix='pptx_')
    profile = os.path.join(tempfile.gettempdir(), 'lo_profile_import')
    cmd = [so, '--headless', '--norestore',
           '-env:UserInstallation=file:///' + profile.replace('\\', '/'),
           '--convert-to', 'pdf', '--outdir', tmp, pptx]
    p = subprocess.run(cmd, capture_output=True, timeout=300)
    produced = glob.glob(os.path.join(tmp, '*.pdf'))
    if not produced:
        msg = (p.stdout or b'').decode('utf-8', 'replace') + (p.stderr or b'').decode('utf-8', 'replace')
        raise RuntimeError('LibreOffice 转换失败：%s' % msg.strip()[:200])
    shutil.copyfile(produced[0], dst)
    shutil.rmtree(tmp, ignore_errors=True)
    return dst


def slide_key(path):
    m = re.search(r'(\d+)(?=\.[^.]+$)', os.path.basename(path))
    return int(m.group(1)) if m else 0


def kb_snippet(name, title, slides, kind='slides'):
    if kind == 'slides':
        body = '        kind: \'slides\',\n' \
               '        slides: [\n' + \
               ',\n'.join('          \'%s\'' % s for s in slides) + '\n' \
               '        ],\n' \
               '        poster: \'%s\',\n' \
               '        meta: \'%d 页 · 由 PPT 导出为图片\'' % (slides[0], len(slides))
    else:
        body = '        kind: \'pdf\',\n' \
               '        src: \'%s\',\n' \
               '        meta: \'PDF · 由 PPT 导出\'' % slides
    return (
        '把下面这段加到 web/kb.js 的 pages 里：\n\n'
        '    {\n'
        '      id: \'%s\',\n'
        '      no: \'M3\',\n'
        '      kicker: \'演示文稿\',\n'
        '      title: \'%s\',\n'
        '      summary: \'（一句话说明这份材料讲什么）\',\n'
        '      ask: \'看一下%s\',\n'
        '      say: \'把%s放出来\',\n'
        '      keys: [\'%s\', \'PPT\', \'演示文稿\'],\n'
        '      type: \'media\',\n'
        '      data: {\n'
        '%s\n'
        '      }\n'
        '    }\n' % (name, title, title, title, title, body)
    )


def do_index(name, title):
    """手工导出后收尾：扫描 web/media/<name>-N.png，排序并打印 kb.js 配置。"""
    files = glob.glob(os.path.join(MEDIA, name + '-*.png'))
    files = sorted(files, key=slide_key)
    if not files:
        raise RuntimeError('web/media 里没有 %s-*.png。先手工导出：\n'
                           '  PowerPoint → 文件 → 导出 → 更改文件类型 → PNG\n'
                           '  → 选「所有幻灯片」→ 宽 1920 高 1080 → 存到 web/media/，\n'
                           '  再把文件名改成 %s-1.png、%s-2.png …' % (name, name, name))
    slides = ['media/' + os.path.basename(f) for f in files]
    print('找到 %d 张：%s' % (len(slides), ', '.join(os.path.basename(s) for s in slides)))
    print('\n' + kb_snippet(name, title, slides))
    return slides


def main():
    if has_flag('--check'):
        ok, info = com_available()
        print('PowerPoint COM : ' + ('可用 · ' + info if ok else '不可用 · ' + info))
        so = find_soffice()
        print('LibreOffice    : ' + (so if so else '未安装'))
        print('输出目录       : ' + MEDIA)
        return 0

    src = None
    for a in sys.argv[1:]:
        if not a.startswith('--') and a.lower().endswith(('.pptx', '.ppt')):
            src = a
            break

    name = arg('--name') or (os.path.splitext(os.path.basename(src))[0] if src else '')
    name = re.sub(r'[^\w\-]+', '-', name).strip('-').lower() or 'deck'
    title = arg('--title', name)

    if has_flag('--index'):
        try:
            do_index(name, title)
        except Exception as e:
            print('失败：%s' % e)
            return 2
        return 0

    if not src:
        print(__doc__)
        return 1
    src = os.path.abspath(src)
    if not os.path.isfile(src):
        print('找不到文件：%s' % src)
        return 1

    to = arg('--to', 'png')
    width = int(arg('--width', '1920'))
    height = int(arg('--height', '1080'))
    force = has_flag('--force')

    try:
        if to == 'pdf':
            dst = do_pdf(src, name, force)
            print('\n生成：%s' % dst)
            print('\n' + kb_snippet(name, title, 'media/%s.pdf' % name, 'pdf'))
        else:
            slides = do_png(src, name, width, height, force)
            print('\n生成 %d 张：%s' % (len(slides), ', '.join(os.path.basename(s) for s in slides)))
            print('\n' + kb_snippet(name, title, slides))
    except Exception as e:
        print('\n失败：%s' % e)
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main())
