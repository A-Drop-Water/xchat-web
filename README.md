# XChat Web

XChat Web 是好友、小群与私聊文本接口的本地联调前端。私聊消息可靠写入走 HTTP，WebSocket 用于原生心跳与事务提交后的在线消息推送。

## 技术基线

- React 18 + TypeScript；
- Vite 5；
- React Router 6 管理页面访问边界；
- Zustand 管理浏览器登录态。

该组合与本机可运行的 Ragent 前端使用同一套核心框架和构建工具，后续可按页面、服务、状态和组件继续拆分。

## 当前功能

- 使用现有 XChat 用户系统登录并读取个人信息；
- 用户 ID 精确搜索、好友申请、同意、拒绝、拉黑、取消拉黑和删除；
- 创建群、查询我的群、详情和成员、单人邀请、群主踢人；
- 好友间点对点 TEXT 消息发送；前端为每次发送生成 `clientMessageId`，HTTP 失败时不要改变该值后再重试；
- 进入“私聊消息”页后申请一次性 ticket 建立 `WEB` WebSocket，接收 `CONNECTED`、`REPLACED` 和 `MESSAGE`；
- 浏览器在协议层自动回复服务端 Ping 的 Pong；不使用自定义文本心跳。断线后可手动重新申请 ticket，并通过 Inbox sequence 调用同步接口补拉；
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

真实联调时需要先准备两个正常好友账号：A 在“私聊消息”页填写 B 的用户 ID 并发送文本；B 建立 WebSocket 后会收到 `MESSAGE`。即使 B 当时离线，重新连接后点击“同步消息”也会按 Inbox sequence 补拉。HTTP 成功代表消息已提交；仅未收到 WebSocket 推送时不要重新发送。

## 原生版本归档

迁移前的原生 HTML/CSS/JavaScript 页面和 Node 内置测试已保留在 Git 分支 `archive/native-web-2026-07-26`；该分支只用于回溯，不再作为当前开发入口。
