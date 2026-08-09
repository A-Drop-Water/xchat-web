import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { api, uploadObject } from "../api";
import { useAuthStore } from "../store";
import type { FileUploadUrl, Friend, ImageMessageContent, InboxMessage, MessageSendResult, MessageType, VideoMessageContent } from "../types";
import type { WebSocketStatus } from "../websocket-client";
import MessageBubble from "../components/MessageBubble";
import { Avatar, IconFile, IconImage, IconSend, IconVideo } from "../components/icons";
import { dayLabel, formatBytes } from "../utils";

interface ChatPanelProps {
  friend: Friend;
  messages: InboxMessage[];
  hasOlder: boolean;
  onLoadOlder: () => void;
  /** 撤回本人 2 分钟内发送的消息。 */
  onRecall: (message: InboxMessage) => void;
  onError: (message: string) => void;
  wsStatus: WebSocketStatus;
  wsDetail: string;
  connectionId: string;
  onReconnect: () => void;
}

const CONN_TEXT: Record<WebSocketStatus, string> = {
  CONNECTED: "在线",
  REQUESTING: "连接中",
  CONNECTING: "连接中",
  REPLACED: "连接已被替换",
  FAILED: "离线，点击重连",
  DISCONNECTED: "离线，点击重连"
};

const ACCEPT_BY_TYPE: Partial<Record<MessageType, string>> = {
  IMAGE: "image/*",
  VIDEO: "video/*"
};

type DayMarker = { day: string };

/**
 * 尚未被后端确认的本地消息：点击发送后立即上屏，转圈等待上传与提交；
 * 失败后保留内容，可通过“重新发送”按钮使用同一个 clientMessageId 重试。
 */
interface PendingMessage {
  targetUserId: number;
  clientMessageId: string;
  type: MessageType;
  text?: string;
  file?: File;
  /** 本地预览地址（图片/视频），消息被确认或移除时释放。 */
  url?: string;
  progress: number;
  createdAt: number;
  status: "sending" | "sent" | "failed";
}

function createPending(targetUserId: number, type: MessageType, text: string | undefined, file: File | undefined): PendingMessage {
  return {
    targetUserId,
    clientMessageId: crypto.randomUUID(),
    type,
    text,
    file,
    url: file && (type === "IMAGE" || type === "VIDEO") ? URL.createObjectURL(file) : undefined,
    progress: 0,
    createdAt: Date.now(),
    status: "sending"
  };
}

