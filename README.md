# XChat Web 连接管理验证客户端

这是一个原生 HTML、CSS、JavaScript 页面，用于人工验证 XChat 已实现的连接管理闭环，以及好友/小群 HTTP 接口。当前不包含消息发送、会话列表和聊天记录。

## 已实现范围

- 测试账号注册、验证码获取和系统账号展示；
- Sa-Token 登录、个人信息展示和浏览器本地退出；
- 点击进入聊天室后申请 `wsUrl + ticket`；
- 等待服务端 `CONNECTED` 后展示 `connectionId`；
- 展示控制消息、关闭码、关闭原因和最近 100 条连接事件；
- 展示预期 Redis 路由 Key；
- 同一账号第二个 `WEB` 标签页连接后，旧连接处理 `REPLACED / 4001` 且不自动重连；
- 主动断开和使用新 ticket 手动重新连接。
- 好友精确搜索、好友申请收发与处理、拉黑、取消拉黑、删除好友；
- 创建群、我的群组、群详情与成员列表、单人邀请和群主踢人。

“退出当前页面登录”只清除浏览器中的 token 并关闭当前 WebSocket，不会调用服务端注销接口，服务端 Sa-Token 会话可能仍在有效期内。

## 启动前提

1. 使用 JDK 21 启动 `xchat-server`；
2. MySQL 已执行 `xchat-server/src/sql/database.sql` 和 `user.sql`；
3. 后端可以访问配置的 MySQL 与 Redis；
4. HTTP 默认监听 `8080`，Netty WebSocket 默认监听 `8090`；
5. 后端日志出现“WebSocket 节点已注册”和“Netty WebSocket 服务已启动”。

如前端不是从默认 5173 端口启动，通过后端环境变量配置允许来源：

```powershell
$env:XCHAT_CORS_ALLOWED_ORIGINS='http://localhost:5173,http://127.0.0.1:5173'
```

不要把数据库或 Redis 密码写进仓库。使用本机环境变量注入对应连接信息。

## 启动前端

在 XChat 工作区根目录运行：

```powershell
python -m http.server 5173 --directory xchat-web
```

浏览器访问：

```text
http://localhost:5173
```

页面默认请求 `http://localhost:8080/api`。如果后端地址不同，在登录页展开“本地接口配置”修改。

登录后，在个人主页点击“测试好友与群组 API”进入对应页面。这个页面的每个按钮都直接请求后端当前接口；收到的 Pending 申请会保留并回传服务端要求的 `requestTime` 版本，避免手动复制版本值。群组操作使用后端返回的 `roomId`，不需要额外填写群 ID。

## 自动化检查

前端不需要安装依赖，使用 Node.js 内置测试：

```powershell
npm test
node --check js/app.js
```

## 正常验证流程

### 1. 注册与登录

1. 切换到“注册”，输入 11 位手机号和密码；
2. 点击“获取验证码”，测试验证码会自动填入；按钮会显示与后端一分钟频控一致的倒计时，刷新页面后仍会继续；
3. 注册成功后记录系统分配账号；
4. 点击“使用此账号登录”，输入密码；
5. 登录成功后应进入个人主页，此时还没有 WebSocket 连接。

### 2. 单连接与 Redis 路由

1. 点击“进入聊天室并建立连接”；
2. 页面状态依次变为“正在申请连接信息”“正在建立连接”“已连接”；
3. 页面显示 `connectionId` 和 Redis Key，例如：

```text
xchat:ws:route:7:WEB
```

在 Redis 客户端执行页面给出的命令：

```text
GET xchat:ws:route:7:WEB
PTTL xchat:ws:route:7:WEB
```

通过标准：Value 中的 `connectionId` 与页面完全一致，`clientType` 为 `WEB`，首次 TTL 大于 0 且不超过 120000 毫秒。

### 3. 路由续租

保持页面在线超过 30 秒，多次执行 `PTTL`。TTL 应周期性回升到接近 120000 毫秒，页面 `connectionId` 不变化。

### 4. 同端连接替换

1. 保持标签页 A 已连接；
2. 新开标签页 B，登录同一个账号并进入聊天室；
3. B 获得新的 `connectionId`，Redis 路由切换到 B；
4. A 收到 `KICKED / REPLACED`，随后以 `4001 / REPLACED` 关闭；
5. A 保持“已被同端新连接替换”，不会自动重连；
6. 等 A 完成关闭后再次 `GET`，Redis 中 B 的路由仍然存在。

第 6 步用于验证旧连接迟到的 `channelInactive` 不会误删新连接路由。

### 5. 主动断开

点击“主动断开”。页面应显示 `1000 / CLIENT_DISCONNECT`；服务端执行精确清理后，当前路由 Key 应不存在。再次点击“重新连接”会重新申请 ticket 并获得新的 `connectionId`。

## 异常验证参考

| 场景 | 页面预期 | 后端或 Redis 预期 |
| --- | --- | --- |
| token 缺失或失效 | 返回登录页并提示重新登录 | HTTP 业务码 `40100` |
| 没有 ACTIVE WebSocket 节点 | 展示暂无可用节点 | HTTP 业务码 `50007` |
| 申请连接时 Redis 不可用 | 展示连接服务暂不可用 | HTTP 业务码 `50008` |
| ticket 过期或已消费 | 展示通用握手失败 | Netty HTTP 401，不新增路由 |
| wsUrl 不可达 | 10 秒内进入连接失败 | 不产生有效路由 |
| 已连接后 Redis 连续续租失败 | 展示 `REDIS_UNAVAILABLE` | 两次失败后 `4004` 关闭 |
| 服务端优雅停止 | 展示 `SERVER_DRAINING` | `4003` 关闭并清理路由 |
| 网络异常 | 常见为 `1006` | 服务端清理或等待 120 秒 TTL 收敛 |

正常浏览器会自动回复服务端 Ping，因此不适合用此页面稳定制造 `4002 / HEARTBEAT_TIMEOUT`。该场景由后端测试或专用不响应客户端验证。
