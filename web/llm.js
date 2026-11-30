/* llm.js —— 模型兜底
 * 本地兜底：同义词改写 + 重新检索（零延迟、可预期）
 * 模型兜底：配置 OpenAI 兼容端点后，让大模型在候选里"挑一个"，不让它生成内容
 */
(function (global) {
  'use strict';

  function cfg() { return (global.APP_CONFIG && global.APP_CONFIG.llm) || {}; }

  /* 口语 → 规范说法。顺序有讲究：越具体的规则越靠前，避免互相稀释 */
  var SYNONYMS = [
    [/(从哪来|哪来的钱|钱从哪|收入来源|靠什么赚)/, '收入结构 产品线 构成'],
    [/(赚了多少|赚得多|净利|利润|赚不赚钱)/, '利润 净利率 业绩'],
    [/(靠什么赢|怎么赢|凭什么|强在哪)/, '优势 竞争 对手'],
    [/(人够不够|人手|人员够|编制)/, '人数 团队 编制'],
    [/(对手|竞品|友商|同行|别家)/, '竞争 优势 对比'],
    [/(那边|那里|地区|这块|这边)/, '区域 分布'],
    [/(多少钱|收入|营收|营业额|进账)/, '营收 金额'],
    [/(多少人|几个人|人数)/, '人数 团队'],
    [/(怎么干|打法|思路|下一步|打算)/, '规划 计划 目标'],
    [/(问题|困难|隐患|短板)/, '风险 挑战'],
    [/(客户|甲方|用户)/, '案例 客户 续约'],
    [/(去年比|同比|环比|增长|涨了|增速)/, '趋势 走势 同比'],
    [/(怎么样|好不好|表现如何|情况如何)/, '情况 表现']
  ];

  function configured() {
    var c = cfg();
    return !!(c.baseUrl && c.model);
  }

  /* 改写：把口语补成规范说法；没有可补的就返回空 */
  function expand(q) {
    var add = [];
    SYNONYMS.forEach(function (pair) {
      if (pair[0].test(q)) add.push(pair[1]);
    });
    if (!add.length) return '';
    return q + ' ' + add.join(' ');
  }

  /* ---------------- 远端模型 ---------------- */

  function callModel(query, cands) {
    var list = cands.map(function (c) {
      return '- id：' + c.page.id + '｜标题：' + c.page.title + '｜摘要：' + String(c.page.summary || '').slice(0, 60);
    }).join('\n');

    var prompt =
      '你是汇报系统的路由模块。用户说了一句话，请从候选段落中选出最应该展示的那一段。\n\n' +
      '用户说：' + query + '\n\n候选：\n' + list + '\n\n' +
      '只输出 JSON，不要解释：{"id":"候选id","confidence":0到1}。若都不相关，输出 {"id":"","confidence":0}。';

    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, cfg().timeout || 2500);

    return fetch(String(cfg().baseUrl).replace(/\/$/, '') + '/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + (cfg().apiKey || '')
      },
      body: JSON.stringify({
        model: cfg().model,
        temperature: 0,
        max_tokens: 60,
        messages: [{ role: 'user', content: prompt }]
      })
    }).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      var text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
      var m = text.match(/\{[\s\S]*?\}/);
      if (!m) return null;
      var obj;
      try { obj = JSON.parse(m[0]); } catch (e) { return null; }
      if (!obj.id) return null;
      var hit = null;
      cands.forEach(function (c) { if (c.page.id === obj.id) hit = c; });
      if (!hit) return null;
      var conf = typeof obj.confidence === 'number' ? obj.confidence : 0.8;
      if (conf < 0.35) return null;
      return { page: hit.page, via: 'model', score: conf, note: '模型兜底' };
    }).catch(function (e) {
      clearTimeout(timer);
      console.warn('[llm] 模型兜底失败：', e && e.message);
      return null;
    });
  }

  function arbitrate(query, cands) {
    var top = (cands || []).slice(0, 3);
    if (!top.length || !configured()) return Promise.resolve(null);
    return callModel(query, top);
  }

  global.LLM = {
    expand: expand,
    arbitrate: arbitrate,
    isRemote: configured
  };
})(window);
