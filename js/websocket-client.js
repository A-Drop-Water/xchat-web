import {
  ConnectionStatus,
  createInitialConnectionState,
  transitionConnectionState
} from "./connection-state.js";

const CONNECTED_TIMEOUT_MS = 10_000;

export class WebSocketClient {
  constructor({
    apiClient,
    WebSocketImpl = globalThis.WebSocket,
    setTimeoutImpl = globalThis.setTimeout?.bind(globalThis),
    clearTimeoutImpl = globalThis.clearTimeout?.bind(globalThis),
    onChange = () => {}
  }) {
    if (!apiClient || typeof apiClient.post !== "function") {
      throw new TypeError("WebSocketClient 缺少 API 客户端");
    }
    if (typeof WebSocketImpl !== "function") {
      throw new TypeError("当前环境不支持 WebSocket");
    }
    this.apiClient = apiClient;
    this.WebSocketImpl = WebSocketImpl;
    this.setTimeoutImpl = setTimeoutImpl;
    this.clearTimeoutImpl = clearTimeoutImpl;
    this.onChange = onChange;
    this.state = createInitialConnectionState();
    this.socket = null;
    this.connectedDeadline = null;
    this.operationId = 0;
    this.lastKickReason = "";
  }

  snapshot() {
    return {
      ...this.state,
      logs: this.state.logs.map(entry => ({
        ...entry,
        details: entry.details ? { ...entry.details } : undefined
      }))
    };
  }

  async connect() {
    const operationId = ++this.operationId;
    this.closeCurrentSocket("CLIENT_RECONNECT");
    this.lastKickReason = "";
    this.dispatch({ type: "REQUEST_INFO" });

    let connectionInfo;
    try {
      connectionInfo = await this.apiClient.post(
        "/ws/connection-info",
        { clientType: "WEB" }
      );
    } catch (error) {
      if (operationId === this.operationId) {
        this.dispatch({ type: "FAILED", message: error?.message || "获取连接信息失败" });
      }
      return this.snapshot();
    }
    if (operationId !== this.operationId) {
      return this.snapshot();
    }
    if (!connectionInfo?.wsUrl || !connectionInfo?.ticket) {
      this.dispatch({ type: "FAILED", message: "连接信息缺少 wsUrl 或 ticket" });
      return this.snapshot();
    }

    let socketUrl;
    try {
      socketUrl = new URL(connectionInfo.wsUrl);
      socketUrl.searchParams.set("ticket", connectionInfo.ticket);
    } catch {
      this.dispatch({ type: "FAILED", message: "服务端返回的 WebSocket 地址无效" });
      return this.snapshot();
    }

    this.dispatch({ type: "CONNECTING", wsUrl: connectionInfo.wsUrl });
    const socket = new this.WebSocketImpl(socketUrl.toString());
    this.socket = socket;
    this.bindSocket(socket, operationId);
    this.connectedDeadline = this.setTimeoutImpl(() => {
      if (!this.isCurrent(socket, operationId)
          || this.state.status === ConnectionStatus.CONNECTED) {
        return;
      }
      socket.close(4000, "CONNECTED_TIMEOUT");
      this.dispatch({ type: "FAILED", message: "10 秒内未收到 CONNECTED，连接已关闭" });
    }, CONNECTED_TIMEOUT_MS);
    return this.snapshot();
  }

  disconnect() {
    ++this.operationId;
    const socket = this.socket;
    this.socket = null;
    this.clearConnectedDeadline();
    if (socket) {
      this.detachSocket(socket);
      socket.close(1000, "CLIENT_DISCONNECT");
    }
    this.dispatch({ type: "MANUAL_DISCONNECT" });
  }

  destroy() {
    this.disconnect();
    this.onChange = () => {};
  }

  bindSocket(socket, operationId) {
    socket.onopen = () => {
      if (this.isCurrent(socket, operationId)) {
        this.dispatch({ type: "SOCKET_OPEN" });
      }
    };
    socket.onmessage = event => {
      if (this.isCurrent(socket, operationId)) {
        this.handleMessage(event.data);
      }
    };
    socket.onerror = () => {
      if (this.isCurrent(socket, operationId)) {
        this.dispatch({
          type: "FAILED",
          message: "WebSocket 连接或握手失败，请检查节点、ticket 和 Redis 状态"
        });
      }
    };
    socket.onclose = event => {
      if (!this.isCurrent(socket, operationId)) {
        return;
      }
      this.socket = null;
      this.clearConnectedDeadline();
      this.dispatch({
        type: "CLOSED",
        code: event.code,
        reason: event.reason || this.lastKickReason
      });
    };
  }

  handleMessage(raw) {
    if (typeof raw !== "string") {
      this.dispatch({ type: "DIAGNOSTIC", level: "WARN", message: "收到非文本控制消息" });
      return;
    }
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      this.dispatch({ type: "DIAGNOSTIC", level: "WARN", message: "协议消息不是合法 JSON" });
      return;
    }

    if (message?.type === "CONNECTED" && typeof message.connectionId === "string"
        && message.connectionId.trim()) {
      this.clearConnectedDeadline();
      this.dispatch({ type: "CONNECTED", connectionId: message.connectionId.trim() });
      return;
    }
    if (message?.type === "KICKED") {
      this.lastKickReason = String(message.reason || "UNKNOWN");
      this.dispatch({ type: "KICKED", reason: this.lastKickReason });
      return;
    }
    // 未知消息只记录类型，避免把未来业务负载或敏感字段写进诊断日志。
    this.dispatch({
      type: "DIAGNOSTIC",
      level: "WARN",
      message: `未知控制消息：${String(message?.type || "UNKNOWN")}`
    });
  }

  closeCurrentSocket(reason) {
    const socket = this.socket;
    this.socket = null;
    this.clearConnectedDeadline();
    if (socket) {
      this.detachSocket(socket);
      socket.close(1000, reason);
    }
  }

  detachSocket(socket) {
    socket.onopen = null;
    socket.onmessage = null;
    socket.onerror = null;
    socket.onclose = null;
  }

  clearConnectedDeadline() {
    if (this.connectedDeadline !== null) {
      this.clearTimeoutImpl(this.connectedDeadline);
      this.connectedDeadline = null;
    }
  }

  isCurrent(socket, operationId) {
    return this.socket === socket && this.operationId === operationId;
  }

  dispatch(event) {
    this.state = transitionConnectionState(this.state, event);
    this.onChange(this.snapshot());
  }
}
