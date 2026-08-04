import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { api, uploadObject } from "../api";
import { useAuthStore } from "../store";
import type { FileUploadUrl, Friend, ImageMessageContent, InboxMessage, MessageType, VideoMessageContent } from "../types";
import type { WebSocketStatus } from "../websocket-client";
import MessageBubble from "../components/MessageBubble";
import { Avatar, IconFile, IconImage, IconSend, IconVideo } from "../components/icons";
import { dayLabel, formatBytes } from "../utils";

interface ChatPanelProps {
  friend: Friend;
  messages: InboxMessage[];
  hasOlder: boolean;
  onLoadOlder: () => void;
  /** 新消息（发送成功回执或 WebSocket 推送）进入全局收件箱。 */
  onAppend: (message: InboxMessage) => void;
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

/** 私聊窗口：消息记录、加载更早、图片/视频/文件发送工具栏与输入框。 */
export default function ChatPanel({ friend, messages, hasOlder, onLoadOlder, onAppend, onError, wsStatus, wsDetail, connectionId, onReconnect }: ChatPanelProps) {
  const user = useAuthStore((state) => state.user);
  const [text, setText] = useState("");
  const [messageType, setMessageType] = useState<MessageType>("TEXT");
  const [file, setFile] = useState<File | null>(null);
  const [clientMessageId, setClientMessageId] = useState(() => crypto.randomUUID());
  const [preparedFile, setPreparedFile] = useState<{ identity: string; type: MessageType; content: Record<string, unknown> } | null>(null);
  const [sending, setSending] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lastIdRef = useRef<string | null>(null);

  const peerName = friend.user.userName || friend.user.userAccount || `用户 ${friend.user.id}`;
  const myName = user?.userName || user?.userAccount || "我";
  const imagePreviewUrl = useMemo(
    () => messageType === "IMAGE" && file ? URL.createObjectURL(file) : null,
    [file, messageType]
  );
  useEffect(() => () => { if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl); }, [imagePreviewUrl]);

  // 新消息到达（含首次进入会话）时滚动到底部；加载更早消息只会在头部插入，不会触发滚动。
  useEffect(() => {
    const last = messages[messages.length - 1];
    const isNew = !!last && last.messageId !== lastIdRef.current;
    lastIdRef.current = last?.messageId ?? null;
    if (isNew) listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages]);

  const selectFile = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.currentTarget.files?.item(0) ?? null;
    if (!selected) { setMessageType("TEXT"); return; }
    setFile(selected);
    setPreparedFile(null);
    setClientMessageId(crypto.randomUUID());
    setUploadProgress(0);
  };

  const clearFile = () => {
    if (fileInput.current) fileInput.current.value = "";
    setFile(null);
    setPreparedFile(null);
    setClientMessageId(crypto.randomUUID());
    setUploadProgress(0);
    setMessageType("TEXT");
  };

  /** 点击工具栏图标后直接弹出对应类型的文件选择框；取消选择则退回文本输入。 */
  const openPicker = (type: MessageType) => {
    if (sending) return;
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

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (messageType === "TEXT" ? !text.trim() : !file) return;
    setSending(true);
    setUploadProgress(0);
    try {
      let content: Record<string, unknown> = { text: text.trim() };
      if (messageType !== "TEXT" && file) {
        // 相同文件重发时复用已准备的直传结果，避免重复上传。
        const identity = `${file.name}:${file.size}:${file.lastModified}:${file.type}`;
        if (preparedFile?.identity === identity && preparedFile.type === messageType) {
          content = preparedFile.content;
        } else {
          const upload = await api<FileUploadUrl>("/files/upload-url", "POST", {
            resourceType: messageType,
            originalFileName: file.name,
            contentType: file.type || "application/octet-stream",
            fileSize: file.size
          });
          await uploadObject(upload.uploadUrl, upload.method, upload.headers, file, setUploadProgress);
          content = { uploadToken: upload.uploadToken };
          if (messageType === "IMAGE") Object.assign(content, await readImageMetadata(file));
          if (messageType === "VIDEO") Object.assign(content, await readVideoMetadata(file));
          setPreparedFile({ identity, type: messageType, content });
        }
      }
      const message = await api<InboxMessage>("/messages/private", "POST", {
        targetUserId: friend.user.id, clientMessageId, type: messageType, content
      });
      onAppend(message);
      setText("");
      setFile(null);
      setPreparedFile(null);
      setClientMessageId(crypto.randomUUID());
      setUploadProgress(0);
    } catch (error) {
      onError(`发送失败：${(error as Error).message}`);
    } finally {
      setSending(false);
    }
  };

  const items = useMemo(() => {
    const result: (InboxMessage | DayMarker)[] = [];
    let lastDay = "";
    for (const message of messages) {
      const label = dayLabel(message.createTime);
      if (label !== lastDay) {
        result.push({ day: label });
        lastDay = label;
      }
      result.push(message);
    }
    return result;
  }, [messages]);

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
            : <MessageBubble
                key={item.messageId}
                message={item}
                avatarName={item.mine ? myName : peerName}
                avatarId={item.mine ? user?.id : friend.user.id}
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
          {sending && messageType !== "TEXT" && <span className="upload-text">上传 {uploadProgress}%</span>}
          <button type="submit" className="send-btn" disabled={sending || (messageType === "TEXT" ? !text.trim() : !file)}>
            {sending ? "发送中…" : <><IconSend size={16} />发送</>}
          </button>
        </div>
        <div className="composer-row">
          {messageType === "TEXT" ? (
            <textarea
              value={text}
              onChange={(event) => { setText(event.target.value); setClientMessageId(crypto.randomUUID()); }}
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
        {sending && messageType !== "TEXT" && <div className="upload-progress"><i style={{ width: `${uploadProgress}%` }} /></div>}
      </form>
    </section>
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
