import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { api, uploadObject } from "./api";
import { useAuthStore } from "./store";
import type { FileMessageContent, FileUploadUrl, Friend, FriendRequest, Group, GroupDetail, GroupMember, ImageMessageContent, InboxMessage, MessageHistoryResult, MessageSyncResult, MessageType, Page, PublicUser, TextMessageContent, VideoMessageContent } from "./types";
import { ChatWebSocketClient, type WebSocketStatus } from "./websocket-client";

const query = (path: string) => `${path}?current=1&pageSize=20`;
const label = (user?: PublicUser) => `${user?.userName || "未命名用户"} · ID ${user?.id ?? "-"}`;

function Notice({ text }: { text: string }) { return text ? <p className="notice">{text}</p> : null; }

function LoginPage() {
  const signIn = useAuthStore((state) => state.signIn);
  const [mode, setMode] = useState<"login" | "register">("login"); const [account, setAccount] = useState(""); const [password, setPassword] = useState(""); const [phone, setPhone] = useState(""); const [code, setCode] = useState(""); const [notice, setNotice] = useState("");
  const submit = async (event: FormEvent) => { event.preventDefault(); try { await signIn(account.trim(), password); } catch (error) { setNotice((error as Error).message); } };
  const getCode = async () => { try { const value = await api<string>(`/user/phone_code?phone=${encodeURIComponent(phone)}`, "POST", undefined, false); setCode(value); setNotice(`测试验证码已填入：${value}`); } catch (error) { setNotice((error as Error).message); } };
  const register = async (event: FormEvent) => { event.preventDefault(); try { const user = await api<{ userAccount: string }>("/user/register", "POST", { phone, userPassword: password, confirmPassword: password, checkCode: code }, false); setAccount(user.userAccount); setMode("login"); setNotice(`注册成功，系统账号为 ${user.userAccount}。请使用该账号登录。`); } catch (error) { setNotice((error as Error).message); } };
  return <main className="auth-page"><section className="auth-intro"><p className="eyebrow">XChat · React Lab</p><h1>好友与群组<br />本地联调</h1><p>基于 React、Vite 与 TypeScript 的可扩展前端基座。当前只覆盖 HTTP 登录和好友/小群 API，不涉及消息收发。</p></section><section className="panel auth-panel"><div className="tabs"><button className={mode === "login" ? "active" : "secondary"} onClick={() => setMode("login")}>登录</button><button className={mode === "register" ? "active" : "secondary"} onClick={() => setMode("register")}>注册测试账号</button></div>{mode === "login" ? <><h2>登录 XChat</h2><form onSubmit={submit}><label>系统账号<input value={account} onChange={(e) => setAccount(e.target.value)} required /></label><label>密码<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label><button>登录</button></form></> : <><h2>注册测试账号</h2><form onSubmit={register}><label>手机号<input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="numeric" maxLength={11} required /></label><label>密码<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label><label>测试验证码<div className="inline"><input value={code} onChange={(e) => setCode(e.target.value)} required /><button type="button" className="secondary" onClick={() => void getCode()}>获取验证码</button></div></label><button>注册</button></form></>}<Notice text={notice} /></section></main>;
}

