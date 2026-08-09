import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuthStore } from "../store";
import type { Conversation, ConversationLastMessage, Friend, InboxMessage, MessageHistoryResult, Page, RecallMessageContent, RecentMessageResult } from "../types";
import { ChatWebSocketClient, type WebSocketStatus } from "../websocket-client";
import ChatPanel from "./ChatPanel";
import { Avatar, IconChat, IconContacts, IconLogout } from "../components/icons";
import { compareMessageId, formatListTime } from "../utils";

type Tab = "messages" | "contacts";

/** 主界面：左侧导航栏 + 会话/联系人列表 + 聊天窗口；重连后按 messageId 恢复近期消息与会话快照。 */
export default function MainPage() {
  const { user, signOut } = useAuthStore();
  const navigate = useNavigate();
  const loginId = useAuthStore((state) => state.login?.loginId || "anonymous");
  const [tab, setTab] = useState<Tab>("messages");
  const [friends, setFriends] = useState<Friend[]>([]);
  const [selected, setSelected] = useState<Friend | null>(null);
  const selectedRef = useRef<Friend | null>(null);
  const [inbox, setInbox] = useState<InboxMessage[]>([]);
  const inboxRef = useRef<InboxMessage[]>([]);
  const latestMessageId = useRef("0");
  const client = useRef<ChatWebSocketClient | null>(null);
  const [wsStatus, setWsStatus] = useState<WebSocketStatus>("DISCONNECTED");
  const [wsDetail, setWsDetail] = useState("");
  const [connectionId, setConnectionId] = useState("");
  const [roomIdByUser, setRoomIdByUser] = useState<Record<number, string>>({});
  // 长生命周期回调（WebSocket 连接回调只创建一次）需要读取最新状态，用 ref 镜像。
  const conversationsRef = useRef<Conversation[]>([]);
  const roomIdByUserRef = useRef<Record<number, string>>({});
  const [historyCursorByUser, setHistoryCursorByUser] = useState<Record<number, string | null>>({});
  const [hasOlderByUser, setHasOlderByUser] = useState<Record<number, boolean>>({});
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [deletedRoomIds, setDeletedRoomIds] = useState<Set<string>>(new Set());
  const storageKey = `xchat.inbox.v3.${loginId}`;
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

  useEffect(() => { conversationsRef.current = conversations; }, [conversations]);
  useEffect(() => { roomIdByUserRef.current = roomIdByUser; }, [roomIdByUser]);
  useEffect(() => { inboxRef.current = inbox; }, [inbox]);

  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  const notify = (message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  };
  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); }, []);

  /** 收件箱本地持久化，只保留最近 200 条，并保存最大服务端 messageId 作为重连游标。 */
  const persist = (next: InboxMessage[]) => {
    localStorage.setItem(storageKey, JSON.stringify({ messages: next.slice(-200), latestMessageId: latestMessageId.current }));
  };

  /** 服务端消息按 messageId 合并去重；同时推导好友 roomId，并更新本地最大恢复游标。 */
  const append = (message: InboxMessage) => {
    if (BigInt(message.messageId) > BigInt(latestMessageId.current)) latestMessageId.current = message.messageId;
    if (message.type === "RECALL") {
      // 撤回事件是投递信号：按 targetMessageId 把本地缓存的原消息翻转为墓碑，事件行本身不进时间线；
      // 原文尚未到达（异步投影滞后）时翻转落空，后续原文到达会以 recalled=true 渲染墓碑。
      const target = (message.content as RecallMessageContent).targetMessageId;
      setInbox((current) => {
        const next = target ? current.map((item) =>
          item.messageId === target ? { ...item, recalled: true, content: {} } : item
        ) : current;
        persist(next);
        return next;
      });
      // 会话列表预览以服务端快照为准（撤回不置顶、不动未读数，仅最后消息预览变为墓碑文案）。
      void fetchConversations();
      return;
    }
    setInbox((current) => {
      const next = [...current.filter((item) => item.messageId !== message.messageId), message]
        .sort((a, b) => compareMessageId(a.messageId, b.messageId))
        .slice(-200);
      persist(next);
      return next;
    });
    const friendId = message.mine ? selectedRef.current?.user.id : message.senderUserId;
    if (friendId) {
      setRoomIdByUser((prev) => (prev[friendId] ? prev : { ...prev, [friendId]: message.roomId }));
    }
    patchConversationList(message);
  };

  /** 历史消息按 messageId 合并；若包含更新消息，也同步推进本地最大服务端 messageId。 */
  const mergeHistory = (records: InboxMessage[]) => {
    for (const record of records) {
      if (BigInt(record.messageId) > BigInt(latestMessageId.current)) latestMessageId.current = record.messageId;
    }
    setInbox((current) => {
      const merged = new Map([...current, ...records].map((item) => [item.messageId, item]));
      const next = [...merged.values()].sort((a, b) => compareMessageId(a.messageId, b.messageId)).slice(-400);
      persist(next);
      return next;
    });
  };

  /** 重连恢复：按本地最大服务端 messageId 连续拉取，不能从 WebSocket 跳号推断缺失。 */
  const fetchRecentMessages = async () => {
    try {
      let hasMore = true;
      while (hasMore) {
        const page = await api<RecentMessageResult>(`/messages/recent?afterMessageId=${encodeURIComponent(latestMessageId.current)}&limit=100`);
        page.records.forEach(append);
        if (BigInt(page.nextMessageId) > BigInt(latestMessageId.current)) latestMessageId.current = page.nextMessageId;
        hasMore = page.hasMore;
      }
    } catch (error) {
      notify(`近期消息恢复失败：${(error as Error).message}`);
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

  /** 上报已读：服务端清零未读数并推进已读位置；失败静默，下次重连快照自愈。 */
  const reportRead = (roomId: string) => {
    void api(`/conversations/${roomId}/read`, "POST").catch(() => {});
  };

  /** 进入会话：本地乐观清零 + 服务端上报；幂等，重复调用无副作用。 */
  const markConversationRead = (roomId: string) => {
    setConversations((prev) => prev.map((item) => (item.roomId === roomId ? { ...item, unreadCount: 0 } : item)));
    reportRead(roomId);
  };

  /** 撤回本人 2 分钟内发送的消息：成功响应即撤回视图，本地翻转墓碑并刷新会话预览；重复撤回服务端静默成功。 */
  const recallMessage = async (message: InboxMessage) => {
    try {
      const recalled = await api<InboxMessage>("/messages/private/recall", "POST", { messageId: message.messageId });
      setInbox((current) => current.map((item) =>
        item.messageId === recalled.messageId ? { ...item, recalled: true, content: {} } : item
      ));
      void fetchConversations();
    } catch (error) {
      notify(`撤回失败：${(error as Error).message}`);
    }
  };

  /**
   * 在线实时补丁：新消息到达时同步会话列表的预览、未读与排序。
   *
   * <p>快照外的房间（如在线加好友的欢迎消息）与 SYSTEM 消息（推送不含 ownPreview）
   * 一律补拉全量快照，避免本地拼出残缺数据。正在查看的会话收到消息不加未读，
   * 并再次上报已读，抵消发送事务对服务端未读的 +1。</p>
   */
  const patchConversationList = (message: InboxMessage) => {
    const selectedFriend = selectedRef.current;
    const openRoomId = selectedFriend ? roomIdByUserRef.current[selectedFriend.user.id] : undefined;
    const inOpenRoom = openRoomId === message.roomId;
    if (inOpenRoom && !message.mine) reportRead(message.roomId);
    if (message.type === "SYSTEM" || !conversationsRef.current.some((item) => item.roomId === message.roomId)) {
      void fetchConversations();
      return;
    }
    const last: ConversationLastMessage = {
      messageId: message.messageId,
      type: message.type,
      preview: message.preview,
      ownPreview: null,
      recalled: false,
      mine: message.mine,
      senderNickname: null,
      createTime: message.createTime,
    };
    setConversations((prev) => {
      const next = prev.map((item) =>
        item.roomId === message.roomId
          ? { ...item, lastMessage: last, unreadCount: message.mine || inOpenRoom ? item.unreadCount : item.unreadCount + 1 }
          : item
      );
      const moved = next.find((item) => item.roomId === message.roomId);
      if (!moved) return prev;
      // 排序近似快照语义（置顶优先、最后活跃时间倒序）：更新项移到所属分组顶部。
      const others = next.filter((item) => item.roomId !== message.roomId);
      const sameGroup = others.filter((item) => item.pinned === moved.pinned);
      const otherGroup = others.filter((item) => item.pinned !== moved.pinned);
      return [...sameGroup, moved, ...otherGroup];
    });
  };

  useEffect(() => {
    void api<Page<Friend>>("/friends?current=1&pageSize=25")
      .then((page) => setFriends(page.records))
      .catch((error: Error) => notify(error.message));
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null") as { messages?: InboxMessage[]; latestMessageId?: string } | null;
      if (saved?.messages) {
        setInbox(saved.messages);
        inboxRef.current = saved.messages;
        latestMessageId.current = saved.latestMessageId || saved.messages.reduce(
          (max, item) => BigInt(item.messageId) > BigInt(max) ? item.messageId : max,
          "0"
        );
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
          // 恢复顺序固定：先补当前用户的近期消息，再用服务端全量会话快照判断各会话是否仍落后。
          void fetchRecentMessages().then(() => fetchConversations());
        }
      },
      onConnectionId: setConnectionId,
      onMessage: append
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
      if (page.records[0]) {
        setRoomIdByUser((prev) => ({ ...prev, [friend.user.id]: page.records[0].roomId }));
        // 首次加载即"进入会话"：上报已读；加载更早历史不重复上报。
        if (!older) markConversationRead(page.records[0].roomId);
      }
    } catch (error) {
      notify(`历史消息加载失败：${(error as Error).message}`);
    }
  };

  /** 当前会话本地已有的最大服务端消息 ID；本地发送气泡没有 messageId，不参与这个判断。 */
  const latestRoomMessageId = (roomId: string): string | null => {
    let latest: string | null = null;
    for (const message of inboxRef.current) {
      if (message.roomId === roomId && (!latest || BigInt(message.messageId) > BigInt(latest))) {
        latest = message.messageId;
      }
    }
    return latest;
  };

  /** 只有点进会话且本地消息落后于会话快照时，才请求该会话最新历史。 */
  const loadHistoryWhenBehind = (friend: Friend, conversation?: Conversation) => {
    if (!conversation?.lastMessage) return;
    const localLatest = latestRoomMessageId(conversation.roomId);
    if (!localLatest || BigInt(localLatest) < BigInt(conversation.lastMessage.messageId)) {
      void loadHistoryFor(friend);
    }
  };

  const selectFriend = (friend: Friend) => {
    setSelected(friend);
    setTab("messages");
    const conversation = conversationsRef.current.find((item) => item.peer?.id === friend.user.id);
    if (conversation) {
      setRoomIdByUser((prev) => (prev[friend.user.id] ? prev : { ...prev, [friend.user.id]: conversation.roomId }));
      markConversationRead(conversation.roomId);
    }
    loadHistoryWhenBehind(friend, conversation);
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

  /** 会话预览：已撤回消息用服务端按 mine 计算的墓碑文案；系统消息按本人视角；群聊非本人消息加“昵称：”前缀；私聊不展示名字。 */
  const previewText = (last: ConversationLastMessage | null | undefined): string => {
    if (!last) return "暂无消息，打个招呼吧";
    if (last.recalled) return last.preview || "[撤回的消息]";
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
    // 立即乐观清零并上报；只有本地消息落后于会话快照时才补最新历史。
    markConversationRead(conversation.roomId);
    loadHistoryWhenBehind(friend, conversation);
  };

  const visibleMessages = useMemo(() => {
    if (!selected) return [];
    const roomId = roomIdByUser[selected.user.id];
    // 撤回事件只承担投递信号，不渲染成气泡；正常已被 append 过滤，此处兜底历史缓存中的残留。
    const roomMessages = roomId
      ? inbox.filter((message) => message.roomId === roomId)
      : inbox.filter((message) => !message.mine && message.senderUserId === selected.user.id);
    return roomMessages.filter((message) => message.type !== "RECALL");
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
          friend={selected}
          messages={visibleMessages}
          hasOlder={hasOlderByUser[selected.user.id] ?? false}
          onLoadOlder={() => void loadHistoryFor(selected, true)}
          onRecall={recallMessage}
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
