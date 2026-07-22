export const ConnectionStatus = Object.freeze({
  DISCONNECTED: "DISCONNECTED",
  REQUESTING_INFO: "REQUESTING_INFO",
  CONNECTING: "CONNECTING",
  CONNECTED: "CONNECTED",
  MANUAL_DISCONNECTED: "MANUAL_DISCONNECTED",
  FAILED: "FAILED",
  REPLACED: "REPLACED"
});

const SENSITIVE_KEYS = new Set(["ticket", "tokenvalue"]);

function sanitizeDetails(details) {
  if (!details || typeof details !== "object") {
    return undefined;
  }
  const safe = {};
  for (const [key, value] of Object.entries(details)) {
    if (!SENSITIVE_KEYS.has(key.toLowerCase())) {
      safe[key] = value;
    }
  }
  return Object.keys(safe).length ? safe : undefined;
}

function eventTime(at) {
  return at || new Date().toLocaleTimeString("zh-CN", { hour12: false });
}

function appendLog(state, event, message, level = "INFO", details) {
  const entry = {
    at: eventTime(event.at),
    level,
    message
  };
  const safeDetails = sanitizeDetails(details);
  if (safeDetails) {
    entry.details = safeDetails;
  }
  return [...state.logs, entry].slice(-100);
}

export function createInitialConnectionState() {
  return {
    status: ConnectionStatus.DISCONNECTED,
    wsUrl: "",
    connectionId: "",
    latestControlMessage: "",
    closeCode: null,
    closeReason: "",
    lastError: "",
    allowAutomaticReconnect: false,
    logs: []
  };
}

export function transitionConnectionState(state, event) {
  switch (event.type) {
    case "REQUEST_INFO":
      return {
        ...state,
        status: ConnectionStatus.REQUESTING_INFO,
        wsUrl: "",
        connectionId: "",
        latestControlMessage: "",
        closeCode: null,
        closeReason: "",
        lastError: "",
        logs: appendLog(state, event, "正在申请 WebSocket 连接信息")
      };
    case "CONNECTING":
      return {
        ...state,
        status: ConnectionStatus.CONNECTING,
        wsUrl: event.wsUrl || "",
        logs: appendLog(state, event, "已取得连接地址，正在建立 WebSocket", "INFO", {
          wsUrl: event.wsUrl || ""
        })
      };
    case "SOCKET_OPEN":
      return {
        ...state,
        // 浏览器 open 只代表协议升级完成，必须继续等待服务端 CONNECTED。
        status: ConnectionStatus.CONNECTING,
        logs: appendLog(state, event, "WebSocket 已打开，等待服务端登记路由")
      };
    case "CONNECTED":
      return {
        ...state,
        status: ConnectionStatus.CONNECTED,
        connectionId: event.connectionId,
        latestControlMessage: "CONNECTED",
        lastError: "",
        logs: appendLog(state, event, "收到 CONNECTED，业务连接建立成功", "SUCCESS", {
          connectionId: event.connectionId
        })
      };
    case "KICKED": {
      const replaced = event.reason === "REPLACED";
      return {
        ...state,
        status: replaced ? ConnectionStatus.REPLACED : state.status,
        latestControlMessage: `KICKED / ${event.reason || "UNKNOWN"}`,
        allowAutomaticReconnect: false,
        logs: appendLog(state, event, `收到服务端踢出通知：${event.reason || "UNKNOWN"}`, "WARN")
      };
    }
    case "CLOSED": {
      const replaced = state.status === ConnectionStatus.REPLACED
        || event.code === 4001
        || event.reason === "REPLACED";
      const manual = state.status === ConnectionStatus.MANUAL_DISCONNECTED;
      const status = replaced
        ? ConnectionStatus.REPLACED
        : manual
          ? ConnectionStatus.MANUAL_DISCONNECTED
          : ConnectionStatus.FAILED;
      const reason = event.reason || (event.code === 1006 ? "ABNORMAL_CLOSE" : "UNKNOWN");
      return {
        ...state,
        status,
        closeCode: event.code ?? null,
        closeReason: reason,
        lastError: status === ConnectionStatus.FAILED ? `连接已关闭：${reason}` : state.lastError,
        allowAutomaticReconnect: false,
        logs: appendLog(state, event, `WebSocket 已关闭：${event.code ?? "未知"} / ${reason}`,
          replaced || manual ? "WARN" : "ERROR")
      };
    }
    case "MANUAL_DISCONNECT":
      return {
        ...state,
        status: ConnectionStatus.MANUAL_DISCONNECTED,
        closeCode: 1000,
        closeReason: "CLIENT_DISCONNECT",
        lastError: "",
        allowAutomaticReconnect: false,
        logs: appendLog(state, event, "用户主动断开 WebSocket", "INFO")
      };
    case "FAILED":
      return {
        ...state,
        status: ConnectionStatus.FAILED,
        lastError: event.message || "连接失败",
        allowAutomaticReconnect: false,
        logs: appendLog(state, event, event.message || "连接失败", "ERROR")
      };
    case "DIAGNOSTIC":
      return {
        ...state,
        logs: appendLog(state, event, event.message || "连接诊断", event.level || "INFO", event.details)
      };
    default:
      return state;
  }
}
