/* retrieval.js —— 三层检索：向量召回 → 多特征重排 → 返回候选
 * 向量模型：bge-small-zh-v1.5（量化版约 24MB，浏览器内运行，首次加载后走缓存）
 * 模型不可用时自动降级为关键词检索，上层无感知。
 */
(function (global) {
  'use strict';

  var CDN = 'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2';
  var MODEL = 'Xenova/bge-small-zh-v1.5';
  var QUERY_PREFIX = '为这个句子生成表示以用于检索相关文章：';

  var CFG = (global.APP_CONFIG && global.APP_CONFIG.retrieval) || {};
  var W = {
    vec: num(CFG.wVec, 0.54),
    lex: num(CFG.wLex, 0.28),
    key: num(CFG.wKey, 0.12),
    coh: num(CFG.wCoh, 0.06),
    pen: num(CFG.coveredPenalty, 0.05),
    hit: num(CFG.hitScore, 0.52),
    margin: num(CFG.hitMargin, 0.06)
  };

  function num(v, d) { return typeof v === 'number' && !isNaN(v) ? v : d; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  var S = {
    status: 'idle',
    embedder: null,
    vectors: null,
    pages: null,
    pct: 0,
    error: ''
  };

  /* ---------------- 文本处理 ---------------- */

  function normalize(s) {
    return String(s || '').toLowerCase()
      .replace(/[\s,，。！？、；：""''（）()\[\]【】《》~!?.\-—_·…]/g, '')
      .replace(/百分之/g, '');
  }

  function bg(s) {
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

  function cos(a, b) {
    var s = 0;
    for (var i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  }

  /* 每一段用于建索引的文本 */
  function docText(p) {
    return [
      p.title,
      p.kicker || '',
      p.summary,
      (p.keys || []).join('、'),
      p.say || ''
    ].join('。');
  }

  /* ---------------- 关键词打分 ---------------- */

  function lexical(qn, p) {
    var qb = bg(qn);
    var best = 0, hitWord = '', keyHit = false;

    (p.keys || []).forEach(function (k) {
      var kn = normalize(k);
      if (!kn) return;
      var s = dice(qb, bg(kn));
      if (kn.length >= 2 && qn.indexOf(kn) !== -1) {
        s = Math.max(s, 0.80 + Math.min(0.15, kn.length * 0.03));
      }
      if (s > best) { best = s; hitWord = k; }
    });

    if (best >= 0.72) keyHit = true;

    var t = dice(qb, bg(normalize(p.title)));
    var m = dice(qb, bg(normalize(p.summary)));
    var score = best * 0.62 + t * 0.24 + m * 0.14;

    return { score: Math.min(1, score), hit: hitWord, keyHit: keyHit };
  }

  /* ---------------- 初始化与建索引 ---------------- */

  var LOCAL_MODEL = 'bge-small-zh-v1.5';
  var LOCAL_LIB = './vendor/transformers.min.js';
  var httpLike = /^https?:$/.test(location.protocol);

  function progressCb(onStatus) {
    return function (x) {
      if (x && x.status === 'progress' && x.total) {
        var pct = Math.round(x.loaded / x.total * 100);
        if (pct !== S.pct) { S.pct = pct; if (onStatus) onStatus('loading', pct); }
      }
    };
  }

  /* 先本地、后远端：内网环境不依赖外网 */
  function loadModule() {
    if (!httpLike) {
      return import(CDN).catch(function () { return import(LOCAL_LIB); });
    }
    return import(LOCAL_LIB).catch(function (e) {
      console.warn('[retrieval] 本地推理库不可用，改用 CDN：', e && e.message);
      return import(CDN);
    });
  }

  function useLocal(mod) {
    mod.env.allowLocalModels = true;
    mod.env.allowRemoteModels = false;
    mod.env.localModelPath = new URL('models/', location.href).href;
    if (httpLike && mod.env.backends && mod.env.backends.onnx && mod.env.backends.onnx.wasm) {
      mod.env.backends.onnx.wasm.wasmPaths = new URL('vendor/', location.href).href;
    }
  }

  function useRemote(mod) {
    mod.env.allowRemoteModels = true;
    mod.env.useBrowserCache = true;
  }

  function loadPipe(mod, onStatus) {
    var opts = { quantized: true, progress_callback: progressCb(onStatus) };
    useLocal(mod);
    return mod.pipeline('feature-extraction', LOCAL_MODEL, opts).catch(function (e) {
      console.warn('[retrieval] 本地模型加载失败，尝试远端：', e && e.message);
      useRemote(mod);
      return mod.pipeline('feature-extraction', MODEL, opts);
    });
  }

  /* 低配机器 / 手动关闭时，跳过向量模型，纯关键词检索 */
  function vectorDisabled() {
    var v = CFG.vector || 'auto';
    if (v === 'off' || v === false) return true;
    if (/[?&]lite=1/.test(location.search)) return true;
    if (v === 'auto') {
      var cores = navigator.hardwareConcurrency || 4;
      var mem = navigator.deviceMemory || 4;
      if (cores <= 2 || mem <= 2) return true;
    }
    return false;
  }

  function init(pages, onStatus) {
    S.pages = pages;
    if (vectorDisabled()) {
      S.status = 'off';
      console.info('[retrieval] 已跳过向量模型，使用关键词检索');
      if (onStatus) onStatus('off', 0);
      return Promise.resolve(false);
    }
    S.status = 'loading';
    S.pct = 0;
    S.error = '';
    if (onStatus) onStatus('loading', 0);

    return loadModule().then(function (mod) {
      try {
        if (mod.env.backends && mod.env.backends.onnx && mod.env.backends.onnx.wasm) {
          mod.env.backends.onnx.wasm.numThreads = 1;
        }
      } catch (e) { /* 忽略 */ }
      return loadPipe(mod, onStatus);
    }).then(function (pipe) {
      S.embedder = pipe;
      return embed(pages.map(docText));
    }).then(function (vecs) {
      S.vectors = vecs;
      S.status = 'ready';
      if (onStatus) onStatus('ready', 100);
      return true;
    }).catch(function (e) {
      S.status = 'failed';
      S.error = (e && e.message) || String(e);
      S.embedder = null;
      S.vectors = null;
      console.warn('[retrieval] 向量模型不可用，降级为关键词检索：', S.error);
      if (onStatus) onStatus('failed', 0);
      return false;
    });
  }

  function embed(texts) {
    return S.embedder(texts, { pooling: 'mean', normalize: true }).then(function (t) {
      return t.tolist();
    });
  }

  /* ---------------- 检索 ---------------- */

  function search(query, ctx) {
    ctx = ctx || {};
    var pages = S.pages || [];
    var qn = normalize(query);

    var lexAll = pages.map(function (p) { return lexical(qn, p); });

    var vecReady = S.status === 'ready' && S.vectors;

    var vecP = vecReady
      ? embed([QUERY_PREFIX + query]).then(function (v) { return v[0]; }).catch(function () { return null; })
      : Promise.resolve(null);

    return vecP.then(function (qv) {
      var rows = pages.map(function (p, i) {
        var v = 0;
        if (qv && S.vectors[i]) {
          /* bge 的中文余弦大多落在 0.3~0.8，做一次线性拉伸再参与加权 */
          v = clamp((cos(qv, S.vectors[i]) - 0.30) / 0.45, 0, 1);
        }
        var l = lexAll[i].score;
        var k = lexAll[i].keyHit ? 1 : 0;
        var coh = (ctx.topicId === p.id) ? 1 : 0;
        var cov = (ctx.covered && ctx.covered.indexOf(p.id) !== -1) ? 1 : 0;

        var score = qv
          ? W.vec * v + W.lex * l + W.key * k + W.coh * coh - W.pen * cov
          : 0.68 * l + 0.20 * k + 0.12 * coh - W.pen * cov;

        return {
          page: p,
          score: clamp(score, 0, 1),
          vec: v,
          lex: l,
          key: k,
          hit: lexAll[i].hit
        };
      });

      rows.sort(function (a, b) { return b.score - a.score; });
      return rows;
    });
  }

  /* 便利方法：是否算"明确命中" */
  function isClear(rows) {
    if (!rows || !rows.length) return false;
    var top = rows[0];
    var second = rows[1] || { score: 0 };
    return top.score >= W.hit && (top.score - second.score) >= W.margin;
  }

  global.Retrieval = {
    init: init,
    search: search,
    isClear: isClear,
    thresholds: W,
    normalize: normalize,
    state: S
  };
})(window);
