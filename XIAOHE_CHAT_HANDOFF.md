# 小禾聊天演示 · 前端交接

这个分支增加了一套独立的「整理卧室毛巾」聊天演示，基于 `main` 的 `b4a4c48`。原来的地图、对话、任务和设置仍从 `index.html` 打开。可以先合并独立演示，再把选中的聊天交互接到主界面。

## 怎么打开

| 你要看的内容 | 打开方式 |
| --- | --- |
| 原来的主界面 | 双击 `index.html` |
| 新聊天界面和交互 | 双击 `xiaohe-chat-mockup.html`，无需密钥，使用本地规则 |
| 大模型识别指令 | 从仓库根目录运行下方命令，再打开终端里显示的网址 |

模型模式需要 Python 3.9 或更新版本。服务用 Python 标准库，无需安装额外依赖。

```bash
python3 scripts/xiaohe_chat_server.py
```

在同一台电脑打开 [http://127.0.0.1:4174/](http://127.0.0.1:4174/)。Windows 可把 `python3` 换成 `py -3`。端口占用时可加 `--port 4175`，然后打开新端口。

### 配置模型

- **Kimi Code（中国区）**：先运行下方命令，按提示输入你有权使用的 key。输入时不会回显。启动服务后，刷新聊天页会默认启用 Kimi。海外区加 `--kimi-region global`。
- **Kimi API 开放平台**：这两种密钥来自不同产品。如果用开放平台的密钥，加 `--kimi-product platform`，按账号所在区域选择 `--kimi-region china` 或 `--kimi-region global`。
- **其他兼容服务**：在网页右上角点「模型接入」，填 API 地址、模型名称和密钥，点「测试并启用」。这里填的密钥只保留在当前页面会话。想回到离线体验，可以点「切回规则演示」。

```bash
python3 scripts/xiaohe_chat_server.py --set-kimi-key
```

通过命令配置的密钥保存在当前用户目录下的 `~/.config/xiaohe-chat/kimi.json`，不在仓库里。向服务方发送的内容包括当前指令、少量对话上下文和任务状态，演示图片留在本地。这个服务默认只监听本机。将来做多人网页时，需要由部署方配置服务端密钥、访问权限和限额，再把页面和接口通过同一站点提供。

## 设计与代码入口

| 文件 | 负责的内容 |
| --- | --- |
| [xiaohe-chat-mockup.html](xiaohe-chat-mockup.html) | 聊天布局、输入区、视角弹窗、模型设置 |
| [xiaohe-chat.js](xiaohe-chat.js) | 消息渲染、用户指令和任务状态、拍摄时间与演示快照、确认后的家庭习惯 |
| [scripts/xiaohe_chat_server.py](scripts/xiaohe_chat_server.py) | 从本机提供网页、调用兼容模型、解析和校验输出；`INSTRUCTIONS` 是提示词入口 |
| [xiaohe-chat-media/](xiaohe-chat-media/) | 生成的演示素材，包括夹取、受阻和几种放置结果 |

- 机器人回复用白底正文，摄像机图标在有快照的消息下方。理解确认、闲聊和普通追问可以只显示文字，执行开始、暂停、受阻和完成时展示快照。缺少对应画面时，会明确标记为上一张演示快照。
- 模型可以理解文字位置、轻聊并回到任务。用户说「你看着办」时可代选合适的位置；「放那边」指代不明时追问。一次性委托不写入家庭习惯，只有用户确认「记住」才在当前浏览器保存。
- 真实调用的是语言模型。动作、进度及照片都是本地模拟。任务状态由前端模拟流程推进，模型返回的内容不会直接生成执行成功记录，也没有机器人控制接口。

## 合并到主界面时

1. 先把 `feature/xiaohe-llm-chat` 合并到各自的集成分支，分别打开 `index.html` 和 `xiaohe-chat-mockup.html` 确认能独立运行。
2. 接主界面时，从 `index.html` 的 `openGuidanceChat`、`demoHouseholdReply` 和 `chatHistory` 开始。保留主界面的对话 ID、历史和任务关联，按需迁移「位置卡、任务状态、快照与视角入口」。聊天脚本操作自己的页面元素，直接在主页面加载整个脚本会缺少这些元素。
3. 把类型化的模型结果接到主界面的任务状态上。参考 `xiaohe-chat.js` 的 `modelRequest`、`applyDecision` 和 `replyToChat`。实际产品中的位置和进度需要从场景或执行系统核对，当前演示文本不应作为导航坐标或完成凭证。
4. 保持前端与模型代理同源。现有 Python 脚本只提供自己的演示文件，不会自动提供 `index.html`。接入真实后端时可以保留以下接口形状，或将它们映射到项目现有路由。

| 接口 | 输入与输出 |
| --- | --- |
| `GET /api/chat/health` | 返回服务标识和可选模型信息，不返回密钥 |
| `POST /api/chat/interpret` | 接收 `provider: "kimi"` 和 `context`，返回 `{ decision }`。测试连接时传 `test: true`，示例指令由服务端提供 |

`context` 包含 `phase`、`currentTarget`、`previousGuidance`、`message`，以及可选的 `previousChat`。返回的 `decision` 包含 `intent`、`target`、`dry`、`wet`、`reply`。例如 `intent: "place", target: "bed"` 可进入放置流程，`clarify` 只显示追问，`delegate` 表示本次代选。把模型回复作为文本渲染，按钮由客户端根据当前任务生成。

### 合并前试一轮

1. 发送「放到床上」，先出现纯文字确认，随后看到执行和完成快照。
2. 重新演示，发送「放那边」或「爱放哪放哪吧」，分别检查追问和自动代选。开启模型后试「别放衣柜，其他都行」，小禾应从剩下的位置选。
3. 开启模型后发送一句闲聊，检查小禾先接话，再引回当前任务，状态不自行变化。
4. 选择「首次执行受阻」，验证受阻信息、重试、暂停和摄像机入口。未配置密钥时仍能打开离线演示。
