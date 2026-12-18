# -*- coding: utf-8 -*-
"""安装 / 卸载开机自启。

写一个 .vbs 到「启动」文件夹，登录时无窗口拉起 start.bat。
用 Python 写文件是为了绕开中文路径在批处理里的编码问题。
"""
import os
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
NAME = '云启助手.vbs'

VBS = '''Set sh = CreateObject("WScript.Shell")
sh.Run """{bat}""", 0, False
'''


def startup_dir():
    appdata = os.environ.get('APPDATA') or os.path.expanduser('~\\AppData\\Roaming')
    return os.path.join(appdata, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup')


def install():
    bat = os.path.join(BASE, 'start.bat')
    if not os.path.isfile(bat):
        print('找不到 start.bat：%s' % bat)
        return 1

    d = startup_dir()
    if not os.path.isdir(d):
        print('找不到启动文件夹：%s' % d)
        return 1

    dest = os.path.join(d, NAME)
    with open(dest, 'w', encoding='utf-16-le') as f:
        f.write('\ufeff' + VBS.format(bat=bat))
    print('已安装开机自启：%s' % dest)
    return 0


def remove():
    dest = os.path.join(startup_dir(), NAME)
    if os.path.isfile(dest):
        os.remove(dest)
        print('已取消开机自启：%s' % dest)
    else:
        print('本来就没装：%s' % dest)
    return 0


if __name__ == '__main__':
    sys.exit(remove() if '--remove' in sys.argv else install())