function FriendPanel({ notify }: { notify: (message: string) => void }) {
  const [friends, setFriends] = useState<Friend[]>([]); const [received, setReceived] = useState<FriendRequest[]>([]); const [sent, setSent] = useState<FriendRequest[]>([]); const [userId, setUserId] = useState(""); const [found, setFound] = useState<PublicUser | null>(null); const [target, setTarget] = useState(""); const [message, setMessage] = useState("");
  const refresh = async () => { try { const [a, b, c] = await Promise.all([api<Page<Friend>>(query("/friends")), api<Page<FriendRequest>>(query("/friend-requests/received")), api<Page<FriendRequest>>(query("/friend-requests/sent"))]); setFriends(a.records); setReceived(b.records); setSent(c.records); } catch (e) { notify((e as Error).message); } };
  useEffect(() => { void refresh(); }, []);
  const search = async (e: FormEvent) => { e.preventDefault(); try { const data = await api<{ user: PublicUser }>(`/friends/search/${encodeURIComponent(userId.trim())}`); setFound(data.user); } catch (error) { notify((error as Error).message); setFound(null); } };
  const apply = async (e: FormEvent) => { e.preventDefault(); try { await api("/friend-requests", "POST", { targetUserId: Number(target), requestMessage: message.trim() }); setTarget(""); setMessage(""); notify("好友申请已提交或刷新。"); await refresh(); } catch (error) { notify((error as Error).message); } };
  const handle = async (request: FriendRequest, action: "accept" | "reject") => { try { await api(`/friend-requests/${request.user.id}/${action}`, "POST", { requestTime: request.requestTime }); notify(action === "accept" ? "已同意好友申请。" : "已拒绝好友申请。"); await refresh(); } catch (error) { notify((error as Error).message); } };
  const changeFriend = async (friend: Friend, action: "block" | "unblock" | "delete") => { try { const suffix = action === "delete" ? "" : "/block"; await api(`/friends/${friend.user.id}${suffix}`, action === "block" ? "PUT" : "DELETE"); notify("好友关系已更新。"); await refresh(); } catch (error) { notify((error as Error).message); } };
  return <section className="feature-grid"><article className="panel"><header><div><p className="eyebrow">Find & apply</p><h2>搜索和申请好友</h2></div></header><form className="inline" onSubmit={search}><input placeholder="目标用户 ID" value={userId} onChange={(e) => setUserId(e.target.value)} required /><button type="submit" className="secondary">精确搜索</button></form>{found && <div className="result">{label(found)} · 账号 {found.userAccount || "-"}</div>}<form onSubmit={apply}><label>申请目标用户 ID<input value={target} onChange={(e) => setTarget(e.target.value)} required /></label><label>申请附言（可选）<input maxLength={255} value={message} onChange={(e) => setMessage(e.target.value)} /></label><button>发起/刷新申请</button></form></article><article className="panel"><header><div><p className="eyebrow">Relationships</p><h2>好友与申请</h2></div><button className="secondary small" onClick={() => void refresh()}>刷新</button></header><List title="我的好友" empty="暂无正常好友。" items={friends} render={(friend) => <Row title={label(friend.user)} detail={friend.blockedByMe ? "你已拉黑此好友" : "正常好友"} actions={<><button className="secondary small" onClick={() => void changeFriend(friend, friend.blockedByMe ? "unblock" : "block")}>{friend.blockedByMe ? "取消拉黑" : "拉黑"}</button><button className="danger small" onClick={() => void changeFriend(friend, "delete")}>删除</button></>} />} /><List title="收到的申请" empty="暂无申请。" items={received} render={(request) => <Row title={label(request.user)} detail={`${request.status} · ${request.requestMessage || "无附言"}`} actions={request.status === "PENDING" ? <><button className="small" onClick={() => void handle(request, "accept")}>同意</button><button className="secondary small" onClick={() => void handle(request, "reject")}>拒绝</button></> : undefined} />} /><List title="发出的申请" empty="暂无申请。" items={sent} render={(request) => <Row title={label(request.user)} detail={`${request.status} · ${request.requestMessage || "无附言"}`} />} /></article></section>;
}

