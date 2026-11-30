/* voice.js —— 语音输入层
 * 职责：设备选择、电平反馈、识别生命周期、静音自动收尾、热词纠正
 * 对外：Voice.init(opts) / Voice.start() / Voice.stop() / Voice.toggle() / Voice.supported()
 */
(function (global) {
  'use strict';

  var SR = global.SpeechRecognition || global.webkitSpeechRecognition;

  var cb = {};
  var recog = null;

  var state = 'idle';       /* idle | listening */
  var holding = false;      /* 用户是否仍按住 */
  var manualStop = false;   /* 主动停止，避免 onend 自动重启 */
  var buf = '';
  var restartTimer = 0;
  var restarts = 0;
  var startedAt = 0;
  var lastVoiceAt = 0;
  var sawVoice = false;
  var justFinalAt = 0;

  var stream = null;
  var audioCtx = null;
  var analyser = null;
  var dataBuf = null;
  var raf = 0;
  var deviceId = '';
  var levelCb = null;

  var hot = [];

  /* ---------------- 热词纠正 ---------------- */

  function ed1(a, b) {
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    var i = 0, j = 0, diff = 0;
    while (i < la && j < lb) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++diff > 1) return false;
      if (la > lb) i++;
      else if (lb > la) j++;
      else { i++; j++; }
    }
    return diff + (la - i) + (lb - j) <= 1;
  }

  /* 同音误听：只修明确的、已确认的错法，避免误改正常口语 */
  var CONFUSION = [
    ['云起科技', '云启科技'],
    ['星河很行', '星河银行'],
    ['星河银行行', '星河银行'],
    ['数据中太', '数据中台'],
    ['数据中台台', '数据中台'],
    ['毛利律', '毛利率'],
    ['净利润润', '净利润'],
    ['续越率', '续约率'],
    ['华冬区', '华东区'],
    ['华北去', '华北区'],
    ['华南去', '华南区']
  ];

  function correct(text) {
    if (!text) return text;
    var out = text;

    /* 第一层：同音词表 */
    CONFUSION.forEach(function (pair) {
      if (out.indexOf(pair[0]) !== -1) out = out.split(pair[0]).join(pair[1]);
    });

    /* 第二层：只对 4 字以上的专有名词做"前两字相同、仅差一个"的纠正
       门槛定得高是有意的——中文里随便换一个字就可能是另一个正常词组 */
    for (var h = 0; h < hot.length; h++) {
      var w = hot[h];
      var L = w.length;
      if (L < 4 || out.indexOf(w) !== -1) continue;
      for (var i = 0; i + L <= out.length; i++) {
        var seg = out.substr(i, L);
        if (seg.slice(0, 2) !== w.slice(0, 2)) continue;
        if (ed1(seg, w)) {
          out = out.slice(0, i) + w + out.slice(i + L);
          return out;
        }
      }
    }
    return out;
  }

  /* ---------------- 电平 ---------------- */

  function loop() {
    raf = requestAnimationFrame(loop);
    if (!analyser || !dataBuf) return;

    analyser.getFloatTimeDomainData(dataBuf);
    var sum = 0;
    for (var i = 0; i < dataBuf.length; i++) sum += dataBuf[i] * dataBuf[i];
    var rms = Math.sqrt(sum / dataBuf.length);
    var lv = Math.max(0, Math.min(1, (rms - 0.006) / 0.055));

    if (levelCb) levelCb(lv);

    if (lv > 0.22) {
      lastVoiceAt = Date.now();
      sawVoice = true;
    }

    /* 静音自动收尾：已经开始说过话，且停止发声超过 1.8 秒 */
    if (state === 'listening' && sawVoice && Date.now() - lastVoiceAt > 1800) {
      api.stop(true);
    }
  }

  function ensureMic() {
    if (stream) return Promise.resolve(stream);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return Promise.reject(new Error('no-media'));
    }
    var constraints = { audio: deviceId ? { deviceId: { exact: deviceId } } : true };
    return navigator.mediaDevices.getUserMedia(constraints).then(function (s) {
      stream = s;
      var Ctx = global.AudioContext || global.webkitAudioContext;
      audioCtx = new Ctx();
      var src = audioCtx.createMediaStreamSource(s);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.6;
      dataBuf = new Float32Array(analyser.fftSize);
      src.connect(analyser);
      if (!raf) loop();
      return s;
    });
  }

  function listDevices() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return Promise.resolve([]);
    return navigator.mediaDevices.enumerateDevices().then(function (all) {
      var ins = all.filter(function (d) { return d.kind === 'audioinput'; });
      if (cb.onDevices) cb.onDevices(ins, deviceId);
      return ins;
    });
  }

  /* ---------------- 识别 ---------------- */

  function buildRecog() {
    if (!SR) return null;
    var r = new SR();
    r.lang = 'zh-CN';
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;

    r.onstart = function () {
      state = 'listening';
      if (cb.onState) cb.onState('listening');
    };

    r.onresult = function (ev) {
      var fin = '', itm = '';
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        var res = ev.results[i];
        if (res.isFinal) fin += res[0].transcript;
        else itm += res[0].transcript;
      }
      buf += fin;
      var now = (buf + itm).trim();
      if (now && cb.onInterim) cb.onInterim(now);
    };

    r.onerror = function (ev) {
      var code = ev.error;
      if (code === 'aborted') return;
      holding = false;
      manualStop = true;
      state = 'idle';
      if (cb.onState) cb.onState('idle');
      if (code !== 'no-speech' && cb.onError) cb.onError(code);
    };

    r.onend = function () {
      clearTimeout(restartTimer);

      /* 还没松手就断了（Chrome 静默超时），自动续上，避免丢话；
         但要防止空转：连续重启过多、或一直没检测到人声，就收尾 */
      if (holding && !manualStop) {
        restarts++;
        if (restarts > 8 || (!sawVoice && restarts > 3)) {
          api.stop(true);
          return;
        }
        restartTimer = setTimeout(function () {
          try { r.start(); } catch (e) {}
        }, 80);
        return;
      }

      state = 'idle';
      if (cb.onState) cb.onState('idle');

      var text = correct(buf.trim());
      buf = '';
      if (text) {
        justFinalAt = Date.now();
        if (cb.onFinal) cb.onFinal(text);
      } else if (Date.now() - justFinalAt > 800 && cb.onEmpty) {
        /* 刚出过结果就不再提示"没听到"，避免连续 onend 时覆盖上屏反馈 */
        cb.onEmpty();
      }
    };

    return r;
  }

  /* ---------------- 对外 ---------------- */

  var api = {
    supported: function () { return !!SR; },
    hasMic: function () { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia); },

    init: function (opts) {
      cb = opts || {};
      levelCb = cb.onLevel || null;
      hot = (cb.hotwords || []).filter(function (w) { return w && w.length >= 3; });
      recog = buildRecog();
      if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
        navigator.mediaDevices.addEventListener('devicechange', function () { listDevices(); });
      }
      if (recog) {
        /* 静默申请一次权限：成功则电平与设备列表就绪，失败不打扰 */
        ensureMic().then(listDevices).catch(function () {});
      }
    },

    start: function () {
      if (!recog || state === 'listening') return;
      holding = true;
      manualStop = false;
      buf = '';
      startedAt = Date.now();
      lastVoiceAt = startedAt;
      sawVoice = false;
      restarts = 0;
      /* 电平与设备列表是增强项，失败不影响识别本身；麦克风问题交给 ASR 报 */
      ensureMic().then(function () { return listDevices(); }).catch(function () {});
      try { recog.start(); } catch (e) {}
    },

    stop: function (auto) {
      if (!recog) return;
      holding = false;
      manualStop = true;
      try { recog.stop(); } catch (e) {}

      /* 兜底：万一 onend 没回来，1.5 秒后强制回到空闲，避免卡在"正在听" */
      setTimeout(function () {
        if (state === 'listening') {
          state = 'idle';
          if (cb.onState) cb.onState('idle');
          var text = correct(buf.trim());
          buf = '';
          if (text && cb.onFinal) cb.onFinal(text);
        }
      }, 1500);

      if (auto && cb.onState) cb.onState('idle');
    },

    toggle: function () {
      if (state === 'listening') api.stop(false);
      else api.start();
    },

    setDevice: function (id) {
      if (state === 'listening') return Promise.resolve(false);
      deviceId = id || '';
      if (stream) {
        stream.getTracks().forEach(function (t) { t.stop(); });
        stream = null;
        analyser = null;
        dataBuf = null;
      }
      return ensureMic().then(listDevices).then(function () { return true; }).catch(function () { return false; });
    },

    isListening: function () { return state === 'listening'; }
  };

  global.Voice = api;
})(window);
