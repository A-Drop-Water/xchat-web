import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuthStore } from "../store";
import type { Conversation, ConversationLastMessage, Friend, InboxMessage, MessageHistoryResult, MessageSyncResult, Page } from "../types";
import { ChatWebSocketClient, type WebSocketStatus } from "../websocket-client";
import ChatPanel from "./ChatPanel";
import { Avatar, IconChat, IconContacts, IconLogout } from "../components/icons";
import { formatListTime, seqNum } from "../utils";

type Tab = "messages" | "contacts";

/** 主界面：左侧导航栏 + 会话/联系人列表 + 聊天窗口；进入即建立 WebSocket 连接并同步消息。 */
export default function MainPage() {
  const { user, signOut } = useAuthStore();
  const navigate = useNavigate();
  const loginId = useAuthStore((state) => state.login?.loginId || "anonymous");
  const [tab, setTab] = useState<Tab>("messages");
  const [friends, setFriends] = useState<Friend[]>([]);
  const [selected, setSelected] = useState<Friend | null>(null);
  const selectedRef = useRef<Friend | null>(null);
  const [inbox, setInbox] = useState<InboxMessage[]>([]);
  const cursor = useRef("0");
  const client = useRef<ChatWebSocketClient | null>(null);
  const [wsStatus, setWsStatus] = useState<WebSocketStatus>("DISCONNECTED");
  const [wsDetail, setWsDetail] = useState("");
  const [connectionId, setConnectionId] = useState("");
  const [roomIdByUser, setRoomIdByUser] = useState<Record<number, string>>({});
  const [historyCursorByUser, setHistoryCursorByUser] = useState<Record<number, string | null>>({});
  const [hasOlderByUser, setHasOlderByUser] = useState<Record<number, boolean>>({});
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [deletedRoomIds, setDeletedRoomIds] = useState<Set<string>>(new Set());
  const storageKey = `xchat.inbox.v2.${loginId}`;
  const deletedKey = `xchat.deleted-rooms.${loginId}`;

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(deletedKey) || "null") as string[] | null;
      if (Array.isArray(saved)) setDeletedRoomIds(new Set(saved));
    } catch {
      localStorage.removeItem(deletedKey);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loginId]);

  /** 本地删除集合持久化：删除会话不跨端同步，点进会话即恢复（QQ 行为）。 */
  const persistDeleted = (next: Set<string>) => {
    localStorage.setItem(deletedKey, JSON.stringify([...next]));
  };

  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  const notify = (message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  };
  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); }, []);

  /** 收件箱本地持久化，只保留最近 200 条，便于刷新后恢复游标。 */
  const persist = (next: InboxMessage[]) => {
    localStorage.setItem(storageKey, JSON.stringify({ messages: next.slice(-200), sequence: cursor.current }));
  };

  /** 新消息按 sequence 顺序追加并去重；同时推导该好友的 roomId，用于会话列表预览。 */
  const append = (message: InboxMessage) => {
    if (BigInt(message.sequence) <= BigInt(cursor.current)) return;
    cursor.current = message.sequence;
    setInbox((current) => {
      const next = [...current.filter((item) => item.messageId !== message.messageId), message]
        .sort((a, b) => seqNum(a.sequence) - seqNum(b.sequence))
        .slice(-200);
      persist(next);
      return next;
    });
    const friendId = message.mine ? selectedRef.current?.user.id : message.senderUserId;
    if (friendId) {
      setRoomIdByUser((prev) => (prev[friendId] ? prev : { ...prev, [friendId]: message.roomId }));
    }
  };

  /** 历史消息（可能早于当前游标）按 messageId 合并，不推进游标。 */
  const mergeHistory = (records: InboxMessage[]) => {
    setInbox((current) => {
      const merged = new Map([...current, ...records].map((item) => [item.messageId, item]));
      const next = [...merged.values()].sort((a, b) => seqNum(a.sequence) - seqNum(b.sequence)).slice(-400);
      persist(next);
      return next;
    });
  };

  const sync = async () => {
    try {
      let hasMore = true;
      while (hasMore) {
        const page = await api<MessageSyncResult>(`/messages/sync?afterSequence=${encodeURIComponent(cursor.current)}&limit=100`);
        page.records.forEach(append);
        hasMore = page.hasMore;
      }
    } catch (error) {
      notify(`消息同步失败：${(error as Error).message}`);
    }
  };

  /** 每次连接建立后全量拉取会话列表快照；连接断开期间产生的消息由服务端合并维护。 */
  const fetchConversations = async () => {
    try {
      setConversations(await api<Conversation[]>("/conversations"));
    } catch (error) {
      notify(`会话列表加载失败：${(error as Error).message}`);
    }
  };

  useEffect(() => {
    void api<Page<Friend>>("/friends?current=1&pageSize=25")
      .then((page) => setFriends(page.records))
      .catch((error: Error) => notify(error.message));
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null") as { messages?: InboxMessage[]; sequence?: string } | null;
      if (saved?.messages && saved.sequence) {
        setInbox(saved.messages);
        cursor.current = saved.sequence;
      }
    } catch {
      localStorage.removeItem(storageKey);
    }
    // 进入主界面即建立 WEB 连接；登录用户切换时重建本地游标与连接。
    const websocket = new ChatWebSocketClient({
      onStatus: (next, message) => {
        setWsStatus(next);
        setWsDetail(message || "");
        if (next === "CONNECTED") {
          void sync();
          void fetchConversations();
        }
      },
      onConnectionId: setConnectionId,
      onMessage: (message) => {
        // 出现序号空洞说明中间消息缺失，直接按游标补拉。
        if (BigInt(message.sequence) > BigInt(cursor.current) + 1n) void sync();
        else append(message);
      }
    });
    client.current = websocket;
    void websocket.connect().catch((error: Error) => {
      setWsStatus("FAILED");
      setWsDetail(error.message);
    });
    return () => websocket.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loginId]);

  const reconnect = async () => {
    try {
      await client.current?.connect();
    } catch (error) {
      setWsStatus("FAILED");
      setWsDetail((error as Error).message);
    }
  };

  const loadHistoryFor = async (friend: Friend, older = false) => {
    try {
      const cursorQuery = older && historyCursorByUser[friend.user.id]
        ? `&cursor=${encodeURIComponent(historyCursorByUser[friend.user.id]!)}`
        : "";
      const page = await api<MessageHistoryResult>(`/messages/private/history?targetUserId=${friend.user.id}&pageSize=30${cursorQuery}`);
      mergeHistory(page.records);
      setHistoryCursorByUser((prev) => ({ ...prev, [friend.user.id]: page.nextCursor }));
      setHasOlderByUser((prev) => ({ ...prev, [friend.user.id]: page.hasMore }));
      if (page.records[0]) setRoomIdByUser((prev) => ({ ...prev, [friend.user.id]: page.records[0].roomId }));
    } catch (error) {
      notify(`历史消息加载失败：${(error as Error).message}`);
    }
  };

  const selectFriend = (friend: Friend) => {
    setSelected(friend);
    setTab("messages");
    void loadHistoryFor(friend);
  };

  const logout = () => {
    if (window.confirm("确定要退出登录吗？")) {
      signOut();
      navigate("/login");
    }
  };

  /** 会话列表 = 服务端快照 - 本地删除集合；删除后点进会话即恢复展示。 */
  const visibleConversations = useMemo(
    () => conversations.filter((item) => !deletedRoomIds.has(item.roomId)),
    [conversations, deletedRoomIds]
  );

  /** 会话预览：撤回优先；系统消息按本人视角；群聊非本人消息加“昵称：”前缀；私聊不展示名字。 */
  const previewText = (last: ConversationLastMessage | null | undefined): string => {
    if (!last) return "暂无消息，打个招呼吧";
    if (last.recalled) return "[撤回的消息]";
    if (last.type === "SYSTEM") return last.mine ? last.ownPreview || last.preview : last.preview;
    if (last.senderNickname && !last.mine) return `${last.senderNickname}：${last.preview}`;
    return last.preview;
  };

  const openConversation = (conversation: Conversation) => {
    // 点进会话即从本地删除集合恢复（QQ 行为），不跨端同步。
    if (deletedRoomIds.has(conversation.roomId)) {
      setDeletedRoomIds((prev) => {
        const next = new Set(prev);
        next.delete(conversation.roomId);
        persistDeleted(next);
        return next;
      });
    }
    const peer = conversation.peer;
    if (!peer) {
      notify("群聊功能后续版本提供");
      return;
    }
    const friend: Friend = { user: peer, blockedByMe: false };
    setSelected(friend);
    setTab("messages");
    setRoomIdByUser((prev) => (prev[peer.id] ? prev : { ...prev, [peer.id]: conversation.roomId }));
    void loadHistoryFor(friend);
  };

  const visibleMessages = useMemo(() => {
    if (!selected) return [];
    const roomId = roomIdByUser[selected.user.id];
    return roomId
      ? inbox.filter((message) => message.roomId === roomId)
      : inbox.filter((message) => !message.mine && message.senderUserId === selected.user.id);
  }, [inbox, selected, roomIdByUser]);

  const myName = user?.userName || user?.userAccount || "我";

  return (
    <div className="main">
      <aside className="rail">
        <div className="rail-group">
          <button type="button" className={tab === "messages" ? "rail-btn active" : "rail-btn"} title="消息" onClick={() => setTab("messages")}>
            <IconChat />
          </button>
          <button type="button" className={tab === "contacts" ? "rail-btn active" : "rail-btn"} title="联系人" onClick={() => setTab("contacts")}>
            <IconContacts />
          </button>
        </div>
        <div className="rail-group">
          <button type="button" className="rail-avatar" title="个人资料" onClick={() => navigate("/profile")}>
            <Avatar name={myName} id={user?.id} size={38} src={user?.userAvatar || undefined} />
            <span className={wsStatus === "CONNECTED" ? "status-dot ok" : "status-dot bad"} />
          </button>
          <button type="button" className="rail-btn" title="退出登录" onClick={logout}>
            <IconLogout />
          </button>
        </div>
      </aside>

      <aside className="list-panel">
        <header className="list-header">
          <h2>{tab === "messages" ? "消息" : "联系人"}</h2>
          <span className="list-count">{tab === "messages" ? `${visibleConversations.length} 个会话` : `${friends.length} 位好友`}</span>
        </header>
        <div className="list-body">
          {tab === "messages" ? (
            visibleConversations.length ? visibleConversations.map((conversation) => (
              <button type="button" key={conversation.roomId} className={conversation.peer?.id === selected?.user.id ? "conv-item active" : "conv-item"} onClick={() => openConversation(conversation)}>
                <Avatar name={conversation.title} id={conversation.peer?.id} size={40} src={conversation.avatar || undefined} />
                <div className="conv-main">
                  <div className="conv-top">
                    <span className="conv-name">{conversation.title}</span>
                    {conversation.lastMessage && <span className="conv-time">{formatListTime(conversation.lastMessage.createTime)}</span>}
                  </div>
                  <p className="conv-preview">{previewText(conversation.lastMessage)}</p>
                </div>
                {conversation.unreadCount > 0 && <span className="conv-unread">{conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}</span>}
              </button>
            )) : (
              <div className="empty-state">
                <strong>还没有会话</strong>
                <p>先到“联系人”页找一位好友聊起来吧</p>
              </div>
            )
          ) : friends.length ? friends.map((friend) => (
            <button type="button" key={friend.user.id} className="contact-item" onClick={() => selectFriend(friend)}>
              <Avatar name={friend.user.userName || friend.user.userAccount || `用户 ${friend.user.id}`} id={friend.user.id} size={40} />
              <div className="contact-main">
                <span className="contact-name">{friend.user.userName || friend.user.userAccount || `用户 ${friend.user.id}`}</span>
                <span className="contact-sub">ID {friend.user.id}</span>
              </div>
              <span className="contact-chat">发消息</span>
            </button>
          )) : (
            <div className="empty-state">
              <strong>还没有联系人</strong>
              <p>好友管理能力后续版本提供</p>
            </div>
          )}
        </div>
      </aside>

      {selected ? (
        <ChatPanel
          key={selected.user.id}
          friend={selected}
          messages={visibleMessages}
          hasOlder={hasOlderByUser[selected.user.id] ?? false}
          onLoadOlder={() => void loadHistoryFor(selected, true)}
          onAppend={append}
          onError={notify}
          wsStatus={wsStatus}
          wsDetail={wsDetail}
          connectionId={connectionId}
          onReconnect={() => void reconnect()}
        />
      ) : (
        <section className="chat-panel chat-placeholder">
          <div className="placeholder-box">
            <span className="placeholder-logo">X</span>
            <strong>{tab === "messages" ? "选择一个会话开始聊天" : "从联系人中选择一位开始聊天"}</strong>
            <p>会话列表来自服务端快照，连接建立后自动拉取</p>
          </div>
        </section>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