function GroupPanel({ notify }: { notify: (message: string) => void }) {
  const [groups, setGroups] = useState<Group[]>([]); const [roomId, setRoomId] = useState(""); const [detail, setDetail] = useState<GroupDetail | null>(null); const [members, setMembers] = useState<GroupMember[]>([]); const [name, setName] = useState(""); const [limit, setLimit] = useState("10"); const [target, setTarget] = useState("");
  const refresh = async () => { try { setGroups((await api<Page<Group>>(query("/groups"))).records); } catch (e) { notify((e as Error).message); } };
  useEffect(() => { void refresh(); }, []);
  const load = async (id = roomId) => { if (!id) return notify("请先选择或输入 Room ID。"); try { const [d, m] = await Promise.all([api<GroupDetail>(`/groups/${id}`), api<Page<GroupMember>>(query(`/groups/${id}/members`))]); setRoomId(id); setDetail(d); setMembers(m.records); } catch (e) { notify((e as Error).message); } };
  const create = async (e: FormEvent) => { e.preventDefault(); try { const group = await api<GroupDetail>("/groups", "POST", { groupName: name.trim(), memberLimit: Number(limit), groupAvatar: null }); setName(""); setRoomId(group.roomId); notify("群组创建成功。"); await refresh(); await load(group.roomId); } catch (error) { notify((error as Error).message); } };
  const invite = async (e: FormEvent) => { e.preventDefault(); try { await api(`/groups/${roomId}/invitations`, "POST", { targetUserId: Number(target) }); setTarget(""); notify("邀请请求已完成。"); await load(); await refresh(); } catch (error) { notify((error as Error).message); } };
  const kick = async (userId: number) => { try { await api(`/groups/${roomId}/members/${userId}`, "DELETE"); notify("踢人请求已完成。"); await load(); } catch (error) { notify((error as Error).message); } };
  return <section className="feature-grid"><article className="panel"><header><div><p className="eyebrow">Create & list</p><h2>创建和选择群组</h2></div><button className="secondary small" onClick={() => void refresh()}>刷新</button></header><form onSubmit={create}><label>群名称<input value={name} onChange={(e) => setName(e.target.value)} maxLength={64} required /></label><label>人数上限（含群主）<input type="number" min="2" max="250" value={limit} onChange={(e) => setLimit(e.target.value)} required /></label><button>创建群组</button></form><List title="我的 Active 群组" empty="暂无群组。" items={groups} render={(group) => <Row title={`${group.groupName} · Room ${group.roomId}`} detail={`${group.myRole} · ${group.memberLimit} 人上限`} actions={<button className="secondary small" onClick={() => void load(group.roomId)}>查看并操作</button>} />} /></article><article className="panel"><p className="eyebrow">Members</p><h2>群详情、邀请和踢人</h2><form className="inline" onSubmit={(e) => { e.preventDefault(); void load(); }}><input placeholder="Room ID" value={roomId} onChange={(e) => setRoomId(e.target.value)} required /><button className="secondary">加载</button></form>{detail && <div className="result">{detail.groupName} · 群主 {detail.ownerUserId} · 当前 {detail.activeMemberCount}/{detail.memberLimit}</div>}<form className="inline" onSubmit={invite}><input placeholder="邀请用户 ID" value={target} onChange={(e) => setTarget(e.target.value)} required /><button>邀请入群</button></form><List title="Active 成员" empty="加载群详情后展示成员。" items={members} render={(member) => <Row title={label(member.user)} detail={`${member.role} · ${member.status}`} actions={<button className="danger small" onClick={() => void kick(member.user.id)}>踢出</button>} />} /></article></section>;
}

