/**
 * 好友与小群 HTTP 接口的人工测试页面逻辑。
 *
 * 不包含任何消息、会话或 WebSocket 业务协议；每个按钮都直接对应当前后端已实现的
 * 好友/群组接口，方便在浏览器中观察鉴权、状态迁移和幂等结果。
 */
const byId = id => document.getElementById(id);

function text(value, fallback = "-") {
  return value === null || value === undefined || value === "" ? fallback : String(value);
}

function userName(user) {
  return `${text(user?.userName, "未命名用户")} · ID ${text(user?.id)}`;
}

function pagePath(path) {
  return `${path}${path.includes("?") ? "&" : "?"}current=1&pageSize=20`;
}

function renderEmpty(container, message) {
  container.replaceChildren();
  const element = document.createElement("p");
  element.className = "empty-tip";
  element.textContent = message;
  container.append(element);
}

function createButton(label, className, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.addEventListener("click", action);
  return button;
}

function setItemContent(card, title, detail) {
  const heading = document.createElement("strong");
  heading.textContent = title;
  const description = document.createElement("span");
  description.textContent = detail;
  card.append(heading, description);
}

export function createFriendGroupLab({ apiClient, showMessage }) {
  let selectedRoomId = null;

  async function run(action, successMessage) {
    try {
      const result = await action();
      if (successMessage) showMessage(successMessage, "success");
      return result;
    } catch (error) {
      showMessage(error.message || "请求失败", "error");
      return null;
    }
  }

  function setSelectedRoom(roomId) {
    selectedRoomId = String(roomId);
    byId("group-room-id").value = selectedRoomId;
  }

  function renderUserResult(result) {
    const container = byId("friend-search-result");
    if (!result?.user) return renderEmpty(container, "请输入用户 ID 后搜索。");
    container.replaceChildren();
    const card = document.createElement("div");
    card.className = "lab-item";
    setItemContent(card, userName(result.user), `账号 ${text(result.user.userAccount)} · ${result.friend ? "已是好友" : "非好友"}${result.blockedByMe ? " · 已被你拉黑" : ""}`);
    container.append(card);
  }

  function renderFriends(page) {
    const container = byId("friend-list");
    const records = page?.records || [];
    if (!records.length) return renderEmpty(container, "暂无正常好友。");
    container.replaceChildren();
    for (const item of records) {
      const card = document.createElement("div");
      card.className = "lab-item";
      setItemContent(card, userName(item.user), item.blockedByMe ? "你已拉黑此好友" : "正常好友");
      const actions = document.createElement("div");
      actions.className = "item-actions";
      const id = item.user.id;
      actions.append(
        createButton(item.blockedByMe ? "取消拉黑" : "拉黑", "button small secondary", async () => {
          const result = await run(() => item.blockedByMe
            ? apiClient.delete(`/friends/${id}/block`)
            : apiClient.put(`/friends/${id}/block`), "好友状态已更新。");
          if (result) refreshFriends();
        }),
        createButton("删除好友", "button small ghost danger", async () => {
          const result = await run(() => apiClient.delete(`/friends/${id}`), "已删除好友。");
          if (result !== null) refreshFriends();
        })
      );
      card.append(actions);
      container.append(card);
    }
  }

  function renderRequests(page, direction) {
    const container = byId(direction === "received" ? "received-request-list" : "sent-request-list");
    const records = page?.records || [];
    if (!records.length) return renderEmpty(container, "暂无申请记录。");
    container.replaceChildren();
    for (const item of records) {
      const card = document.createElement("div");
      card.className = "lab-item";
      setItemContent(card, userName(item.user), `${text(item.status)} · ${text(item.requestMessage, "无附言")} · 版本：${text(item.requestTime)}`);
      if (direction === "received" && item.status === "PENDING") {
        const actions = document.createElement("div");
        actions.className = "item-actions";
        for (const operation of ["accept", "reject"]) {
          actions.append(createButton(operation === "accept" ? "同意" : "拒绝", `button small ${operation === "accept" ? "primary" : "secondary"}`, async () => {
            const result = await run(
              () => apiClient.post(`/friend-requests/${item.user.id}/${operation}`, { requestTime: item.requestTime }),
              operation === "accept" ? "已同意好友申请。" : "已拒绝好友申请。"
            );
            if (result) refreshFriends();
          }));
        }
        card.append(actions);
      }
      container.append(card);
    }
  }

  function renderGroups(page) {
    const container = byId("group-list");
    const records = page?.records || [];
    if (!records.length) return renderEmpty(container, "你当前没有可用群组。");
    container.replaceChildren();
    for (const item of records) {
      const card = document.createElement("div");
      card.className = "lab-item";
      setItemContent(card, `${text(item.groupName)} · Room ${text(item.roomId)}`, `${text(item.myRole)} · 群主 ${text(item.ownerUserId)} · 上限 ${text(item.memberLimit)}`);
      card.append(createButton("查看并操作", "button small secondary", async () => {
        setSelectedRoom(item.roomId);
        await loadGroupDetail();
      }));
      container.append(card);
    }
  }

  function renderGroupDetail(detail, members) {
    const detailBox = byId("group-detail-result");
    detailBox.textContent = detail
      ? `${detail.groupName}（Room ${detail.roomId}） · 群主 ${detail.ownerUserId} · 当前 ${detail.activeMemberCount}/${detail.memberLimit}`
      : "请选择一个群组。";
    const container = byId("group-member-list");
    const records = members?.records || [];
    if (!records.length) return renderEmpty(container, "暂无可展示的 Active 成员。");
    container.replaceChildren();
    for (const item of records) {
      const card = document.createElement("div");
      card.className = "lab-item";
      setItemContent(card, userName(item.user), `${text(item.role)} · ${text(item.status)} · 入群 ${text(item.joinTime)}`);
      card.append(createButton("踢出", "button small ghost danger", async () => {
        const result = await run(() => apiClient.delete(`/groups/${selectedRoomId}/members/${item.user.id}`), "踢人请求已完成。");
        if (result) loadGroupDetail();
      }));
      container.append(card);
    }
  }

  async function refreshFriends() {
    const [friends, received, sent] = await Promise.all([
      run(() => apiClient.get(pagePath("/friends"))),
      run(() => apiClient.get(pagePath("/friend-requests/received"))),
      run(() => apiClient.get(pagePath("/friend-requests/sent")))
    ]);
    renderFriends(friends);
    renderRequests(received, "received");
    renderRequests(sent, "sent");
  }

  async function refreshGroups() {
    const page = await run(() => apiClient.get(pagePath("/groups")));
    renderGroups(page);
  }

  async function loadGroupDetail() {
    const roomId = String(byId("group-room-id").value || "").trim();
    if (!roomId) return showMessage("请先输入或选择 Room ID。", "error");
    setSelectedRoom(roomId);
    const [detail, members] = await Promise.all([
      run(() => apiClient.get(`/groups/${selectedRoomId}`)),
      run(() => apiClient.get(pagePath(`/groups/${selectedRoomId}/members`)))
    ]);
    renderGroupDetail(detail, members);
  }

  function bind() {
    byId("friend-search-form").addEventListener("submit", async event => {
      event.preventDefault();
      const userId = new FormData(event.currentTarget).get("userId");
      const result = await run(() => apiClient.get(`/friends/search/${encodeURIComponent(String(userId).trim())}`));
      renderUserResult(result);
    });
    byId("friend-apply-form").addEventListener("submit", async event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const result = await run(() => apiClient.post("/friend-requests", {
        targetUserId: Number(form.get("targetUserId")), requestMessage: String(form.get("requestMessage") || "").trim()
      }), "好友申请已提交或刷新。");
      if (result) { event.currentTarget.reset(); refreshFriends(); }
    });
    byId("refresh-friends-button").addEventListener("click", refreshFriends);
    byId("create-group-form").addEventListener("submit", async event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const result = await run(() => apiClient.post("/groups", {
        groupName: String(form.get("groupName") || "").trim(), memberLimit: Number(form.get("memberLimit")),
        groupAvatar: String(form.get("groupAvatar") || "").trim() || null
      }), "群组创建成功。");
      if (result) { setSelectedRoom(result.roomId); event.currentTarget.reset(); refreshGroups(); loadGroupDetail(); }
    });
    byId("refresh-groups-button").addEventListener("click", refreshGroups);
    byId("group-detail-form").addEventListener("submit", event => { event.preventDefault(); loadGroupDetail(); });
    byId("group-invite-form").addEventListener("submit", async event => {
      event.preventDefault();
      const targetUserId = Number(new FormData(event.currentTarget).get("targetUserId"));
      if (!selectedRoomId) return showMessage("请先加载群详情。", "error");
      const result = await run(() => apiClient.post(`/groups/${selectedRoomId}/invitations`, { targetUserId }), "邀请请求已完成。");
      if (result) { event.currentTarget.reset(); loadGroupDetail(); refreshGroups(); }
    });
  }

  return { bind, refreshFriends, refreshGroups };
}
