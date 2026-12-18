# 云启助手 · 桌面端

开机 → 屏幕上出现助手（待机态）→ 对着麦克风说一句 → 资料 / 视频 / PPT 铺满屏幕 → 说「收起」回到待机。

---

## 一、在会场那台机器上部署（三步）

1. **整个 `D:\code\汇报` 目录拷过去**（约 60MB，含向量模型与 Python 运行时，不需要装任何东西）
2. 双击 **`启动云启助手.bat`**，确认能全屏打开、能说话
3. 双击 **`desktop\install-autostart.bat`**，写进「启动」文件夹，下次开机自动起来

- 取消自启：`desktop\remove-autostart.bat`
- 临时停掉：`desktop\stop.bat`
- 出问题看日志：`desktop\log.txt`

> 目录里必须带 `desktop\runtime\`（16MB 的嵌入式 Python）。如果丢了，用任意一台装了 Python 3.8+ 的机器跑 `python app.py` 也能起，只是不能免安装。

---

## 二、目录

```
启动云启助手.bat        双击入口（内部转调 desktop\start.bat）
web/                    页面本体（这就是"展示层"）
  index.html            桌面态 + 内容流 + 媒体层
  kb.js                 资料库：每段资料 + 它的口播说法
  media/                视频与 PPT 导出的页图
desktop/
  app.py                起本地服务 + 用 Edge/Chrome 应用模式全屏打开
  serve.py              静态服务（支持 Range，视频能拖进度）
  start.bat             带参启动
  launch.vbs            无窗口启动，自启用
  install.py            写 / 删开机自启项
  runtime/              嵌入式 Python 3.8，免安装
```

---

## 三、启动参数

```bat
desktop\start.bat                 全屏（默认）
desktop\start.bat --kiosk         更严格，F11 也退不出
desktop\start.bat --window        窗口模式，调试用
desktop\start.bat --no-browser    只起服务，自己用浏览器开
desktop\start.bat --port 8899     换端口
```

---

## 四、为什么是浏览器，不是 Electron

目标机是 **i5-4210M / 4GB / 触控一体机**。

- Electron 空载 300MB 起，两个窗口加渲染，4GB 会明显吃紧；而且新版 Electron 已不支持 Win7。
- 浏览器应用模式（`--app`）没有地址栏、没有标签页，看起来就是一个桌面程序；内存由浏览器统一管，页面本身很轻。
- 顺带白拿 Web Speech、`<video>`、字体渲染、触控滚动这些能力。

**代价要说清楚**：它不是悬浮在 Windows 桌面上的小挂件，而是占满整屏的「桌面态」。汇报场景里这台机器就是用来放的，这样反而更稳；如果确实要一个飘在桌面上的小形象，需要写原生透明置顶窗口（WPF / PyQt），是另一个量级的工程。

---

## 五、麦克风与外接设备

- 启动参数里带了 `--use-fake-ui-for-media-stream`，**浏览器自动授权麦克风**，无人值守不会卡在权限弹窗。
- 接了多个录音设备时，语音条右侧会出现「麦克风」下拉，选领夹麦即可，不用去改系统默认录音设备。
- 建议：无线领夹麦（近场）走语音，翻页笔的 PageUp / PageDown 走兜底（`PageDown` 直接跳到下一段没讲的内容）。

---

## 六、断网了还能用吗

| 能力 | 断网时 |
| --- | --- |
| 打开页面、检索资料、翻页、放视频 / PPT | 正常，全部本地 |
| 语音识别 | **失效**（Web Speech 依赖浏览器厂商的在线服务） |
| 向量检索 | 正常（模型在本地 `web/models/`） |

现场没网的两个办法：

1. 用底部输入框，或直接点页面里的建议短语——完全本地，零依赖。
2. 接本地 ASR：Vosk 中文小模型约 40MB，CPU 可跑。`voice.js` 里 `onFinal(text)` 是唯一入口，把识别结果喂进去即可，其它逻辑不用动。这块还没做，需要就说。

---

## 七、PPT 与视频怎么放进来

浏览器不能直接渲染 `.pptx`，需要一次性转成图片：

1. PowerPoint 里「另存为 → PNG」，或「导出 → 更改文件类型 → PNG」，得到每页一张图
2. 图片放进 `web/media/`
3. 在 `web/kb.js` 里加一条 `type: 'media'` 的资料（照抄 `deck` 那条，改 `slides` 路径即可）
4. 视频直接放 `web/media/`，`kind: 'video'`，`src` 指向文件

**命名建议**：`media/产品介绍-1.png`、`-2.png`……按顺序排，`kb.js` 里就是数组顺序。

---

## 八、低配机器的开关

如果那台机器跑起来发涩（4GB 内存同时跑 Edge + 24MB 向量模型）：

编辑 `web/config.js`：

```js
retrieval: { vector: 'off' }
```

就只用关键词检索，内存立刻降下来；代价是口语化说法（「钱从哪来的」这种）命中率下降，讲稿原句（`say` 字段）仍然 100% 命中。

也可以只在某次打开时临时关闭：地址后面加 `?lite=1`。
