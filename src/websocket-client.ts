import { api } from "./api";
import type { ConnectionInfo, InboxMessage } from "./types";

export type WebSocketStatus = "DISCONNECTED" | "REQUESTING" | "CONNECTING" | "CONNECTED" | "REPLACED" | "FAILED";

interface WebSocketCallbacks {
  onStatus: (status: WebSocketStatus, detail?: string) => void;
  onMessage: (message: InboxMessage) => void;
  onConnectionId: (connectionId: string) => void;
}

/**
 * 私聊页面的 WebSocket 生命周期适配器。
 * HTTP 负责申请一次性 ticket，浏览器 WebSocket 只接收 CONNECTED、KICKED 和 MESSAGE；
 * 服务端 Ping 的 Pong 由浏览器协议栈自动回复，不能也不需要伪造应用层 HEARTBEAT 文本包。
 */
export class ChatWebSocketClient {
  private socket: WebSocket | null = null;
  private generation = 0;
  private intentionalClose = false;
  private connectedTimer: number | null = null;

  constructor(private readonly callbacks: WebSocketCallbacks) {}

  /** 每次连接重新申请 ticket，旧 Socket 的迟到事件通过 generation 忽略。 */
  async connect(): Promise<void> {
    this.disconnect();
    const generation = ++this.generation;
    this.intentionalClose = false;
    this.callbacks.onStatus("REQUESTING");
    const info = await api<ConnectionInfo>("/ws/connection-info", "POST", { clientType: "WEB" });
    if (generation !== this.generation) return;
    this.open(info, generation);
  }

  disconnect(): void {
    this.intentionalClose = true;
    this.generation += 1;
    this.clearConnectedTimer();
    const socket = this.socket;
    this.socket = null;
    if (socket && socket.readyState === WebSocket.OPEN) socket.close(1000, "CLIENT_DISCONNECT");
    else if (socket && socket.readyState === WebSocket.CONNECTING) socket.close();
    this.callbacks.onStatus("DISCONNECTED");
  }

  private open(info: ConnectionInfo, generation: number): void {
    const url = new URL(info.wsUrl);
    url.searchParams.set("ticket", info.ticket);
    const socket = new WebSocket(url);
    this.socket = socket;
    this.callbacks.onStatus("CONNECTING");
    this.connectedTimer = window.setTimeout(() => {
      if (generation === this.generation) {
        this.callbacks.onStatus("FAILED", "10 秒内未收到服务端 CONNECTED。");
        socket.close();
      }
    }, 10_000);

    socket.onmessage = (event) => {
      if (generation !== this.generation || typeof event.data !== "string") return;
      try {
        const frame = JSON.parse(event.data) as { type?: string; connectionId?: string; reason?: string; content?: InboxMessage };
        if (frame.type === "CONNECTED" && frame.connectionId) {
          this.clearConnectedTimer();
          this.callbacks.onConnectionId(frame.connectionId);
          this.callbacks.onStatus("CONNECTED");
        } else if (frame.type === "MESSAGE" && frame.content) {
          this.callbacks.onMessage(frame.content);
        } else if (frame.type === "KICKED" && frame.reason === "REPLACED") {
          this.clearConnectedTimer();
          this.callbacks.onStatus("REPLACED", "当前 Web 连接已被新连接替换。");
        }
      } catch {
        this.callbacks.onStatus("FAILED", "收到无法解析的 WebSocket 文本帧。");
      }
    };
    socket.onerror = () => {
      if (generation === this.generation) this.callbacks.onStatus("FAILED", "WebSocket 连接异常，请重新连接。");
    };
    socket.onclose = (event) => {
      if (generation !== this.generation || this.intentionalClose) return;
      this.clearConnectedTimer();
      if (event.code === 4001 || event.reason === "REPLACED") this.callbacks.onStatus("REPLACED", "当前 Web 连接已被新连接替换。");
      else this.callbacks.onStatus("FAILED", `连接已关闭（${event.code}${event.reason ? ` / ${event.reason}` : ""}）。`);
    };
  }

  private clearConnectedTimer(): void {
    if (this.connectedTimer !== null) window.clearTimeout(this.connectedTimer);
    this.connectedTimer = null;
  }
}
