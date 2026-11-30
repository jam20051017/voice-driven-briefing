(function () {
  'use strict';

  var KB = window.KB;
  var pages = KB.pages;
  var byId = {};
  pages.forEach(function (p) { byId[p.id] = p; });

  var el = {
    canvas: document.getElementById('canvas'),
    badge: document.getElementById('badge'),
    pager: document.getElementById('pager'),
    live: document.getElementById('live'),
    liveText: document.getElementById('liveText'),
    status: document.getElementById('status'),
    cands: document.getElementById('cands'),
    log: document.getElementById('log'),
    manual: document.getElementById('manual'),
    samples: document.getElementById('samples'),
    micBtn: document.getElementById('micBtn'),
    rehearse: document.getElementById('rehearse'),
    panel: document.getElementById('panel')
  };

  var CACHE_KEY = 'yb.rehearsal.v1';

  var state = {
    pageId: null,
    index: 0,
    listening: false,
    seq: 0,
    rehearsal: { enabled: true, map: {} }
  };

  try {
    var raw = localStorage.getItem(CACHE_KEY);
    if (raw) state.rehearsal.map = JSON.parse(raw) || {};
  } catch (e) { /* file:// 下可能不可用 */ }

  function persist() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(state.rehearsal.map)); } catch (e) {}
  }

  /* ---------------- 文本归一化与相似度 ---------------- */

  function normalize(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[\s,，。！？、；：""''（）()\[\]【】《》~!?.\-—_·…]/g, '')
      .replace(/百分之/g, '');
  }

  function bigrams(s) {
    var out = {};
    if (!s) return out;
    if (s.length === 1) { out[s] = 1; return out; }
    for (var i = 0; i < s.length - 1; i++) out[s.slice(i, i + 2)] = 1;
    return out;
  }

  function dice(a, b) {
    var ka = Object.keys(a), kb = Object.keys(b);
    if (!ka.length || !kb.length) return 0;
    var inter = 0;
    for (var i = 0; i < ka.length; i++) if (b[ka[i]]) inter++;
    return (2 * inter) / (ka.length + kb.length);
  }

  /* ---------------- 意图解析 ---------------- */

  var NEXT_WORDS = ['下一个', '下一页', '下一张', '继续', '往下', '跳过这个', '翻页'];
  var PREV_WORDS = ['上一个', '上一页', '上一张', '倒回去', '返回上一页'];
  var HOME_WORDS = ['回到封面', '第一页', '回到开头'];

  function hitNav(list, n) {
    for (var i = 0; i < list.length; i++) {
      var w = normalize(list[i]);
      if (n === w) return true;
      if (n.indexOf(w) === 0 && n.length <= w.length + 2) return true;
    }
    return false;
  }

  function parseIntent(text) {
    var n = normalize(text);
    if (hitNav(HOME_WORDS, n)) return { action: 'home' };
    if (hitNav(NEXT_WORDS, n)) return { action: 'next' };
    if (hitNav(PREV_WORDS, n)) return { action: 'prev' };
    return { action: 'show', query: text };
  }

  /* ---------------- 检索 ---------------- */

  function retrieve(text) {
    var qn = normalize(text);
    var qb = bigrams(qn);
    var out = [];

    pages.forEach(function (page) {
      var best = 0, hits = [];
      page.keys.forEach(function (k) {
        var kn = normalize(k);
        var s = dice(qb, bigrams(kn));
        if (kn.length >= 2 && qn.indexOf(kn) !== -1) {
          s = Math.max(s, 0.74 + Math.min(0.18, kn.length * 0.03));
        }
        if (s > 0.5) hits.push(k);
        if (s > best) best = s;
      });
      var t = dice(qb, bigrams(normalize(page.title)));
      var m = dice(qb, bigrams(normalize(page.summary)));
      var score = best * 0.60 + t * 0.26 + m * 0.14;
      out.push({ page: page, score: Math.min(1, score), hits: hits.slice(0, 3) });
    });

    out.sort(function (a, b) { return b.score - a.score; });
    return out;
  }

  /* ---------------- 渲染 ---------------- */

  function rCover(page) {
    var d = page.data;
    var agenda = pages.slice(1).map(function (p, i) {
      return '<li><i>' + ('0' + (i + 1)).slice(-2) + '</i>' + p.title + '</li>';
    }).join('');
    return '<div class="cover">' +
      '<div class="cover__main">' +
      '<div class="cover__kicker">' + d.kicker + '</div>' +
      '<h1 class="cover__title">' + d.title + '</h1>' +
      '<div class="cover__meta">' + d.meta + '</div>' +
      '</div>' +
      '<div class="cover__agenda"><div class="cover__agenda-h">本期内容</div>' +
      '<ol class="agenda">' + agenda + '</ol></div>' +
      '</div>';
  }

  function rKpi(page) {
    var d = page.data;
    var cards = d.kpis.map(function (k, i) {
      return '<div class="kpi" style="animation-delay:' + (i * 70) + 'ms">' +
        '<div class="kpi__label">' + k.label + '</div>' +
        '<div class="kpi__val">' + k.value + '<span class="kpi__unit">' + k.unit + '</span></div>' +
        '<div class="kpi__delta ' + (k.dir === 'down' ? 'is-down' : 'is-up') + '">' + k.delta + '</div>' +
        '</div>';
    }).join('');
    return '<div class="kpis">' + cards + '</div>' + note(page);
  }

  function rBar(page) {
    var d = page.data;
    var max = Math.max.apply(null, d.values) * 1.18;
    var bars = d.values.map(function (v, i) {
      return '<div class="bar">' +
        '<div class="bar__track" style="--h:' + (v / max).toFixed(3) + '">' +
        '<div class="bar__fill" style="animation-delay:' + (i * 85) + 'ms"></div>' +
        '<div class="bar__val">' + v + '</div>' +
        '</div>' +
        '<div class="bar__label">' + d.labels[i] + '</div>' +
        '</div>';
    }).join('');
    return '<div class="chartbox"><div class="legend"><span class="legend__unit">单位：' + d.unit + '</span></div>' +
      '<div class="barchart">' + bars + '</div>' + note(page) + '</div>';
  }

  function rLine(page) {
    var d = page.data;
    var W = 880, H = 320, padL = 52, padR = 28, padT = 22, padB = 42;
    var all = [];
    d.series.forEach(function (s) { all = all.concat(s.values); });
    var dataMax = Math.max.apply(null, all);
    var k = Math.pow(10, Math.floor(Math.log(dataMax) / Math.LN10));
    var step = Math.ceil(dataMax / (4 * k)) * k;
    var max = step * 4;
    var n = d.labels.length;
    var x = function (i) { return padL + i * ((W - padL - padR) / (n - 1)); };
    var y = function (v) { return H - padB - (v / max) * (H - padT - padB); };

    var grid = '';
    for (var g = 0; g <= 4; g++) {
      var gy = padT + g * ((H - padT - padB) / 4);
      var gv = max - g * step;
      grid += '<line class="grid-line" x1="' + padL + '" y1="' + gy + '" x2="' + (W - padR) + '" y2="' + gy + '"/>';
      grid += '<text class="axis-txt" x="' + (padL - 12) + '" y="' + (gy + 4) + '" text-anchor="end">' + (gv % 1 === 0 ? gv : gv.toFixed(1)) + '</text>';
    }

    var lines = d.series.map(function (s, si) {
      var pts = s.values.map(function (v, i) { return x(i) + ',' + y(v); }).join(' ');
      var dots = s.values.map(function (v, i) {
        return '<circle cx="' + x(i) + '" cy="' + y(v) + '" r="4" fill="none" stroke="' + s.color + '" stroke-width="2.5"/>';
      }).join('');
      return '<polyline class="draw" points="' + pts + '" fill="none" stroke="' + s.color + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="animation-delay:' + (si * 160) + 'ms"/>' + dots;
    }).join('');

    var xl = d.labels.map(function (l, i) {
      return '<text class="axis-txt" x="' + x(i) + '" y="' + (H - padB + 24) + '" text-anchor="middle">' + l + '</text>';
    }).join('');

    var legend = d.series.map(function (s) {
      return '<span class="lg"><i style="background:' + s.color + '"></i>' + s.name + '</span>';
    }).join('');

    return '<div class="chartbox"><div class="legend">' + legend +
      '<span class="legend__unit">单位：' + d.unit + '</span></div>' +
      '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet">' +
      grid + lines + xl + '</svg>' + note(page) + '</div>';
  }

  function rTable(page) {
    var d = page.data;
    var head = d.columns.map(function (c) { return '<th>' + c + '</th>'; }).join('');
    var body = d.rows.map(function (r, i) {
      return '<tr style="animation-delay:' + (i * 65) + 'ms">' + r.map(function (c, j) {
        return '<td' + (j > 0 ? ' class="num"' : '') + '>' + c + '</td>';
      }).join('') + '</tr>';
    }).join('');
    return '<div class="tablewrap"><table class="tbl"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table></div>' + note(page);
  }

  function rDoc(page) {
    var d = page.data;
    var items = d.bullets.map(function (b, i) {
      return '<li style="animation-delay:' + (i * 80) + 'ms"><b>' + b.h + '</b><span>' + b.t + '</span></li>';
    }).join('');
    var list = '<ul class="bullets">' + items + '</ul>';

    if (d.stats && d.stats.length) {
      var stats = d.stats.map(function (s, i) {
        return '<div class="stat" style="animation-delay:' + (i * 90) + 'ms">' +
          '<div class="stat__v">' + s.v + '<span>' + s.u + '</span></div>' +
          '<div class="stat__l">' + s.l + '</div></div>';
      }).join('');
      return '<div class="docrow"><div>' + list + '</div><div class="stats">' + stats + '</div></div>' + note(page);
    }

    return list + note(page);
  }

  function rGallery(page) {
    var d = page.data;
    var items = d.items.map(function (it, i) {
      return '<div class="tile" style="animation-delay:' + (i * 75) + 'ms">' +
        '<div class="tile__ph ph' + (i % 4) + '"></div>' +
        '<div class="tile__t">' + it.title + '</div>' +
        '<div class="tile__m">' + it.meta + '</div></div>';
    }).join('');
    return '<div class="gallery">' + items + '</div>' + note(page);
  }

  function rCompare(page) {
    var d = page.data;
    var col = function (c, cls) {
      return '<div class="cmp__col ' + cls + '"><div class="cmp__title">' + c.title + '</div><ul>' +
        c.items.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ul></div>';
    };
    return '<div class="cmp">' + col(d.left, 'is-us') + '<div class="cmp__vs">VS</div>' + col(d.right, '') + '</div>' + note(page);
  }

  function note(page) {
    return page.note ? '<div class="note">' + page.note + '</div>' : '';
  }

  var RENDER = {
    cover: rCover, kpi: rKpi, bar: rBar, line: rLine,
    table: rTable, doc: rDoc, gallery: rGallery, compare: rCompare
  };

  function renderPage(page) {
    var body = (RENDER[page.type] || rDoc)(page);
    if (page.type === 'cover') {
      return '<section class="page page--cover">' + body + '</section>';
    }
    return '<section class="page">' +
      '<div class="page__head">' +
      '<span class="page__kicker">' + (page.kicker || '') + '</span>' +
      '<h1 class="page__title">' + page.title + '</h1>' +
      '</div>' +
      '<div class="page__body">' + body + '</div>' +
      '</section>';
  }

  /* ---------------- 导航 ---------------- */

  function setBadge(text, tone) {
    el.badge.textContent = text;
    el.badge.className = 'badge' + (tone ? ' badge--' + tone : '');
  }

  function renderPager() {
    el.pager.innerHTML = pages.map(function (p, i) {
      return '<button class="dot' + (i === state.index ? ' on' : '') + '" data-id="' + p.id + '" title="' + p.title + '"></button>';
    }).join('');
  }

  function goto(id, meta) {
    meta = meta || {};
    var page = byId[id];
    if (!page) return;

    if (state.pageId === id) {
      el.canvas.classList.remove('pulse');
      void el.canvas.offsetWidth;
      el.canvas.classList.add('pulse');
      setBadge('已在这一页 · ' + page.title, 'warn');
      return;
    }

    var my = ++state.seq;
    state.pageId = id;
    state.index = pages.indexOf(page);

    el.canvas.classList.add('out');
    setTimeout(function () {
      if (my !== state.seq) return;
      el.canvas.innerHTML = renderPage(page);
      el.canvas.classList.remove('out');
      el.canvas.classList.add('in');
      renderPager();
    }, 140);

    var tone = meta.via === 'rehearsal' ? 'ok' : (meta.via === 'voice' ? 'live' : '');
    var label = {
      rehearsal: '彩排命中',
      voice: '语音识别',
      manual: '手动',
      key: '按键',
      nav: '翻页'
    }[meta.via] || '切换';
    setBadge(label + ' · ' + page.title + (typeof meta.score === 'number' ? ' · ' + meta.score.toFixed(2) : ''), tone);
  }

  function step(dir, via) {
    var i = state.index + dir;
    if (i < 0) i = 0;
    if (i > pages.length - 1) i = pages.length - 1;
    if (i === state.index) return;
    goto(pages[i].id, { via: via || 'nav' });
  }

  /* ---------------- 主流程 ---------------- */

  function handleUtterance(text, via) {
    var q = String(text || '').trim();
    if (!q) return;
    pushLog(q, 'query');

    var nk = normalize(q);
    if (state.rehearsal.enabled && state.rehearsal.map[nk]) {
      var hitId = state.rehearsal.map[nk];
      paintCandidates(retrieve(q), q);
      goto(hitId, { via: 'rehearsal', score: 0.99 });
      pushLog('→ 命中彩排缓存', 'ok');
      return;
    }

    var intent = parseIntent(q);
    if (intent.action === 'next') { step(1, 'nav'); pushLog('→ 下一页', 'ok'); return; }
    if (intent.action === 'prev') { step(-1, 'nav'); pushLog('→ 上一页', 'ok'); return; }
    if (intent.action === 'home') { goto('cover', { via: 'nav' }); pushLog('→ 回到封面', 'ok'); return; }

    var cands = retrieve(q);
    paintCandidates(cands, q);
    var top = cands[0];

    if (!top || top.score < 0.40) {
      pushLog('→ 置信度不足，保持当前页（' + (top ? top.score.toFixed(2) : '0.00') + '）', 'bad');
      setBadge('没听准，保持在当前页', 'warn');
      return;
    }

    goto(top.page.id, { via: via === 'manual' ? 'manual' : 'voice', score: top.score });

    if (state.rehearsal.enabled) {
      state.rehearsal.map[nk] = top.page.id;
      persist();
    }
    pushLog('→ ' + top.page.title + '（' + top.score.toFixed(2) + '）', 'ok');
  }

  function paintCandidates(cands, q) {
    if (!cands || !cands.length) {
      el.cands.innerHTML = '<div class="empty">没有匹配到页面</div>';
      return;
    }
    el.cands.innerHTML = cands.slice(0, 5).map(function (c, i) {
      var pct = Math.round(c.score * 100);
      return '<button class="cand' + (i === 0 && c.score >= 0.40 ? ' is-top' : '') + '" data-id="' + c.page.id + '">' +
        '<span class="cand__rank">' + (i + 1) + '</span>' +
        '<span class="cand__main"><b>' + c.page.title + '</b>' +
        '<em>' + (c.hits.length ? '命中：' + c.hits.join(' / ') : '靠标题与摘要相似度') + '</em></span>' +
        '<span class="cand__bar"><i style="width:' + pct + '%"></i></span>' +
        '<span class="cand__pct">' + pct + '</span>' +
        '</button>';
    }).join('');
  }

  function pushLog(text, kind) {
    var d = document.createElement('div');
    d.className = 'logitem logitem--' + (kind || 'query');
    var t = new Date();
    var hh = ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2) + ':' + ('0' + t.getSeconds()).slice(-2);
    d.innerHTML = '<span class="logitem__t">' + hh + '</span><span class="logitem__x">' + escapeHtml(text) + '</span>';
    el.log.insertBefore(d, el.log.firstChild);
    while (el.log.children.length > 40) el.log.removeChild(el.log.lastChild);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* ---------------- 语音输入 ---------------- */

  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var recog = null;
  var buf = '';
  var hideTimer = null;

  function setStatus(t) { el.status.textContent = t; }

  function showLive(text) {
    el.liveText.textContent = text || '正在聆听…';
    el.live.classList.add('on');
    clearTimeout(hideTimer);
  }

  function hideLiveSoon() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function () { el.live.classList.remove('on'); }, 1400);
  }

  function initSpeech() {
    if (!SR) {
      setStatus('当前浏览器不支持语音识别，请用下方「手动模拟」');
      el.micBtn.textContent = '浏览器不支持语音';
      el.micBtn.classList.add('disabled');
      return;
    }
    recog = new SR();
    recog.lang = 'zh-CN';
    recog.continuous = true;
    recog.interimResults = true;
    recog.maxAlternatives = 1;

    recog.onstart = function () {
      state.listening = true;
      el.micBtn.classList.add('on');
      el.micBtn.textContent = '正在聆听…（松开结束）';
      showLive('正在聆听…');
      setStatus('正在聆听');
    };

    recog.onresult = function (ev) {
      var fin = '', itm = '';
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        var r = ev.results[i];
        if (r.isFinal) fin += r[0].transcript; else itm += r[0].transcript;
      }
      buf += fin;
      showLive((buf + itm).trim() || '正在聆听…');
    };

    recog.onerror = function (ev) {
      setStatus('识别出错：' + ev.error + '（可用手动模拟）');
      el.micBtn.classList.remove('on');
      el.micBtn.textContent = '按住说话 / 点击开始';
      hideLiveSoon();
    };

    recog.onend = function () {
      state.listening = false;
      el.micBtn.classList.remove('on');
      el.micBtn.textContent = '按住说话 / 点击开始';
      hideLiveSoon();
      setStatus('麦克风就绪');
      var t = buf.trim();
      buf = '';
      if (t) handleUtterance(t, 'voice');
    };

    setStatus('麦克风就绪 · 按住空格说话');
  }

  function startListen() {
    if (!recog || state.listening) return;
    buf = '';
    try { recog.start(); } catch (e) { /* 已在运行 */ }
  }

  function stopListen() {
    if (!recog) return;
    try { recog.stop(); } catch (e) {}
    state.listening = false;
  }

  /* ---------------- 交互绑定 ---------------- */

  function bind() {
    window.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) startListen();
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); step(1, 'nav'); return; }
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); step(-1, 'nav'); return; }
      if (e.key === 'p' || e.key === 'P') { document.body.classList.toggle('panel-open'); return; }
      if (e.key === 'Escape') { document.body.classList.remove('panel-open'); goto('cover', { via: 'nav' }); }
    });

    window.addEventListener('keyup', function (e) {
      var tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') { e.preventDefault(); stopListen(); }
    });

    el.micBtn.addEventListener('mousedown', function (e) { e.preventDefault(); startListen(); });
    el.micBtn.addEventListener('mouseup', function (e) { e.preventDefault(); stopListen(); });
    el.micBtn.addEventListener('mouseleave', function () { if (state.listening) stopListen(); });

    document.getElementById('panelBtn').addEventListener('click', function () {
      document.body.classList.toggle('panel-open');
    });
    document.getElementById('panelClose').addEventListener('click', function () {
      document.body.classList.remove('panel-open');
    });

    document.getElementById('themeBtn').addEventListener('click', function () {
      var root = document.documentElement;
      root.setAttribute('data-theme', root.getAttribute('data-theme') === 'light' ? 'dark' : 'light');
    });

    el.manual.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        var v = el.manual.value.trim();
        if (v) { handleUtterance(v, 'manual'); el.manual.value = ''; }
      }
    });

    el.pager.addEventListener('click', function (e) {
      var b = e.target.closest('.dot');
      if (b) goto(b.getAttribute('data-id'), { via: 'nav' });
    });

    el.cands.addEventListener('click', function (e) {
      var b = e.target.closest('.cand');
      if (b) goto(b.getAttribute('data-id'), { via: 'manual' });
    });

    el.rehearse.addEventListener('change', function () {
      state.rehearsal.enabled = el.rehearse.checked;
      setStatus(el.rehearse.checked ? '彩排缓存：开启（记住并复用说法）' : '彩排缓存：关闭（每次都实时检索）');
    });

    document.getElementById('clearCache').addEventListener('click', function () {
      state.rehearsal.map = {};
      persist();
      pushLog('彩排缓存已清空', 'bad');
    });

    var SAMPLE = [
      '整体情况怎么样',
      '看一下四个季度的趋势',
      '华东区表现怎么样',
      '产品线收入怎么构成',
      '讲个标杆客户',
      '跟友商比我们优势在哪',
      '有什么风险',
      '明年怎么干',
      '团队多少人'
    ];
    el.samples.innerHTML = SAMPLE.map(function (s) {
      return '<button class="chip" data-q="' + s + '">' + s + '</button>';
    }).join('');
    el.samples.addEventListener('click', function (e) {
      var b = e.target.closest('.chip');
      if (b) { el.manual.value = b.getAttribute('data-q'); handleUtterance(b.getAttribute('data-q'), 'manual'); }
    });
  }

  /* ---------------- 启动 ---------------- */

  function boot() {
    document.getElementById('orgName').textContent = KB.org;
    document.getElementById('docName').textContent = KB.doc;
    bind();
    initSpeech();
    renderPager();
    state.pageId = pages[0].id;
    state.index = 0;
    el.canvas.innerHTML = renderPage(pages[0]);
    el.canvas.classList.add('in');
    setBadge('就绪 · 按住空格说话', '');
  }

  boot();
})();
