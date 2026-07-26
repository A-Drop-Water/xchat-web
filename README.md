# XChat Web

XChat Web 是好友与小群 HTTP 接口的本地联调前端。当前不包含消息发送、会话列表、聊天记录或 WebSocket 业务消息。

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

## 原生版本归档

迁移前的原生 HTML/CSS/JavaScript 页面和 Node 内置测试已保留在 Git 分支 `archive/native-web-2026-07-26`；该分支只用于回溯，不再作为当前开发入口。
