# -*- coding: utf-8 -*-
"""极简静态服务器。

两个关键点：
1. 支持 Range —— 视频拖动进度条必须要，否则只能从头播。
2. 对 html/js/css 关闭缓存，改完刷新就生效；对模型/字体/视频放长缓存。

只用标准库，Python 3.8+ 即可（嵌入式 Python 也能跑）。
"""
import os
import re
import sys
import mimetypes
import posixpath
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

mimetypes.add_type('application/wasm', '.wasm')
mimetypes.add_type('text/javascript', '.js')
mimetypes.add_type('text/css', '.css')
mimetypes.add_type('video/mp4', '.mp4')
mimetypes.add_type('image/svg+xml', '.svg')
mimetypes.add_type('application/json', '.json')

LONG_CACHE = ('.onnx', '.wasm', '.mp4', '.png', '.jpg', '.jpeg', '.woff2')
RANGE_RE = re.compile(r'bytes=(\d*)-(\d*)')


def make_handler(root):
    root = os.path.abspath(root)

    class Handler(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'
        server_version = 'YunqiStage/1.0'

        def log_message(self, fmt, *args):
            pass  # 静默，避免无窗口运行时攒一堆日志

        def _resolve(self):
            path = unquote(urlparse(self.path).path)
            if path.endswith('/'):
                path += 'index.html'
            path = posixpath.normpath(path)
            full = os.path.abspath(os.path.join(root, path.lstrip('/')))
            if not full.startswith(root):
                return None
            return full

        def _headers(self, code, ctype, length, extra=None):
            self.send_response(code)
            self.send_header('Content-Type', ctype)
            self.send_header('Content-Length', str(length))
            self.send_header('Accept-Ranges', 'bytes')
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()

        def do_GET(self):
            full = self._resolve()
            if not full or not os.path.isfile(full):
                body = b'404 not found'
                self._headers(404, 'text/plain; charset=utf-8', len(body))
                self.wfile.write(body)
                return

            size = os.path.getsize(full)
            ext = os.path.splitext(full)[1].lower()
            ctype = mimetypes.guess_type(full)[0] or 'application/octet-stream'

            cache = 'public, max-age=604800' if ext in LONG_CACHE else 'no-store'
            extra = {'Cache-Control': cache}

            m = RANGE_RE.search(self.headers.get('Range', '') or '')
            if m:
                start = int(m.group(1)) if m.group(1) else 0
                end = int(m.group(2)) if m.group(2) else size - 1
                if start >= size:
                    self.send_response(416)
                    self.send_header('Content-Range', 'bytes */%d' % size)
                    self.send_header('Content-Length', '0')
                    self.end_headers()
                    return
                end = min(end, size - 1)
                extra['Content-Range'] = 'bytes %d-%d/%d' % (start, end, size)
                self._headers(206, ctype, end - start + 1, extra)
                with open(full, 'rb') as f:
                    f.seek(start)
                    left = end - start + 1
                    while left > 0:
                        chunk = f.read(min(65536, left))
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        left -= len(chunk)
                return

            self._headers(200, ctype, size, extra)
            try:
                with open(full, 'rb') as f:
                    while True:
                        chunk = f.read(65536)
                        if not chunk:
                            break
                        self.wfile.write(chunk)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def do_HEAD(self):
            full = self._resolve()
            if not full or not os.path.isfile(full):
                self._headers(404, 'text/plain', 0)
                return
            ctype = mimetypes.guess_type(full)[0] or 'application/octet-stream'
            self._headers(200, ctype, os.path.getsize(full))

    return Handler


def serve(root, port, host='127.0.0.1'):
    """在后台线程起服务，返回 server 对象。"""
    import threading

    srv = ThreadingHTTPServer((host, port), make_handler(root))
    srv.daemon_threads = True
    t = threading.Thread(target=srv.serve_forever, kwargs={'poll_interval': 0.3})
    t.daemon = True
    t.start()
    return srv


if __name__ == '__main__':
    r = sys.argv[1] if len(sys.argv) > 1 else '.'
    p = int(sys.argv[2]) if len(sys.argv) > 2 else 8899
    print('serving %s at http://127.0.0.1:%d' % (os.path.abspath(r), p))
    ThreadingHTTPServer(('127.0.0.1', p), make_handler(r)).serve_forever()