/** 私聊消息的可靠写入走 HTTP，WebSocket 只负责接收提交后的在线推送与连接保活。 */
function PrivateChatPanel({ notify }: { notify: (message: string) => void }) {
  const loginId = useAuthStore((state) => state.login?.loginId || "anonymous");
  const [friends, setFriends] = useState<Friend[]>([]); const [targetUserId, setTargetUserId] = useState("");
  const [messageType, setMessageType] = useState<MessageType>("TEXT"); const [text, setText] = useState(""); const [file, setFile] = useState<File | null>(null);
  const [clientMessageId, setClientMessageId] = useState(() => crypto.randomUUID());
  const [preparedFile, setPreparedFile] = useState<{ identity: string; type: MessageType; content: Record<string, unknown> } | null>(null);
  const [messages, setMessages] = useState<InboxMessage[]>([]); const [sequence, setSequence] = useState("0");
  const [roomId, setRoomId] = useState(""); const [historyCursor, setHistoryCursor] = useState<string | null>(null); const [hasOlder, setHasOlder] = useState(false);
  const [sending, setSending] = useState(false); const [uploadProgress, setUploadProgress] = useState(0);
  const [status, setStatus] = useState<WebSocketStatus>("DISCONNECTED"); const [connectionId, setConnectionId] = useState(""); const [detail, setDetail] = useState("");
  const cursor = useRef("0"); const client = useRef<ChatWebSocketClient | null>(null); const fileInput = useRef<HTMLInputElement | null>(null);
  const storageKey = `xchat.inbox.v2.${loginId}`;
  const imagePreviewUrl = useMemo(
    () => messageType === "IMAGE" && file ? URL.createObjectURL(file) : null,
    [file, messageType]
  );

  useEffect(() => () => { if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl); }, [imagePreviewUrl]);

  const persist = (nextMessages: InboxMessage[], nextSequence: string) => {
    localStorage.setItem(storageKey, JSON.stringify({ messages: nextMessages.slice(-200), sequence: nextSequence }));
  };
  const append = (message: InboxMessage) => {
    if (BigInt(message.sequence) <= BigInt(cursor.current)) return;
    cursor.current = message.sequence;
    setSequence(message.sequence);
    setMessages((current) => {
      const next = [...current.filter((item) => item.messageId !== message.messageId), message]
        .sort((a, b) => Number(BigInt(a.sequence) - BigInt(b.sequence))).slice(-200);
      persist(next, message.sequence);
      return next;
    });
  };
  const mergeHistory = (records: InboxMessage[]) => setMessages((current) => {
    const merged = new Map([...current, ...records].map((item) => [item.messageId, item]));
    return [...merged.values()].sort((a, b) => Number(BigInt(a.sequence) - BigInt(b.sequence))).slice(-400);
  });
  const sync = async () => {
    try {
      let hasMore = true;
      while (hasMore) {
        const page = await api<MessageSyncResult>(`/messages/sync?afterSequence=${encodeURIComponent(cursor.current)}&limit=100`);
        page.records.forEach(append);
        hasMore = page.hasMore;
      }
    } catch (error) { notify(`消息同步失败：${(error as Error).message}`); }
  };

  useEffect(() => {
    void api<Page<Friend>>("/friends?current=1&pageSize=100")
      .then((page) => setFriends(page.records))
      .catch((error: Error) => notify(error.message));
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null") as { messages?: InboxMessage[]; sequence?: string } | null;
      if (saved?.messages && saved.sequence) { setMessages(saved.messages); setSequence(saved.sequence); cursor.current = saved.sequence; }
    } catch { localStorage.removeItem(storageKey); }
    const websocket = new ChatWebSocketClient({
      onStatus: (next, message) => { setStatus(next); setDetail(message || ""); if (next === "CONNECTED") void sync(); },
      onConnectionId: setConnectionId,
      onMessage: (message) => {
        if (BigInt(message.sequence) > BigInt(cursor.current) + 1n) void sync();
        else append(message);
      }
    });
    client.current = websocket;
    void websocket.connect().catch((error: Error) => { setStatus("FAILED"); setDetail(error.message); });
    return () => websocket.disconnect();
  // 登录用户切换时重新加载本地游标并建立新的 WEB 连接。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loginId]);

  const reconnect = async () => { try { await client.current?.connect(); } catch (error) { setStatus("FAILED"); setDetail((error as Error).message); } };
  const loadHistory = async (older = false) => {
    if (!targetUserId) return;
    try {
      const cursorQuery = older && historyCursor ? `&cursor=${encodeURIComponent(historyCursor)}` : "";
      const page = await api<MessageHistoryResult>(`/messages/private/history?targetUserId=${targetUserId}&pageSize=30${cursorQuery}`);
      mergeHistory(page.records);
      setHistoryCursor(page.nextCursor);
      setHasOlder(page.hasMore);
      if (page.records[0]) setRoomId(page.records[0].roomId);
    } catch (error) { notify(`历史消息加载失败：${(error as Error).message}`); }
  };
  const selectFriend = (friend: Friend) => {
    setTargetUserId(String(friend.user.id)); setRoomId(""); setHistoryCursor(null); setHasOlder(false);
    setClientMessageId(crypto.randomUUID()); setPreparedFile(null); void loadHistoryFor(friend.user.id);
  };
  /**
   * 文件选择必须以 currentTarget 读取，避免 React 事件回收或标签嵌套导致选择值没有进入发送状态。
   * 选择同一文件时浏览器可能不触发 change，清除操作会同步清空原生 input，以便再次选择。
   */
  const selectFile = (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.currentTarget.files?.item(0) ?? null;
    setFile(selectedFile); setPreparedFile(null); setClientMessageId(crypto.randomUUID()); setUploadProgress(0);
  };
  const clearFile = () => {
    if (fileInput.current) fileInput.current.value = "";
    setFile(null); setPreparedFile(null); setClientMessageId(crypto.randomUUID()); setUploadProgress(0);
  };
  const loadHistoryFor = async (friendUserId: number) => {
    try {
      const page = await api<MessageHistoryResult>(`/messages/private/history?targetUserId=${friendUserId}&pageSize=30`);
      mergeHistory(page.records); setHistoryCursor(page.nextCursor); setHasOlder(page.hasMore);
      if (page.records[0]) setRoomId(page.records[0].roomId);
    } catch (error) { notify(`历史消息加载失败：${(error as Error).message}`); }
  };
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!targetUserId || (messageType === "TEXT" ? !text.trim() : !file)) return;
    setSending(true); setUploadProgress(0);
    try {
      let content: Record<string, unknown> = { text: text.trim() };
      if (messageType !== "TEXT" && file) {
        const identity = `${file.name}:${file.size}:${file.lastModified}:${file.type}`;
        if (preparedFile?.identity === identity && preparedFile.type === messageType) content = preparedFile.content;
        else {
          const upload = await api<FileUploadUrl>("/files/upload-url", "POST", {
            resourceType: messageType, originalFileName: file.name, contentType: file.type || "application/octet-stream", fileSize: file.size
          });
          await uploadObject(upload.uploadUrl, upload.method, upload.headers, file, setUploadProgress);
          content = { uploadToken: upload.uploadToken };
          if (messageType === "IMAGE") Object.assign(content, await readImageMetadata(file));
          if (messageType === "VIDEO") Object.assign(content, await readVideoMetadata(file));
          setPreparedFile({ identity, type: messageType, content });
        }
      }
      const message = await api<InboxMessage>("/messages/private", "POST", {
        targetUserId: Number(targetUserId), clientMessageId, type: messageType, content
      });
      append(message); setRoomId(message.roomId); setText(""); setFile(null); setPreparedFile(null); setClientMessageId(crypto.randomUUID()); setUploadProgress(0);
    } catch (error) { notify(`发送失败：${(error as Error).message}`); }
    finally { setSending(false); }
  };
  const visibleMessages = roomId ? messages.filter((message) => message.roomId === roomId) : messages.filter((message) => !message.mine && String(message.senderUserId) === targetUserId);
  return <section className="chat-grid"><article className="panel chat-sidebar"><header><div><p className="eyebrow">Private chat</p><h2>选择好友</h2></div></header><p className="connection-state">连接：{status}{connectionId ? ` · ${connectionId}` : ""}</p>{detail && <Notice text={detail} />}<div className="actions"><button className="secondary small" onClick={() => void reconnect()}>重连</button><button className="secondary small" onClick={() => void sync()}>补拉</button></div><div className="friend-picker">{friends.map((friend) => <button type="button" className={targetUserId === String(friend.user.id) ? "friend-option active" : "friend-option"} key={friend.user.id} onClick={() => selectFriend(friend)}><strong>{friend.user.userName || friend.user.userAccount || `用户 ${friend.user.id}`}</strong><small>ID {friend.user.id}</small></button>)}</div></article><article className="panel chat-room"><header><div><p className="eyebrow">Messages</p><h2>{targetUserId ? `与用户 ${targetUserId} 聊天` : "选择好友开始聊天"}</h2></div><span className="sequence">Inbox {sequence}</span></header>{hasOlder && <button className="secondary small load-older" onClick={() => void loadHistory(true)}>加载更早消息</button>}<div className="message-list">{visibleMessages.length ? visibleMessages.map((message) => <MessageBubble message={message} key={message.messageId} />) : <p className="empty">暂无消息。</p>}</div><form className="composer" onSubmit={send}><div className="type-tabs">{(["TEXT", "IMAGE", "VIDEO", "FILE"] as MessageType[]).map((type) => <button type="button" className={messageType === type ? "active small" : "secondary small"} key={type} onClick={() => { clearFile(); setMessageType(type); }}>{({ TEXT: "文本", IMAGE: "图片", VIDEO: "视频", FILE: "文件" })[type]}</button>)}</div>{messageType === "TEXT" ? <textarea value={text} onChange={(event) => { setText(event.target.value); setClientMessageId(crypto.randomUUID()); }} maxLength={2000} placeholder="输入消息，最多 2000 字" required /> : <div className="file-picker"><label>选择{messageType === "IMAGE" ? "图片" : messageType === "VIDEO" ? "视频" : "文件"}<input ref={fileInput} type="file" accept={messageType === "IMAGE" ? "image/jpeg,image/png,image/webp,image/gif" : messageType === "VIDEO" ? "video/mp4,video/webm" : undefined} onChange={selectFile} required /></label>{file ? <div className="selected-file"><strong>已选择：{file.name}</strong><span>{formatBytes(file.size)} · {file.type || "未知类型"}</span><button type="button" className="secondary small" onClick={clearFile}>清除重选</button></div> : <span className="file-empty">尚未选择图片。</span>}{imagePreviewUrl && <img className="upload-preview" src={imagePreviewUrl} alt={`待发送图片：${file?.name || "图片"}`} />}</div>}{sending && messageType !== "TEXT" && <div className="upload-progress"><i style={{ width: `${uploadProgress}%` }} />上传 {uploadProgress}%</div>}<button disabled={!targetUserId || sending}>{sending ? "发送中…" : "发送"}</button></form></article></section>;
}

