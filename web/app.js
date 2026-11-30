(function () {
  'use strict';

  var KB = window.KB;
  var pages = KB.pages;

  var el = {
    cards: document.getElementById('cards'),
    tail: document.getElementById('tail'),
    tailChips: document.getElementById('tailChips'),
    hero: document.getElementById('hero'),
    heroChips: document.getElementById('heroChips'),
    live: document.getElementById('liveText'),
    voice: document.getElementById('voice'),
    mic: document.getElementById('micBtn'),
    toast: document.getElementById('toast'),
    picks: document.getElementById('picks')
  };

  var cardEls = {};
  var covered = [];

  /* 会话状态：只维护三个字段，用来认出"追问" */
  var session = { topicId: null, form: null };

  /* 彩排缓存：说过一次并成功上屏的话，下次直接命中 */
  var CACHE_KEY = 'yb.script.v1';
  var script = {};
  try { script = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch (e) {}

  /* 绑定表：讲稿句子 → 章节（显式绑定，优先于一切检索） */
  var bindings = [];
  pages.forEach(function (p) {
    if (p.say) bindings.push({ n: normalize(p.say), page: p });
    if (p.ask) bindings.push({ n: normalize(p.ask), page: p });
  });

  /* 候选确认：说不准时给出 2-3 个选项，用 1/2/3 选 */
  var pending = [];

  /* ---------------- 文本 ---------------- */

  function normalize(s) {
    return String(s || '').toLowerCase()
      .replace(/[\s,，。！？、；：""''（）()\[\]【】《》~!?.\-—_·…]/g, '')
      .replace(/百分之/g, '');
  }

  /* 检索交给 retrieval.js（向量召回 + 重排），此处只保留一个薄封装 */
  function search(text) {
    return window.Retrieval.search(text, { topicId: session.topicId, covered: covered });
  }

  /* ---------------- 数字滚动 ---------------- */

  function animateNumbers(root) {
    var nodes = root.querySelectorAll('[data-num]');
    Array.prototype.forEach.call(nodes, function (node) {
      var target = parseFloat(node.getAttribute('data-num'));
      var dec = parseInt(node.getAttribute('data-dec') || '0', 10);
      var dur = 880;
      var t0 = performance.now();
      function fmt(v) {
        var s = dec ? v.toFixed(dec) : String(Math.round(v));
        if (target >= 1000) s = Number(s).toLocaleString('en-US');
        return s;
      }
      function tick(t) {
        var p = Math.min(1, (t - t0) / dur);
        var e = 1 - Math.pow(1 - p, 3);
        node.textContent = fmt(target * e);
        if (p < 1) requestAnimationFrame(tick);
        else node.textContent = fmt(target);
      }
      requestAnimationFrame(tick);
    });
  }

  /* ---------------- 渲染 ---------------- */

  function rCover(page) {
    var d = page.data;
    return '<div class="cover">' +
      '<div class="cover__kicker">' + d.kicker + '</div>' +
      '<h1 class="cover__title">' + d.title + '</h1>' +
      '<div class="cover__meta">' + d.meta + '</div>' +
      '</div>';
  }

  function rKpi(page) {
    var cells = page.data.kpis.map(function (k, i) {
      var dec = (k.value.split('.')[1] || '').length;
      return '<div class="kpi" style="animation-delay:' + (i * 80) + 'ms">' +
        '<div class="kpi__label">' + k.label + '</div>' +
        '<div class="kpi__val"><b data-num="' + k.value + '" data-dec="' + dec + '">0</b><span>' + k.unit + '</span></div>' +
        '<div class="kpi__delta ' + (k.dir === 'down' ? 'is-down' : 'is-up') + '">' + k.delta + '</div>' +
        '</div>';
    }).join('');
    return '<div class="kpis">' + cells + '</div>';
  }

  function rBar(page) {
    var d = page.data;
    var max = Math.max.apply(null, d.values);
    var hasDec = d.values.some(function (v) { return v % 1 !== 0; });
    var fmt = function (v) { return hasDec ? v.toFixed(1) : String(v); };
    var rows = d.values.map(function (v, i) {
      return '<div class="hbar" style="animation-delay:' + (i * 70) + 'ms">' +
        '<span class="hbar__l">' + d.labels[i] + '</span>' +
        '<span class="hbar__t"><i style="--w:' + (v / max).toFixed(3) + '"></i></span>' +
        '<span class="hbar__v">' + fmt(v) + '</span>' +
        '</div>';
    }).join('');
    return '<div class="hbars">' + rows + '</div>' +
      '<div class="unit">单位：' + d.unit + '</div>';
  }

  function rLine(page) {
    var d = page.data;
    var W = 860, H = 268, padL = 34, padR = 16, padT = 14, padB = 34;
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
      grid += '<text class="axis-txt" x="' + (padL - 10) + '" y="' + (gy + 4) + '" text-anchor="end">' + (gv % 1 === 0 ? gv : gv.toFixed(1)) + '</text>';
    }

    var lines = d.series.map(function (s, si) {
      var pts = s.values.map(function (v, i) { return x(i) + ',' + y(v); }).join(' ');
      var dots = s.values.map(function (v, i) {
        return '<circle cx="' + x(i) + '" cy="' + y(v) + '" r="3.5" fill="var(--bg)" stroke="' + s.color + '" stroke-width="2.5"/>';
      }).join('');
      return '<polyline class="draw" points="' + pts + '" fill="none" stroke="' + s.color + '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="animation-delay:' + (si * 150) + 'ms"/>' + dots;
    }).join('');

    var xl = d.labels.map(function (l, i) {
      return '<text class="axis-txt ax-x" x="' + x(i) + '" y="' + (H - padB + 26) + '" text-anchor="middle">' + l + '</text>';
    }).join('');

    var legend = d.series.map(function (s) {
      return '<span class="lg"><i style="background:' + s.color + '"></i>' + s.name + '</span>';
    }).join('');

    return '<div class="chartbox"><div class="legend">' + legend +
      '<span class="legend__unit">单位：' + d.unit + '</span></div>' +
      '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet">' +
      grid + lines + xl + '</svg></div>';
  }

  function rTable(page) {
    var d = page.data;
    var head = d.columns.map(function (c) { return '<th>' + c + '</th>'; }).join('');
    var body = d.rows.map(function (r, i) {
      return '<tr style="animation-delay:' + (i * 60) + 'ms">' + r.map(function (c, j) {
        return '<td' + (j > 0 ? ' class="num"' : '') + '>' + c + '</td>';
      }).join('') + '</tr>';
    }).join('');
    return '<table class="tbl"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table>';
  }

  function rDoc(page) {
    var d = page.data;
    var items = d.bullets.map(function (b, i) {
      return '<li style="animation-delay:' + (i * 80) + 'ms">' +
        '<i>' + ('0' + (i + 1)).slice(-2) + '</i>' +
        '<div><b>' + b.h + '</b><span>' + b.t + '</span></div>' +
        '</li>';
    }).join('');
    var out = '<ol class="points">' + items + '</ol>';
    if (d.stats) {
      var stats = d.stats.map(function (s, i) {
        var dec = (s.v.split('.')[1] || '').length;
        return '<div class="stat" style="animation-delay:' + (i * 90) + 'ms">' +
          '<div class="stat__v"><b data-num="' + s.v + '" data-dec="' + dec + '">0</b><span>' + s.u + '</span></div>' +
          '<div class="stat__l">' + s.l + '</div></div>';
      }).join('');
      out += '<div class="stats">' + stats + '</div>';
    }
    return out;
  }

  function rCompare(page) {
    var d = page.data;
    function side(c, cls) {
      return '<div class="cmp__side ' + cls + '"><h4>' + c.title + '</h4><ul>' +
        c.items.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ul></div>';
    }
    return '<div class="cmp">' + side(d.left, 'is-us') + side(d.right, '') + '</div>';
  }

  var RENDER = {
    cover: rCover, kpi: rKpi, bar: rBar, line: rLine,
    table: rTable, doc: rDoc, compare: rCompare
  };

  function buildCard(page) {
    var sec = document.createElement('section');
    sec.className = 'sec sec--in sec--' + page.type;
    sec.setAttribute('data-id', page.id);

    if (page.type === 'cover') {
      sec.innerHTML = RENDER.cover(page);
      return sec;
    }

    var body = (RENDER[page.type] || rDoc)(page);
    sec.innerHTML =
      '<div class="sec__meta"><span class="sec__kicker">' + page.kicker + '</span><span class="sec__rule"></span></div>' +
      '<h2 class="sec__title">' + page.title + '</h2>' +
      '<p class="sec__lede">' + page.summary + '</p>' +
      '<div class="sec__body">' + body + '</div>' +
      (page.note ? '<p class="sec__note">' + page.note + '</p>' : '');
    return sec;
  }

  /* ---------------- 上屏 ---------------- */

  function present(page) {
    var node = cardEls[page.id];

    if (node) {
      node.classList.remove('is-echo');
      void node.offsetWidth;
      node.classList.add('is-echo');
      node.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return 'again';
    }

    node = buildCard(page);
    el.cards.appendChild(node);
    cardEls[page.id] = node;
    covered.push(page.id);

    updateTail();

    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        node.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    setTimeout(function () { animateNumbers(node); }, 260);
    setTimeout(function () { node.classList.remove('sec--in'); }, 1000);
    return 'new';
  }

  function updateTail() {
    var rest = pages.filter(function (p) { return covered.indexOf(p.id) === -1; });

    if (!covered.length) {
      el.tail.style.display = 'none';
      return;
    }
    el.tail.style.display = '';

    if (!rest.length) {
      el.tail.classList.add('is-done');
      el.tailChips.innerHTML = '<span class="tail__done">资料讲完了，可以开始讨论。</span>';
      return;
    }
    el.tail.classList.remove('is-done');
    el.tailChips.innerHTML = rest.slice(0, 4).map(function (p) {
      return '<button class="link" data-q="' + p.ask + '">' + p.ask + '</button>';
    }).join('');
  }

  /* ---------------- 提示 ---------------- */

  var toastTimer = null;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.classList.remove('on'); }, 2200);
  }

  /* ---------------- 解析与决策 ---------------- */

  /* 1. 显式绑定：讲稿原句命中，0 延迟、100% 准 */
  function matchBinding(n) {
    var best = null;
    for (var i = 0; i < bindings.length; i++) {
      var b = bindings[i];
      if (b.n === n) return b.page;
      if (b.n.length >= 5 && (n.indexOf(b.n) !== -1 || b.n.indexOf(n) !== -1) && Math.abs(b.n.length - n.length) <= 6) {
        best = best || b.page;
      }
    }
    return best;
  }

  /* 2. 追问识别：指代、省略、程度、否定 */
  var FOLLOW = /^(那|那么|这个|这块|它|该|再|然后|还有|以及)|同比|环比|细分|拆开|具体|细一点|呢$|怎么样$/;
  var NEGATE = /不是|不对|换一个|别的|弄错/;

  function isFollowUp(n) { return FOLLOW.test(n); }
  function isNegate(n) { return NEGATE.test(n); }

  /* 3. 预取备忘：转写中间结果先跑一遍检索，最终结果到达时直接复用 */
  var memo = [];
  var lastPrefetch = '';
  var prefetchHint = '';

  function memoFind(n) {
    for (var i = memo.length - 1; i >= 0; i--) {
      var m = memo[i];
      if (m.n.length >= 4 && n.indexOf(m.n) === 0 && m.n.length / n.length >= 0.6) return m.top;
    }
    return null;
  }

  function memoPut(n, top) {
    if (!top || n.length < 4) return;
    for (var i = 0; i < memo.length; i++) {
      if (memo[i].n === n) { memo[i].top = top; return; }
    }
    memo.push({ n: n, top: top });
    if (memo.length > 12) memo.shift();
  }

  /* 4. 决策：绑定 → 缓存 → 预取 → 召回重排 → 追问 → 模型兜底 → 候选 */
  function resolve(q) {
    var n = normalize(q);

    var bound = matchBinding(n);
    if (bound) return Promise.resolve({ kind: 'hit', page: bound, via: 'binding' });

    if (script[n]) {
      var cached = pages.filter(function (p) { return p.id === script[n]; })[0];
      if (cached) return Promise.resolve({ kind: 'hit', page: cached, via: 'cache' });
    }

    var pre = memoFind(n);
    if (pre && pre.score >= 0.55) {
      return Promise.resolve({ kind: 'hit', page: pre.page, via: 'prefetch', score: pre.score });
    }

    return search(q).then(function (cands) {
      var top = cands[0] || { score: 0 };

      if (window.Retrieval.isClear(cands)) {
        return { kind: 'hit', page: top.page, via: 'retrieve', score: top.score, cands: cands };
      }

      if (isNegate(n)) return { kind: 'pick', cands: cands, because: 'negate' };

      if (isFollowUp(n) && session.topicId) {
        var topic = pages.filter(function (p) { return p.id === session.topicId; })[0];
        if (topic) return { kind: 'stay', page: topic, because: 'followup' };
      }

      /* 第一层兜底：同义词改写后重新检索（本地，零延迟） */
      var ex = window.LLM.expand(q);
      var retry = (ex && ex !== q) ? search(ex) : Promise.resolve(null);

      return retry.then(function (rows2) {
        if (rows2 && window.Retrieval.isClear(rows2)) {
          return { kind: 'hit', page: rows2[0].page, via: 'local', score: rows2[0].score, note: '改写重查' };
        }

        /* 第二层兜底：交给模型在候选里挑（只做选择，不做生成） */
        var pool = rows2 || cands;
        return window.LLM.arbitrate(q, pool).then(function (fb) {
          if (fb && fb.page) {
            return { kind: 'hit', page: fb.page, via: fb.via, score: fb.score, note: fb.note };
          }
          return { kind: 'pick', cands: pool, because: top.score >= 0.30 ? 'weak' : 'none' };
        });
      });
    });
  }

  /* ---------------- 候选条 ---------------- */

  var pickTimer = null;

  function showPicks(cands, because) {
    if (because === 'none') {
      /* 全都对不上时，别拿噪声凑数，直接给"还没讲的章节" */
      var rest = pages.filter(function (p) { return covered.indexOf(p.id) === -1; });
      pending = (rest.length ? rest : pages).slice(0, 3);
    } else {
      pending = cands.slice(0, 3).map(function (c) { return c.page; });
    }

    el.picks.innerHTML = pending.map(function (p, i) {
      return '<button class="pick" data-i="' + i + '"><b>' + (i + 1) + '</b>' + p.title + '</button>';
    }).join('');
    el.picks.classList.add('on');
    clearTimeout(pickTimer);
    pickTimer = setTimeout(hidePicks, 9000);

    if (because === 'none') toast('没听准，你想讲哪段？');
    else if (because === 'negate') toast('换一个：');
    else toast('是说这个吗？');
  }

  function hidePicks() {
    el.picks.classList.remove('on');
    pending = [];
  }

  function pick(i) {
    var page = pending[i];
    if (!page) return;
    hidePicks();
    goTo(page, 'pick');
  }

  /* ---------------- 上屏 ---------------- */

  function goTo(page, via) {
    present(page);
    session.topicId = page.id;
    session.form = page.type;
    if (via !== 'stay') { try { el.toast.classList.remove('on'); } catch (e) {} }
    if (page.id === 'cover') el.hero.classList.add('is-gone');
  }

  var asking = 0;

  function say(text) {
    var q = String(text || '').trim();
    if (!q) return;

    var my = ++asking;

    resolve(q).then(function (r) {
      if (my !== asking) return;   /* 有更新的一句话，丢弃旧结果 */

      if (r.kind === 'hit') {
        goTo(r.page, r.via);
        if (r.via === 'retrieve' || r.via === 'prefetch' || r.via === 'model' || r.via === 'local') {
          script[normalize(q)] = r.page.id;
          try { localStorage.setItem(CACHE_KEY, JSON.stringify(script)); } catch (e) {}
        }
        if (r.via === 'model') toast('模型兜底 → ' + r.page.title);
        else if (r.via === 'local') toast('本地兜底 → ' + r.page.title);
        return;
      }

      if (r.kind === 'stay') {
        present(r.page);
        session.topicId = r.page.id;
        toast('还是这一段：' + r.page.title);
        return;
      }

      showPicks(r.cands, r.because);
    }).catch(function (e) {
      console.warn('[say] 解析失败：', e);
      toast('解析出错，用候选选一下');
    });
  }

  /* ---------------- 语音 ---------------- */

  var heardTimer = null;

  function esc(t) {
    return String(t).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function setLive(text, hint) {
    el.live.innerHTML = esc(text || '正在听…') +
      (hint ? '<span class="live__hint">→ ' + esc(hint) + '</span>' : '');
  }

  function hotwords() {
    var bag = [KB.org || ''];
    pages.forEach(function (p) {
      if (p.title) bag.push(p.title.replace(/[：:]/g, ''));
      (p.keys || []).forEach(function (k) { if (k.length >= 3) bag.push(k); });
    });
    ['云平台', '数据中台', '星河银行', '华东区', '华南区', '华北区', '毛利率', '净利润', '现金流', '续约率'].forEach(function (w) { bag.push(w); });
    var seen = {}, out = [];
    bag.forEach(function (w) {
      w = (w || '').trim();
      if (w.length >= 3 && !seen[w]) { seen[w] = 1; out.push(w); }
    });
    return out;
  }

  function initSpeech() {
    if (!window.Voice || !window.Voice.supported()) {
      el.live.textContent = '这个浏览器不支持语音识别，用下面的输入框试试';
      return;
    }

    window.Voice.init({
      hotwords: hotwords(),

      onState: function (st) {
        if (st === 'listening') {
          el.voice.classList.remove('heard');
          el.voice.classList.add('on');
          el.mic.setAttribute('aria-pressed', 'true');
          devLock(true);
          setLive('正在听…');
        } else {
          el.voice.classList.remove('on');
          el.mic.setAttribute('aria-pressed', 'false');
          el.mic.style.setProperty('--lv', 0);
          devLock(false);
        }
      },

      onLevel: function (lv) {
        el.mic.style.setProperty('--lv', lv < 0.04 ? '0' : lv.toFixed(2));
      },

      onInterim: function (text) {
        var n = normalize(text);
        var hint = (n.length >= 4 && n === lastPrefetch) ? prefetchHint : '';
        setLive(text, hint);

        if (n.length >= 4 && n !== lastPrefetch) {
          lastPrefetch = n;
          prefetchHint = '';
          search(text).then(function (rows) {
            if (!rows || !rows[0]) return;
            memoPut(n, rows[0]);
            if (window.Retrieval.isClear(rows)) {
              prefetchHint = rows[0].page.title;
              if (window.Voice.isListening()) setLive(text, prefetchHint);
            }
          }).catch(function () {});
        }
      },

      onFinal: function (text) {
        el.live.textContent = '「' + text + '」';
        el.voice.classList.add('heard');
        clearTimeout(heardTimer);
        heardTimer = setTimeout(function () { el.voice.classList.remove('heard'); }, 2400);
        say(text);
      },

      onEmpty: function () {
        el.voice.classList.add('heard');
        el.live.textContent = '没听到声音，再说一次';
        clearTimeout(heardTimer);
        heardTimer = setTimeout(function () { el.voice.classList.remove('heard'); }, 1800);
      },

      onError: function (code) {
        var map = {
          'not-allowed': '麦克风未授权：点地址栏的权限图标允许后再试',
          'service-not-allowed': '麦克风被浏览器策略阻止',
          'audio-capture': '没有找到麦克风，检查外接设备是否连上',
          'network': '浏览器语音服务连不上（国内常见），可改用输入框或接入企业 ASR',
          'no-speech': '没听到声音，再说一次'
        };
        el.voice.classList.add('heard');
        el.live.textContent = map[code] || ('识别出错：' + code);
        clearTimeout(heardTimer);
        heardTimer = setTimeout(function () { el.voice.classList.remove('heard'); }, 3000);
      },

      onDevices: function (list, current) {
        var sel = document.getElementById('devSel');
        var wrap = document.getElementById('devWrap');
        if (!list || list.length < 2) {
          wrap.classList.remove('show');
          el.voice.classList.remove('has-dev');
          return;
        }
        sel.innerHTML = list.map(function (d, i) {
          var label = d.label || ('麦克风 ' + (i + 1));
          var clean = label.replace(/^(默认|Default|Communications|Microphone)\s*/i, '').replace(/\(.*?\)/g, '').trim() || label;
          return '<option value="' + d.deviceId + '"' + (d.deviceId === current ? ' selected' : '') + '>' +
            esc(clean) + '</option>';
        }).join('');
        wrap.classList.add('show');
        el.voice.classList.add('has-dev');

        if (!sel.getAttribute('data-bound')) {
          sel.setAttribute('data-bound', '1');
          sel.addEventListener('change', function () {
            window.Voice.setDevice(sel.value).then(function (ok) {
              if (!ok) toast('正在听的时候不能切换设备');
            });
          });
        }
      }
    });

    var manual = document.getElementById('manual');
    manual.setAttribute('placeholder', '按住空格说话，也可以直接输入');
  }

  function devLock(busy) {
    var sel = document.getElementById('devSel');
    if (sel) sel.disabled = busy;
  }

  function start() {
    if (window.Voice && window.Voice.supported()) window.Voice.start();
  }
  function stop() {
    if (window.Voice) window.Voice.stop(false);
  }

  /* ---------------- 绑定 ---------------- */

  function bind() {
    var hdr = document.getElementById('hdr');
    function onScroll() { hdr.classList.toggle('is-scrolled', window.scrollY > 12); }
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    window.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (pending.length && /^[1-3]$/.test(e.key)) {
        e.preventDefault();
        pick(parseInt(e.key, 10) - 1);
        return;
      }
      if (e.code === 'Escape' && pending.length) { hidePicks(); return; }

      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) start();
      }
      if (e.key === '/') { e.preventDefault(); document.getElementById('manual').focus(); }
    });

    window.addEventListener('keyup', function (e) {
      var tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') { e.preventDefault(); stop(); }
    });

    el.mic.addEventListener('mousedown', function (e) { e.preventDefault(); start(); });
    el.mic.addEventListener('mouseup', function (e) { e.preventDefault(); stop(); });
    el.mic.addEventListener('mouseleave', function () { if (listening) stop(); });

    var manual = document.getElementById('manual');
    manual.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        var v = manual.value.trim();
        if (v) { say(v); manual.value = ''; }
      }
    });

    document.getElementById('sendBtn').addEventListener('click', function () {
      var v = manual.value.trim();
      if (v) { say(v); manual.value = ''; }
    });

    function linkHandler(ev) {
      var b = ev.target.closest('.link');
      if (b) say(b.getAttribute('data-q'));
    }
    el.heroChips.addEventListener('click', linkHandler);
    el.tailChips.addEventListener('click', linkHandler);

    el.picks.addEventListener('click', function (ev) {
      var b = ev.target.closest('.pick');
      if (b) pick(parseInt(b.getAttribute('data-i'), 10));
    });

    document.getElementById('themeBtn').addEventListener('click', function () {
      var root = document.documentElement;
      root.setAttribute('data-theme', root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    });
  }

  function boot() {
    el.heroChips.innerHTML = pages.slice(1, 5).map(function (p) {
      return '<button class="link" data-q="' + p.ask + '">' + p.ask + '</button>';
    }).join('');
    updateTail();
    bind();
    initSpeech();
    initRetrieval();
  }

  function initRetrieval() {
    var manual = document.getElementById('manual');
    var base = manual.getAttribute('placeholder');

    window.Retrieval.init(pages, function (status, pct) {
      if (status === 'loading') {
        manual.setAttribute('placeholder', '正在加载向量模型 ' + (pct || 0) + '%（首次约 24MB，之后走缓存）');
      } else if (status === 'ready') {
        manual.setAttribute('placeholder', base);
        manual.classList.remove('is-degraded');
      } else if (status === 'failed') {
        manual.setAttribute('placeholder', '向量模型未加载，已用关键词检索（功能正常）');
      }
    });
  }

  boot();
})();