/** 私聊窗口：消息记录、加载更早、图片/视频/文件发送工具栏与输入框。 */
export default function ChatPanel({ friend, messages, hasOlder, onLoadOlder, onRecall, onError, wsStatus, wsDetail, connectionId, onReconnect }: ChatPanelProps) {
  const user = useAuthStore((state) => state.user);
  const [text, setText] = useState("");
  const [messageType, setMessageType] = useState<MessageType>("TEXT");
  const [file, setFile] = useState<File | null>(null);
  const [preparedFile, setPreparedFile] = useState<{ identity: string; type: MessageType; content: Record<string, unknown> } | null>(null);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lastIdRef = useRef<string | null>(null);
  const pendingRef = useRef<PendingMessage[]>(pending);
  pendingRef.current = pending;

  const peerName = friend.user.userName || friend.user.userAccount || `用户 ${friend.user.id}`;
  const myName = user?.userName || user?.userAccount || "我";
  const imagePreviewUrl = useMemo(
    () => messageType === "IMAGE" && file ? URL.createObjectURL(file) : null,
    [file, messageType]
  );
  useEffect(() => () => { if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl); }, [imagePreviewUrl]);

  // 切换会话时清空编辑区，但 pending 按 targetUserId 保留，返回原会话仍能看到 sending/sent/failed 状态。
  useEffect(() => {
    setText("");
    setFile(null);
    setPreparedFile(null);
    setMessageType("TEXT");
    if (fileInput.current) fileInput.current.value = "";
  }, [friend.user.id]);

  // 新消息或待确认消息到达（含首次进入会话）时滚动到底部；加载更早消息只会在头部插入，不会触发滚动。
  useEffect(() => {
    const lastReal = messages[messages.length - 1];
    const roomPending = pending.filter((item) => item.targetUserId === friend.user.id);
    const lastPending = roomPending[roomPending.length - 1];
    const lastId = lastPending ? `pending:${lastPending.clientMessageId}` : lastReal?.messageId ?? null;
    const isNew = lastId !== null && lastId !== lastIdRef.current;
    lastIdRef.current = lastId;
    if (isNew) listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages, pending]);

  // 收件箱出现同一 clientMessageId 的正式消息（提交回执或 WebSocket 推送）时，移除对应的待确认气泡。
  useEffect(() => {
    if (!pending.length) return;
    const realIds = new Set(messages.map((message) => message.clientMessageId));
    setPending((list) => list.filter((item) => {
      if (realIds.has(item.clientMessageId)) {
        if (item.url) URL.revokeObjectURL(item.url);
        return false;
      }
      return true;
    }));
  }, [messages]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => {
    pendingRef.current.forEach((item) => { if (item.url) URL.revokeObjectURL(item.url); });
  }, []);

  const selectFile = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.currentTarget.files?.item(0) ?? null;
    if (!selected) { setMessageType("TEXT"); return; }
    setFile(selected);
    setPreparedFile(null);
  };

  const clearFile = () => {
    if (fileInput.current) fileInput.current.value = "";
    setFile(null);
    setPreparedFile(null);
    setMessageType("TEXT");
  };

  /** 点击工具栏图标后直接弹出对应类型的文件选择框；取消选择则退回文本输入。 */
  const openPicker = (type: MessageType) => {
    if (submitting) return;
    setMessageType(type);
    setFile(null);
    setPreparedFile(null);
    const input = fileInput.current;
    if (input) {
      input.accept = ACCEPT_BY_TYPE[type] ?? "";
      input.value = "";
      input.click();
    }
  };

  /** 上传并提交一条待确认消息；失败时标记为 failed，保留内容等待重发。 */
  const submitPending = async (item: PendingMessage) => {
    setPending((list) => list.map((p) => (p.clientMessageId === item.clientMessageId ? { ...p, status: "sending", progress: 0 } : p)));
    setSubmitting(true);
    try {
      let content: Record<string, unknown>;
      if (item.type === "TEXT") {
        content = { text: item.text };
      } else {
        if (!item.file) throw new Error("文件已失效，请重新选择。");
        // 相同文件重发时复用已准备的直传结果，避免重复上传。
        const identity = `${item.file.name}:${item.file.size}:${item.file.lastModified}:${item.file.type}`;
        if (preparedFile?.identity === identity && preparedFile.type === item.type) {
          content = preparedFile.content;
        } else {
          const upload = await api<FileUploadUrl>("/files/upload-url", "POST", {
            resourceType: item.type,
            originalFileName: item.file.name,
            contentType: item.file.type || "application/octet-stream",
            fileSize: item.file.size
          });
          await uploadObject(upload.uploadUrl, upload.method, upload.headers, item.file, (percent) => {
            setPending((list) => list.map((p) => (p.clientMessageId === item.clientMessageId ? { ...p, progress: percent } : p)));
          });
          content = { uploadToken: upload.uploadToken };
          if (item.type === "IMAGE") Object.assign(content, await readImageMetadata(item.file));
          if (item.type === "VIDEO") Object.assign(content, await readVideoMetadata(item.file));
          setPreparedFile({ identity, type: item.type, content });
        }
      }
      await api<MessageSendResult>("/messages/private", "POST", {
        targetUserId: item.targetUserId, clientMessageId: item.clientMessageId, type: item.type, content
      });
      // HTTP 200 表示 Broker 已受理。发送方保留本地气泡，不等待自己的 WebSocket 回声；
      // 后续近期消息或历史查询拿到同 clientMessageId 的正式消息时，上方 effect 再完成替换。
      setPending((list) => list.map((p) =>
        p.clientMessageId === item.clientMessageId ? { ...p, status: "sent", progress: 100 } : p
      ));
    } catch (error) {
      onError(`发送失败：${(error as Error).message}`);
      setPending((list) => list.map((p) => (p.clientMessageId === item.clientMessageId ? { ...p, status: "failed" } : p)));
    } finally {
      setSubmitting(false);
    }
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (messageType === "TEXT" ? !text.trim() : !file) return;
    // 先上屏待确认气泡，再异步上传与提交。
    const item = createPending(friend.user.id, messageType, messageType === "TEXT" ? text.trim() : undefined, messageType === "TEXT" ? undefined : file ?? undefined);
    setPending((list) => [...list, item]);
    setText("");
    setFile(null);
    setPreparedFile(null);
    void submitPending(item);
  };

  const items = useMemo(() => {
    const result: (InboxMessage | PendingMessage | DayMarker)[] = [];
    let lastDay = "";
    const pushDay = (iso: string) => {
      const label = dayLabel(iso);
      if (label !== lastDay) {
        result.push({ day: label });
        lastDay = label;
      }
    };
    for (const message of messages) {
      pushDay(message.createTime);
      result.push(message);
    }
    for (const item of pending.filter((item) => item.targetUserId === friend.user.id)) {
      pushDay(new Date(item.createdAt).toISOString());
      result.push(item);
    }
    return result;
  }, [messages, pending]);

  const connClass = wsStatus === "CONNECTED" ? "online" : wsStatus === "CONNECTING" || wsStatus === "REQUESTING" ? "busy" : "offline";

  return (
    <section className="chat-panel">
      <header className="chat-header">
        <div className="chat-title">
          <Avatar name={peerName} id={friend.user.id} size={36} />
          <div className="chat-title-main">
            <h2>{peerName}</h2>
            <p className="chat-sub">ID {friend.user.id}</p>
          </div>
        </div>
        <button
          type="button"
          className={`conn-pill ${connClass}`}
          title={wsStatus === "CONNECTED" ? `连接正常 · ID ${connectionId}` : wsDetail || "点击重新建立连接"}
          onClick={() => { if (wsStatus !== "CONNECTED") onReconnect(); }}
        >
          <span className="dot" />
          {CONN_TEXT[wsStatus]}
        </button>
      </header>

      <div className="chat-body" ref={listRef}>
        {hasOlder && <button type="button" className="load-older" onClick={onLoadOlder}>加载更早消息</button>}
        {items.length ? items.map((item) => (
          "day" in item
            ? <div className="day-divider" key={item.day}>{item.day}</div>
            : "status" in item
              ? <PendingBubble key={item.clientMessageId} item={item} avatarName={myName} avatarId={user?.id} avatarSrc={user?.userAvatar} onResend={() => void submitPending(item)} />
              : <MessageBubble
                key={item.messageId}
                message={item}
                avatarName={item.mine ? myName : peerName}
                avatarId={item.mine ? user?.id : friend.user.id}
                avatarSrc={item.mine ? user?.userAvatar : undefined}
                onRecall={onRecall}
              />
        )) : <p className="chat-empty">暂无消息，打个招呼吧</p>}
      </div>

      <form className="composer" onSubmit={send}>
        {messageType !== "TEXT" && file && (
          <div className="file-preview">
            {imagePreviewUrl
              ? <img className="preview-thumb" src={imagePreviewUrl} alt={file.name} />
              : <span className="preview-icon">{messageType === "VIDEO" ? <IconVideo size={24} /> : <IconFile size={24} />}</span>}
            <div className="file-meta">
              <strong>{file.name}</strong>
              <span>{formatBytes(file.size)} · {file.type || "未知类型"}</span>
            </div>
            <button type="button" className="clear-btn" title="移除已选文件" onClick={clearFile}>×</button>
          </div>
        )}
        <div className="toolbar">
          <button type="button" className="tool-btn" title="发送图片" onClick={() => openPicker("IMAGE")}><IconImage /></button>
          <button type="button" className="tool-btn" title="发送视频" onClick={() => openPicker("VIDEO")}><IconVideo /></button>
          <button type="button" className="tool-btn" title="发送文件" onClick={() => openPicker("FILE")}><IconFile /></button>
          <input ref={fileInput} type="file" style={{ display: "none" }} onChange={selectFile} />
          <span className="toolbar-spacer" />
          <button type="submit" className="send-btn" disabled={submitting || (messageType === "TEXT" ? !text.trim() : !file)}>
            {submitting ? "发送中…" : <><IconSend size={16} />发送</>}
          </button>
        </div>
        <div className="composer-row">
          {messageType === "TEXT" ? (
            <textarea
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              maxLength={2000}
              rows={1}
              placeholder="输入消息，Enter 发送，Shift+Enter 换行"
            />
          ) : (
            <p className="picker-hint">{file ? "已选择文件，点击“发送”即可" : "请选择要发送的图片、视频或文件"}</p>
          )}
        </div>
      </form>
    </section>
  );
}

