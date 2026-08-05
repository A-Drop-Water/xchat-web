import type { FileMessageContent, InboxMessage, SystemMessageContent, TextMessageContent, VideoMessageContent } from "../types";
import { formatBytes, formatTime } from "../utils";
import { Avatar, IconFile } from "./icons";

interface MessageBubbleProps {
  message: InboxMessage;
  /** 头像展示名称与 ID：我的消息用当前用户，对方消息用会话好友。 */
  avatarName: string;
  avatarId?: number;
  avatarSrc?: string;
  /** 提供后，本人发送且未撤回的消息在 2 分钟内显示“撤回”入口。 */
  onRecall?: (message: InboxMessage) => void;
}

/** 撤回入口仅对发送后 2 分钟内的本人消息展示；服务端为最终裁决。 */
const RECALL_WINDOW_MS = 2 * 60 * 1000;

/** 聊天消息气泡：左侧头像 + 右侧内容；我的消息整体右对齐。系统消息渲染为居中灰色提示。 */
export default function MessageBubble({ message, avatarName, avatarId, avatarSrc, onRecall }: MessageBubbleProps) {
  // 撤回事件只承担投递信号，正常已被上层过滤；兜底不渲染成气泡。
  if (message.type === "RECALL") return null;
  // 已撤回消息不渲染原文内容，按视角输出居中灰色墓碑。
  if (message.recalled) {
    return (
      <div className="msg system">
        <p className="msg-system">{message.mine ? "你撤回了一条消息" : "对方撤回了一条消息"}</p>
      </div>
    );
  }
  if (message.type === "SYSTEM") {
    const content = message.content as SystemMessageContent;
    return (
      <div className="msg system">
        <p className="msg-system">{message.mine ? content.ownText : content.text}</p>
      </div>
    );
  }
  const canRecall = Boolean(onRecall && message.mine && Date.now() - new Date(message.createTime).getTime() <= RECALL_WINDOW_MS);
  const body = (() => {
    if (message.type === "TEXT") return <p className="msg-text">{(message.content as TextMessageContent).text}</p>;
    const content = message.content as FileMessageContent;
    if (message.type === "IMAGE") {
      return <a href={content.url} target="_blank" rel="noreferrer"><img className="msg-image" src={content.url} alt={content.originalFileName} /></a>;
    }
    if (message.type === "VIDEO") {
      return <video className="msg-video" src={(content as VideoMessageContent).url} controls preload="metadata" />;
    }
    return (
      <a className="file-card" href={content.url} target="_blank" rel="noreferrer">
        <span className="file-card-icon"><IconFile /></span>
        <span className="file-card-meta">
          <strong>{content.originalFileName}</strong>
          <span>{formatBytes(content.fileSize)}</span>
        </span>
      </a>
    );
  })();

  return (
    <div className={message.mine ? "msg mine" : "msg"}>
      <Avatar name={avatarName} id={avatarId} size={36} src={avatarSrc} />
      <div className="msg-main">
        <div className="bubble">{body}</div>
        <div className="msg-meta">
          <span className="msg-time">{formatTime(message.createTime)}</span>
          {canRecall && (
            <button type="button" className="recall-btn" title="发送后 2 分钟内可撤回" onClick={() => onRecall!(message)}>
              撤回
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
