import type { FileMessageContent, InboxMessage, SystemMessageContent, TextMessageContent, VideoMessageContent } from "../types";
import { formatBytes, formatTime } from "../utils";
import { Avatar, IconFile } from "./icons";

interface MessageBubbleProps {
  message: InboxMessage;
  /** 头像展示名称与 ID：我的消息用当前用户，对方消息用会话好友。 */
  avatarName: string;
  avatarId?: number;
  avatarSrc?: string;
}

/** 聊天消息气泡：左侧头像 + 右侧内容；我的消息整体右对齐。系统消息渲染为居中灰色提示。 */
export default function MessageBubble({ message, avatarName, avatarId, avatarSrc }: MessageBubbleProps) {
  if (message.type === "SYSTEM") {
    const content = message.content as SystemMessageContent;
    return (
      <div className="msg system">
        <p className="msg-system">{message.mine ? content.ownText : content.text}</p>
      </div>
    );
  }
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
        <span className="msg-time">{formatTime(message.createTime)}</span>
      </div>
    </div>
  );
}