function MessageBubble({ message }: { message: InboxMessage }) {
  const body = (() => {
    if (message.type === "TEXT") return <p>{(message.content as TextMessageContent).text}</p>;
    const content = message.content as FileMessageContent;
    if (message.type === "IMAGE") return <a href={content.url} target="_blank" rel="noreferrer"><img className="message-image" src={content.url} alt={content.originalFileName} /></a>;
    if (message.type === "VIDEO") return <video className="message-video" src={(content as VideoMessageContent).url} controls preload="metadata" />;
    return <a className="file-card" href={content.url} target="_blank" rel="noreferrer"><strong>{content.originalFileName}</strong><span>{formatBytes(content.fileSize)}</span></a>;
  })();
  return <div className={message.mine ? "message mine" : "message"}><strong>{message.mine ? "我" : `用户 ${message.senderUserId}`}</strong>{body}<small>{message.preview} · {new Date(message.createTime).toLocaleString()}</small></div>;
}

function readImageMetadata(file: File): Promise<Pick<ImageMessageContent, "width" | "height">> {
  return new Promise((resolve, reject) => { const url = URL.createObjectURL(file); const image = new Image(); image.onload = () => { URL.revokeObjectURL(url); resolve({ width: image.naturalWidth, height: image.naturalHeight }); }; image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("无法读取图片尺寸。")); }; image.src = url; });
}
function readVideoMetadata(file: File): Promise<Pick<VideoMessageContent, "width" | "height" | "durationSeconds">> {
  return new Promise((resolve, reject) => { const url = URL.createObjectURL(file); const video = document.createElement("video"); video.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve({ width: video.videoWidth, height: video.videoHeight, durationSeconds: Math.max(1, Math.ceil(video.duration)) }); }; video.onerror = () => { URL.revokeObjectURL(url); reject(new Error("无法读取视频信息。")); }; video.src = url; });
}
function formatBytes(size: number) { if (size < 1024) return `${size} B`; if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`; return `${(size / 1024 / 1024).toFixed(1)} MB`; }

function List<T>({ title, items, empty, render }: { title: string; items: T[]; empty: string; render: (item: T) => JSX.Element }) { return <div className="list"><h3>{title}</h3>{items.length ? items.map((item, index) => <div key={index}>{render(item)}</div>) : <p className="empty">{empty}</p>}</div>; }
function Row({ title, detail, actions }: { title: string; detail: string; actions?: JSX.Element }) { return <div className="row"><div><strong>{title}</strong><span>{detail}</span></div>{actions && <div className="actions">{actions}</div>}</div>; }

function Dashboard() { const { user, signOut } = useAuthStore(); const navigate = useNavigate(); const [tab, setTab] = useState<"friends" | "groups" | "chat">("friends"); const [notice, setNotice] = useState(""); return <main className="shell"><header className="topbar"><div><p className="eyebrow">XChat · Local API Lab</p><h1>你好，{user?.userName || user?.userAccount || "用户"}</h1></div><button className="secondary" onClick={() => { signOut(); navigate("/login"); }}>退出当前页面登录</button></header><nav><button className={tab === "friends" ? "active" : "secondary"} onClick={() => setTab("friends")}>好友管理</button><button className={tab === "groups" ? "active" : "secondary"} onClick={() => setTab("groups")}>群组管理</button><button className={tab === "chat" ? "active" : "secondary"} onClick={() => setTab("chat")}>私聊消息</button></nav><Notice text={notice} />{tab === "friends" ? <FriendPanel notify={setNotice} /> : tab === "groups" ? <GroupPanel notify={setNotice} /> : <PrivateChatPanel notify={setNotice} />}</main>; }

function Guard({ children }: { children: JSX.Element }) { const login = useAuthStore((state) => state.login); return login ? children : <Navigate to="/login" replace />; }
export default function App() { const restore = useAuthStore((state) => state.restore); const login = useAuthStore((state) => state.login); useEffect(() => { void restore(); }, [restore]); return <Routes><Route path="/login" element={login ? <Navigate to="/" replace /> : <LoginPage />} /><Route path="/" element={<Guard><Dashboard /></Guard>} /><Route path="*" element={<Navigate to="/" replace />} /></Routes>; }
