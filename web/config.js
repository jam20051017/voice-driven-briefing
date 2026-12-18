/* config.js —— 可选配置。留空则使用本地策略兜底 */
window.APP_CONFIG = {
  llm: {
    /* 填上任意 OpenAI 兼容端点即可启用"模型兜底"，留空则用本地策略 */
    baseUrl: '',        // 例：https://api.xxx.com/v1
    apiKey: '',
    model: '',          // 例：qwen-plus / gpt-4o-mini
    timeout: 2500
  },
  retrieval: {
    /* 向量检索开关：'auto' 自动，'off' 只用关键词（老机器更省内存），'on' 强制 */
    vector: 'auto',
    /* 重排权重：向量 / 关键词 / 命中词 / 上下文 */
    wVec: 0.54,
    wLex: 0.28,
    wKey: 0.12,
    wCoh: 0.06,
    coveredPenalty: 0.05,
    /* 判定为"明确命中"的门槛 */
    hitScore: 0.52,
    hitMargin: 0.06
  }
};
