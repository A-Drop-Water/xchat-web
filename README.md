# XChat Web

XChat Web 是 XChat 的 Web 客户端。界面仿照 QQ：登录注册后进入主界面，左侧导航栏提供“消息”与“联系人”，中间为会话列表，右侧为聊天窗口。私聊消息可靠写入走 HTTP，WebSocket 用于原生心跳与事务提交后的在线消息推送。

## 技术基线

- React 18 + TypeScript；
- Vite 5；
- React Router 6 管理页面访问边界；
- Zustand 管理浏览器登录态。

该组合与本机可运行的 Ragent 前端使用同一套核心框架和构建工具，后续可按页面、服务、状态和组件继续拆分。

## 当前功能

- 使用现有 XChat 用户系统登录与注册（手机号 + 验证码）；
- QQ 风格主界面：左侧导航栏（消息 / 联系人）、中间列表、右侧聊天窗口；
- 会话列表暂由联系人列表动态生成（每个好友一个会话，按最后消息时间倒序），后续改为请求后端会话接口；
- 联系人页展示当前好友列表，点击好友可进入对应会话；
- 个人资料编辑：点击左侧导航栏自己的头像进入，可修改昵称、个性签名与头像链接，保存后即时生效；
- 文本、图片、视频、文件消息发送；图片/视频/文件经预签名地址直传对象存储，前端为每次发送生成 `clientMessageId`，HTTP 失败重试不改变该值；
- 进入主界面即申请一次性 ticket 建立 `WEB` WebSocket，接收 `CONNECTED`、`REPLACED` 和 `MESSAGE`；断线重连后先携带本地最大服务端 messageId 拉取近期消息，再刷新会话列表；
- 浏览器在协议层自动回复服务端 Ping 的 Pong；不使用自定义文本心跳；
- 统一处理后端 `BaseResponse` 与 Sa-Token 动态请求头。

## 启动

先启动 `xchat-server` 及其 MySQL、Redis 依赖，再在本目录运行：

```powershell
npm install
npm run dev
```

浏览器访问 `http://localhost:5173`。开发服务器把 `/api` 代理到 `http://localhost:8080`，所以页面默认请求后端的 `/api` 上下文。

如需连接其他后端，在本地创建 `.env.local`：

```text
VITE_API_BASE_URL=http://localhost:8080/api
```

## 验证

```powershell
npm run build
```

真实联调时需要先准备两个正常好友账号：A 向 B 发送消息后，本地气泡立即显示 `sending`，Broker 受理的 HTTP 200 会把它改为 `sent`，A 不等待自己的 WebSocket 回声。B 在线时通过 WebSocket 收到 `MESSAGE`；B 离线重连后会按 messageId 拉取近期消息并刷新会话列表，点进本地落后的会话时再补历史。

## 原生版本归档

迁移前的原生 HTML/CSS/JavaScript 页面和 Node 内置测试已保留在 Git 分支 `archive/native-web-2026-07-26`；该分支只用于回溯，不再作为当前开发入口。
