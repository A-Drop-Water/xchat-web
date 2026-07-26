import { FormEvent, useEffect, useRef, useState } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { api } from "./api";
import { useAuthStore } from "./store";
import type { Friend, FriendRequest, Group, GroupDetail, GroupMember, InboxMessage, MessageSyncResult, Page, PublicUser } from "./types";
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
  const [targetUserId, setTargetUserId] = useState(""); const [content, setContent] = useState("");
  const [messages, setMessages] = useState<InboxMessage[]>([]); const [sequence, setSequence] = useState("0");
  const [status, setStatus] = useState<WebSocketStatus>("DISCONNECTED"); const [connectionId, setConnectionId] = useState(""); const [detail, setDetail] = useState("");
  const cursor = useRef("0"); const client = useRef<ChatWebSocketClient | null>(null);
  const storageKey = `xchat.inbox.${loginId}`;

  const persist = (nextMessages: InboxMessage[], nextSequence: string) => {
    localStorage.setItem(storageKey, JSON.stringify({ messages: nextMessages.slice(-200), sequence: nextSequence }));
  };
  const append = (message: InboxMessage) => {
    if (BigInt(message.sequence) <= BigInt(cursor.current)) return;
    cursor.current = message.sequence;
    setSequence(message.sequence);
    setMessages((current) => {
      const next = [...current.filter((item) => item.sequence !== message.sequence), message].slice(-200);
      persist(next, message.sequence);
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
    } catch (error) { notify(`消息同步失败：${(error as Error).message}`); }
  };

  useEffect(() => {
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
  const send = async (event: FormEvent) => {
    event.preventDefault();
    const text = content.trim();
    if (!text) return;
    try {
      const message = await api<InboxMessage>("/messages/private", "POST", {
        targetUserId: Number(targetUserId), clientMessageId: crypto.randomUUID(), type: "TEXT", content: text
      });
      append(message); setContent("");
    } catch (error) { notify(`发送失败：${(error as Error).message}`); }
  };
  return <section className="chat-grid"><article className="panel"><header><div><p className="eyebrow">Private text</p><h2>点对点文本消息</h2></div></header><p className="connection-state">连接：{status}{connectionId ? ` · ${connectionId}` : ""}</p><p className="hint">服务端每 30 秒发送协议 Ping，浏览器自动回复 Pong；页面不发送伪造的文本心跳包。</p>{detail && <Notice text={detail} />}<div className="actions"><button className="secondary small" onClick={() => void reconnect()} disabled={status === "REQUESTING" || status === "CONNECTING"}>重新连接</button><button className="secondary small" onClick={() => client.current?.disconnect()}>断开</button><button className="secondary small" onClick={() => void sync()}>同步消息</button></div><form onSubmit={send}><label>好友用户 ID<input type="number" min="1" value={targetUserId} onChange={(event) => setTargetUserId(event.target.value)} required /></label><label>文本内容（最多 2000 字）<input value={content} onChange={(event) => setContent(event.target.value)} maxLength={2000} required /></label><button>发送文本</button></form></article><article className="panel"><header><div><p className="eyebrow">Inbox sequence</p><h2>在线消息与补拉</h2></div><span className="sequence">游标 {sequence}</span></header><div className="message-list">{messages.length ? messages.map((message) => <div className={message.mine ? "message mine" : "message"} key={message.sequence}><strong>{message.mine ? "我" : `用户 ${message.senderUserId}`}</strong><span>{message.content}</span><small>#{message.sequence} · {new Date(message.createTime).toLocaleString()}</small></div>) : <p className="empty">暂无已同步消息。</p>}</div></article></section>;
}

function List<T>({ title, items, empty, render }: { title: string; items: T[]; empty: string; render: (item: T) => JSX.Element }) { return <div className="list"><h3>{title}</h3>{items.length ? items.map((item, index) => <div key={index}>{render(item)}</div>) : <p className="empty">{empty}</p>}</div>; }
function Row({ title, detail, actions }: { title: string; detail: string; actions?: JSX.Element }) { return <div className="row"><div><strong>{title}</strong><span>{detail}</span></div>{actions && <div className="actions">{actions}</div>}</div>; }

function Dashboard() { const { user, signOut } = useAuthStore(); const navigate = useNavigate(); const [tab, setTab] = useState<"friends" | "groups" | "chat">("friends"); const [notice, setNotice] = useState(""); return <main className="shell"><header className="topbar"><div><p className="eyebrow">XChat · Local API Lab</p><h1>你好，{user?.userName || user?.userAccount || "用户"}</h1></div><button className="secondary" onClick={() => { signOut(); navigate("/login"); }}>退出当前页面登录</button></header><nav><button className={tab === "friends" ? "active" : "secondary"} onClick={() => setTab("friends")}>好友管理</button><button className={tab === "groups" ? "active" : "secondary"} onClick={() => setTab("groups")}>群组管理</button><button className={tab === "chat" ? "active" : "secondary"} onClick={() => setTab("chat")}>私聊消息</button></nav><Notice text={notice} />{tab === "friends" ? <FriendPanel notify={setNotice} /> : tab === "groups" ? <GroupPanel notify={setNotice} /> : <PrivateChatPanel notify={setNotice} />}</main>; }

function Guard({ children }: { children: JSX.Element }) { const login = useAuthStore((state) => state.login); return login ? children : <Navigate to="/login" replace />; }
export default function App() { const restore = useAuthStore((state) => state.restore); const login = useAuthStore((state) => state.login); useEffect(() => { void restore(); }, [restore]); return <Routes><Route path="/login" element={login ? <Navigate to="/" replace /> : <LoginPage />} /><Route path="/" element={<Guard><Dashboard /></Guard>} /><Route path="*" element={<Navigate to="/" replace />} /></Routes>; }