/** 待确认消息气泡：转圈显示发送/上传进度，失败时提供重新发送按钮。 */
function PendingBubble({ item, avatarName, avatarId, avatarSrc, onResend }: { item: PendingMessage; avatarName: string; avatarId?: number; avatarSrc?: string; onResend: () => void }) {
  const body = (() => {
    if (item.type === "TEXT") return <p className="msg-text">{item.text}</p>;
    if (item.type === "IMAGE") return item.url ? <img className="msg-image" src={item.url} alt={item.file?.name || "图片"} /> : null;
    if (item.type === "VIDEO") return item.url ? <video className="msg-video" src={item.url} muted preload="metadata" /> : null;
    return (
      <span className="file-card">
        <span className="file-card-icon"><IconFile /></span>
        <span className="file-card-meta">
          <strong>{item.file?.name || "文件"}</strong>
          <span>{item.file ? formatBytes(item.file.size) : ""}</span>
        </span>
      </span>
    );
  })();
  return (
    <div className={item.status === "failed" ? "msg mine pending failed" : "msg mine pending"}>
      <Avatar name={avatarName} id={avatarId} size={36} src={avatarSrc} />
      <div className="msg-main">
        <div className="bubble">{body}</div>
        <div className="msg-status">
          {item.status === "sending" ? (
            <span className="pending-status">
              <span className="spinner" />
              {item.type === "TEXT" ? "发送中…" : `上传 ${item.progress}%`}
            </span>
          ) : item.status === "sent" ? (
            <span className="pending-status">已发送</span>
          ) : (
            <button type="button" className="resend-btn" onClick={onResend}>重新发送</button>
          )}
        </div>
      </div>
    </div>
  );
}

function readImageMetadata(file: File): Promise<Pick<ImageMessageContent, "width" | "height">> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve({ width: image.naturalWidth, height: image.naturalHeight }); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("无法读取图片尺寸。")); };
    image.src = url;
  });
}

function readVideoMetadata(file: File): Promise<Pick<VideoMessageContent, "width" | "height" | "durationSeconds">> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve({ width: video.videoWidth, height: video.videoHeight, durationSeconds: Math.max(1, Math.ceil(video.duration)) });
    };
    video.onerror = () => { URL.revokeObjectURL(url); reject(new Error("无法读取视频信息。")); };
    video.src = url;
  });
}
