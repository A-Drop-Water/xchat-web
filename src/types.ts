export interface LoginInfo { tokenName: string; tokenValue: string; loginId: string }
export interface User { id?: number; userAccount?: string; userName?: string; userAvatar?: string; phone?: string; userProfile?: string; userStatus?: number; vipLevel?: number }
export interface PublicUser { id: number; userAccount?: string; userName?: string; userProfile?: string }
export interface Page<T> { records: T[]; total: number; current: number; pageSize: number }
export interface Friend { user: PublicUser; blockedByMe: boolean }
export interface FriendRequest { user: PublicUser; status: string; requestMessage?: string; requestTime: string }
export interface Group { roomId: string; ownerUserId: number; groupName: string; memberLimit: number; myRole: string }
export interface GroupDetail extends Group { activeMemberCount: number }
export interface GroupMember { user: PublicUser; role: string; status: string; joinTime: string }

export type MessageType = "TEXT" | "IMAGE" | "VIDEO" | "FILE" | "SYSTEM" | "RECALL";
export interface TextMessageContent { text: string }
/** 系统消息文案：text 为接收方视角，ownText 为发送方视角，展示时按 mine 切换。 */
export interface SystemMessageContent { text: string; ownText: string }
/** 撤回事件 content：仅含被撤回消息 ID，客户端收到后按它翻转本地缓存并跳过事件行本身。 */
export interface RecallMessageContent { targetMessageId: string }
export interface FileMessageContent {
  fileId: string;
  url: string;
  originalFileName: string;
  contentType: string;
  fileSize: number;
}
export interface ImageMessageContent extends FileMessageContent { width: number; height: number }
export interface VideoMessageContent extends FileMessageContent { width: number; height: number; durationSeconds: number }
export type MessageContent = TextMessageContent | ImageMessageContent | VideoMessageContent | FileMessageContent | SystemMessageContent | RecallMessageContent;

/** 当前用户 Inbox 视角下的消息；所有 bigint 字段均由后端以字符串返回。 */
export interface InboxMessage {
  messageId: string;
  roomId: string;
  senderUserId: number;
  clientMessageId: string;
  type: MessageType;
  /** recalled=true 时后端返回空对象，正常消息按具体类型解析。 */
  content: MessageContent | Record<string, never>;
  preview: string;
  createTime: string;
  mine: boolean;
  /** 消息已被发送者撤回：content 为空对象，展示按 mine 输出墓碑文案。 */
  recalled: boolean;
}

/** MQ Broker 已受理的发送结果；此时服务端 messageId 可能尚未生成。 */
export interface MessageSendResult { clientMessageId: string; targetUserId: number; type: MessageType; acceptedAt: string }
export interface RecentMessageResult { records: InboxMessage[]; nextMessageId: string; hasMore: boolean }
export interface MessageHistoryResult { records: InboxMessage[]; nextCursor: string | null; hasMore: boolean }

/** 会话列表最后一条可见消息的展示视图。 */
export interface ConversationLastMessage {
  messageId: string;
  type: MessageType;
  preview: string;
  /** 系统消息发送方视角文案；其他类型为 null。 */
  ownPreview?: string | null;
  recalled: boolean;
  mine: boolean;
  senderNickname?: string | null;
  createTime: string;
}

/** 后端会话列表快照；peer 仅在私聊会话存在。 */
export interface Conversation {
  roomId: string;
  roomType: number;
  title: string;
  avatar?: string | null;
  peer?: PublicUser | null;
  lastMessage?: ConversationLastMessage | null;
  unreadCount: number;
  pinned: boolean;
}
export interface FileUploadUrl {
  uploadUrl: string;
  method: "PUT";
  headers: Record<string, string>;
  uploadToken: string;
  expiresAt: string;
  objectKey: string;
}
export interface ConnectionInfo { wsUrl: string; ticket: string; expiresAt: number }
export interface WebSocketMessageFrame { type: "MESSAGE"; content: InboxMessage }
