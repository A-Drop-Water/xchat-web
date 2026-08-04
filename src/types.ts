export interface LoginInfo { tokenName: string; tokenValue: string; loginId: string }
export interface User { id?: number; userAccount?: string; userName?: string; userAvatar?: string; phone?: string; userProfile?: string; userStatus?: number; vipLevel?: number }
export interface PublicUser { id: number; userAccount?: string; userName?: string; userProfile?: string }
export interface Page<T> { records: T[]; total: number; current: number; pageSize: number }
export interface Friend { user: PublicUser; blockedByMe: boolean }
export interface FriendRequest { user: PublicUser; status: string; requestMessage?: string; requestTime: string }
export interface Group { roomId: string; ownerUserId: number; groupName: string; memberLimit: number; myRole: string }
export interface GroupDetail extends Group { activeMemberCount: number }
export interface GroupMember { user: PublicUser; role: string; status: string; joinTime: string }

export type MessageType = "TEXT" | "IMAGE" | "VIDEO" | "FILE";
export interface TextMessageContent { text: string }
export interface FileMessageContent {
  fileId: string;
  url: string;
  originalFileName: string;
  contentType: string;
  fileSize: number;
}
export interface ImageMessageContent extends FileMessageContent { width: number; height: number }
export interface VideoMessageContent extends FileMessageContent { width: number; height: number; durationSeconds: number }
export type MessageContent = TextMessageContent | ImageMessageContent | VideoMessageContent | FileMessageContent;

/** 当前用户 Inbox 视角下的消息；所有 bigint 字段均由后端以字符串返回。 */
export interface InboxMessage {
  sequence: string;
  messageId: string;
  roomId: string;
  senderUserId: number;
  clientMessageId: string;
  type: MessageType;
  content: MessageContent;
  preview: string;
  createTime: string;
  mine: boolean;
}

export interface MessageSyncResult { records: InboxMessage[]; nextSequence: string; hasMore: boolean }
export interface MessageHistoryResult { records: InboxMessage[]; nextCursor: string | null; hasMore: boolean }
export interface FileUploadUrl {
  uploadUrl: string;
  method: "PUT";
  headers: Record<string, string>;
  uploadToken: string;
  expiresAt: string;
}
export interface ConnectionInfo { wsUrl: string; ticket: string; expiresAt: number }
export interface WebSocketMessageFrame { type: "MESSAGE"; content: InboxMessage }
