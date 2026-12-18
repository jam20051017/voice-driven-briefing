# 云启助手 · 语音驱动的资料汇报系统

[![License: MIT](https://img.shields.io/badge/License-MIT-2ea44f.svg)](LICENSE)
[![HTML5](https://img.shields.io/badge/HTML5-Vanilla%20JS-e34f26.svg?logo=html5&logoColor=white)](https://developer.mozilla.org/docs/Web/HTML)
[![Web Speech](https://img.shields.io/badge/Web%20Speech-API-4285f4.svg?logo=googlechrome&logoColor=white)](https://developer.mozilla.org/docs/Web/API/Web_Speech_API)

> **EN:** A voice-driven briefing system. Say a sentence and the matching material streams into a single scrolling canvas; say "收起" to dismiss media. No slides, no page numbers.

不是幻灯片。你说一句，一段资料就以章节的形式出现在下面；继续说，页面一直往下长；讲过的都还在，可以往回滚。

视觉上是**编辑式年报**风格（留白、细线、字号层级、数字放大），不是卡片看板。

## 功能

- **语音交互**：按住空格说话，停顿 1.8 秒自动收尾；底部输入框可代替语音
- **流式画布**：内容只追加不覆盖，旧章节保持完整，可随时回滚查看
- **智能匹配**：本地向量检索（`web/models/`）+ 关键词，匹配分低于阈值不响应，避免乱跳
- **全屏媒体层**：说「放一下宣传片」播视频，说「看一下产品 PPT」播 PPT，说「下一页」「收起」控制
- **追问与纠错**：识别追问并留在当前章节；同音热词纠正；说不准时给 3 个候选
- **环境体检**：`web/diag.html` 逐项检测浏览器、语音接口、麦克风、向量模型耗时
- **桌面端**：`desktop/` 免安装启动（全屏浏览器应用模式）、开机自启、内嵌 Python 运行时
- **离线可用**：页面、检索、视频、PPT 全部本地；仅语音识别依赖浏览器在线服务

## 快速开始

```bash
cd web
python -m http.server 8125
# 浏览器打开 http://localhost:8125 ，允许麦克风权限
```

Windows 用户可直接双击根目录的 `启动云启助手.bat`（桌面端全屏启动 + 开机自启见 `desktop/`）。

可以试着说：「整体情况怎么样」「看一下四个季度的趋势」「华东区表现怎么样」「有什么风险」「回桌面」。

PPT 导入：

```bash
python tools/import_pptx.py "产品介绍.pptx" --name deck    # 导出逐页 PNG 到 web/media/
python tools/import_pptx.py --check                         # 检查本机可用后端
```

## 目录

```
web/                     页面本体
├─ index.html            桌面态 + 内容流 + 媒体层
├─ app.js / kb.js        交互、资料库与口播说法
├─ retrieval.js          本地向量检索
├─ diag.html             环境体检
├─ media/                视频与 PPT 页图
└─ models/               本地向量模型
desktop/                 桌面端（启动器、静态服务、开机自启）
tools/                   PPTX 导入、媒体生成脚本
demo/                    早期原型
```

## 设计取舍

- 不替换只追加、旧内容不折叠 —— 保持「一条讲下来」的结构感
- 说不准就不动 —— 现场汇报宁可不响应，也不能乱跳
- 助手一直在但不抢戏（内容态缩成左下角小圆点）
- 不出现页码和进度 —— 避免观众预期回到幻灯片

更多细节（语音输入实现、媒体层、环境体检、部署参数）见 [`web/README.md`](./web/README.md) 与 [`desktop/README.md`](./desktop/README.md)。

## 贡献与反馈

这是一个偏展示场景的实验性项目，欢迎交流想法或提 Issue。如果对你有启发，欢迎点个 ⭐ **Star** 支持一下。
