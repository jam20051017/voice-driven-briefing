# -*- coding: utf-8 -*-
"""云启助手 · 桌面启动器

做三件事：
1. 在本机起一个静态服务（麦克风必须走 http://127.0.0.1，file:// 会被浏览器禁用）
2. 用 Edge / Chrome 的应用模式全屏打开，没有地址栏、没有标签页，看起来就是一个桌面程序
3. 常驻，等下一次打开

用法：
    python app.py                # 全屏（默认）
    python app.py --kiosk        # 更严格的 kiosk（连 F11 都按不动）
    python app.py --window       # 窗口模式，方便调试
    python app.py --diag         # 打开环境体检页（窗口模式）
    python app.py --port 8899
    python app.py --no-browser   # 只起服务
"""
import os
import sys
import time
import subprocess

# 嵌入式 Python 是隔离模式，脚本目录不在 sys.path 里，手动补上
BASE = os.path.dirname(os.path.abspath(__file__))
if BASE not in sys.path:
    sys.path.insert(0, BASE)

import serve

LOG = os.path.join(BASE, 'log.txt')
PID = os.path.join(BASE, '.pid')

BROWSERS = [
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    r'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
    r'C:\Program Files\Google\Chrome\Application\chrome.exe',
    r'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
    os.path.expandvars(r'%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe'),
]


def log(msg):
    line = '[%s] %s' % (time.strftime('%Y-%m-%d %H:%M:%S'), msg)
    try:
        with open(LOG, 'a', encoding='utf-8') as f:
            f.write(line + '\n')
    except Exception:
        pass
    try:
        print(line)
    except Exception:
        pass


def find_browser():
    for p in BROWSERS:
        if p and os.path.isfile(p):
            return p
    return None


def web_root():
    for name in ('web', os.path.join('..', 'web')):
        p = os.path.abspath(os.path.join(BASE, name))
        if os.path.isfile(os.path.join(p, 'index.html')):
            return p
    return os.path.abspath(os.path.join(BASE, '..', 'web'))


def arg_value(flag, default=None):
    if flag in sys.argv:
        i = sys.argv.index(flag)
        if i + 1 < len(sys.argv):
            return sys.argv[i + 1]
    return default


def open_browser(port, url):
    exe = find_browser()
    if not exe:
        log('没找到 Edge / Chrome，用系统默认浏览器打开（没有全屏效果）')
        os.startfile(url)
        return 0

    flags = [
        exe,
        '--app=' + url,
        '--user-data-dir=' + os.path.join(BASE, 'profile'),
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-infobars',
        '--disable-session-crashed-bubble',
        '--disable-features=Translate,TranslateUI,CalculateNativeWinOcclusion',
        '--autoplay-policy=no-user-gesture-required',
        '--use-fake-ui-for-media-stream',   # 麦克风免授权，无人值守必备
        '--disable-pinch',
        '--overscroll-history-navigation=0',
        '--check-for-update-interval=31536000',
    ]

    if '--kiosk' in sys.argv:
        flags.append('--kiosk')
    elif '--window' in sys.argv or diag:
        flags += ['--window-size=1440,1200', '--window-position=60,20']
    else:
        flags.append('--start-fullscreen')

    log('启动浏览器：%s' % exe)
    log('参数：%s' % ' '.join(flags[1:]))
    try:
        subprocess.Popen(flags, close_fds=True)
    except Exception as e:
        log('启动浏览器失败：%s' % e)
        return 1
    return 0


def main():
    port = int(arg_value('--port', '8899'))
    diag = '--diag' in sys.argv
    url = 'http://127.0.0.1:%d/%s' % (port, 'diag.html' if diag else 'index.html')

    root = web_root()
    if not os.path.isfile(os.path.join(root, 'index.html')):
        log('找不到页面目录：%s' % root)
        return 1

    # 已经在跑就直接开窗口，不重复起服务
    already = False
    try:
        serve.serve(root, port)
    except OSError:
        already = True
        log('端口 %d 已被占用，视为已在运行，只打开页面' % port)

    if already:
        open_browser(port, url)
        return 0

    try:
        with open(PID, 'w') as f:
            f.write(str(os.getpid()))
    except Exception:
        pass

    if '--no-browser' in sys.argv:
        log('服务已启动（--no-browser）：%s' % url)
        while True:
            time.sleep(3600)

    open_browser(port, url)

    log('就绪：%s' % url)
    # 常驻：浏览器关掉后服务还在，下次再开也能用
    while True:
        time.sleep(3600)


if __name__ == '__main__':
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(0)
