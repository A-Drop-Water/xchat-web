import { ApiClient, ApiError } from "./api-client.js";
import { createAuthStore } from "./auth-store.js";
import { createCaptchaCooldown } from "./captcha-cooldown.js";
import { getApiBaseUrl, saveApiBaseUrl } from "./config.js";
import { ConnectionStatus } from "./connection-state.js";
import { createFriendGroupLab } from "./friend-group-lab.js";
import { WebSocketClient } from "./websocket-client.js";

const byId = id => document.getElementById(id);
const authStore = createAuthStore();
const captchaCooldown = createCaptchaCooldown();
let profile = null;
let messageTimer = null;
let captchaCountdownTimer = null;
let captchaRequestInFlight = false;

const views = {
  auth: byId("auth-view"),
  profile: byId("profile-view"),
  chat: byId("chat-view"),
  friendGroup: byId("friend-group-view")
};

function showView(name) {
  for (const [viewName, element] of Object.entries(views)) {
    element.hidden = viewName !== name;
  }
}

function showMessage(message, type = "info") {
  const element = byId("global-message");
  clearTimeout(messageTimer);
  element.textContent = message;
  element.className = `global-message ${type}`;
  element.hidden = false;
  messageTimer = setTimeout(() => {
    element.hidden = true;
  }, 5_000);
}

function handleUnauthorized() {
  websocketClient?.disconnect();
  authStore.clear();
  profile = null;
  showView("auth");
  showMessage("登录状态已失效，请重新登录。", "error");
}

const apiClient = new ApiClient({
  getBaseUrl: () => getApiBaseUrl(),
  getAuth: () => authStore.load(),
  onUnauthorized: handleUnauthorized
});

const websocketClient = new WebSocketClient({
  apiClient,
  onChange: renderConnection
});

const friendGroupLab = createFriendGroupLab({ apiClient, showMessage });

function setAuthTab(tab) {
  const login = tab === "login";
  byId("login-panel").hidden = !login;
  byId("register-panel").hidden = login;
  byId("login-tab").classList.toggle("active", login);
  byId("register-tab").classList.toggle("active", !login);
  byId("login-tab").setAttribute("aria-selected", String(login));
  byId("register-tab").setAttribute("aria-selected", String(!login));
}

/**
 * 读取当前注册表单中的手机号，作为后端验证码频控和本地倒计时的共同维度。
 *
 * @returns {string} 去除首尾空白后的手机号
 */
function getRegisterPhone() {
  return String(new FormData(byId("register-form")).get("phone") || "").trim();
}

/**
 * 根据当前手机号的本地冷却截止时间更新按钮。请求飞行期间同样保持禁用，
 * 避免一次点击发送多个相同的验证码请求。
 */
function renderCaptchaButton() {
  const phone = getRegisterPhone();
  const remaining = phone ? captchaCooldown.remainingSeconds(phone) : 0;
  const button = byId("get-code-button");

  if (phone && remaining === 0) {
    captchaCooldown.clearExpired(phone);
  }

  button.disabled = captchaRequestInFlight || remaining > 0;
  button.textContent = captchaRequestInFlight
    ? "正在获取..."
    : remaining > 0
      ? `${remaining} 秒后重新获取`
      : "获取验证码";
}

/**
 * 每秒刷新一次倒计时；到期后恢复按钮，并停止定时器避免后台空转。
 */
function startCaptchaCountdown() {
  clearInterval(captchaCountdownTimer);
  renderCaptchaButton();
  captchaCountdownTimer = setInterval(() => {
    const phone = getRegisterPhone();
    const remaining = phone ? captchaCooldown.remainingSeconds(phone) : 0;
    renderCaptchaButton();
    if (remaining === 0) {
      clearInterval(captchaCountdownTimer);
      captchaCountdownTimer = null;
    }
  }, 1_000);
}

function vipText(level) {
  return ({ 0: "普通用户", 1: "VIP", 2: "SVIP" })[level] ?? `未知（${level ?? "-"}）`;
}

function statusText(status) {
  return ({ 0: "正常", 1: "封禁", 2: "注销" })[status] ?? `未知（${status ?? "-"}）`;
}

function renderProfile(user) {
  const name = user.userName || "XChat 用户";
  byId("profile-name").textContent = name;
  byId("profile-account").textContent = `账号 ${user.userAccount || "-"}`;
  byId("profile-phone").textContent = user.phone || "-";
  byId("profile-vip").textContent = vipText(user.vipLevel);
  byId("profile-status").textContent = statusText(user.userStatus);
  byId("profile-bio").textContent = user.userProfile || "暂无简介";
  byId("profile-avatar").textContent = name.trim().slice(0, 1).toUpperCase() || "X";
}

async function loadProfile() {
  if (!authStore.load()) {
    showView("auth");
    return;
  }
  try {
    profile = await apiClient.get("/user/detail");
    renderProfile(profile);
    showView("profile");
  } catch (error) {
    if (error?.code !== 40100) {
      showView("auth");
      showMessage(error.message || "个人信息加载失败", "error");
    }
  }
}

const connectionLabels = {
  [ConnectionStatus.DISCONNECTED]: ["未连接", "neutral"],
  [ConnectionStatus.REQUESTING_INFO]: ["正在申请连接信息", "pending"],
  [ConnectionStatus.CONNECTING]: ["正在建立连接", "pending"],
  [ConnectionStatus.CONNECTED]: ["已连接", "connected"],
  [ConnectionStatus.MANUAL_DISCONNECTED]: ["已主动断开", "neutral"],
  [ConnectionStatus.FAILED]: ["连接失败", "failed"],
  [ConnectionStatus.REPLACED]: ["已被同端新连接替换", "failed"]
};

function renderEventLog(logs) {
  const list = byId("event-log");
  list.replaceChildren();
  if (!logs.length) {
    const empty = document.createElement("li");
    empty.className = "event-empty";
    empty.textContent = "连接操作后，生命周期事件会显示在这里。";
    list.append(empty);
    return;
  }
  for (const entry of logs) {
    const item = document.createElement("li");
    const time = document.createElement("span");
    const level = document.createElement("span");
    const message = document.createElement("span");
    time.textContent = entry.at;
    level.textContent = entry.level;
    level.className = `event-level ${entry.level}`;
    message.textContent = entry.message;
    item.append(time, level, message);
    if (entry.details) {
      const details = document.createElement("span");
      details.className = "event-details";
      details.textContent = JSON.stringify(entry.details);
      item.append(details);
    }
    list.append(item);
  }
  list.scrollTop = list.scrollHeight;
}

function renderConnection(snapshot) {
  const [label, variant] = connectionLabels[snapshot.status] || [snapshot.status, "neutral"];
  const status = byId("connection-status");
  status.textContent = label;
  status.className = `status-badge ${variant}`;
  byId("diagnostic-api-url").textContent = getApiBaseUrl();
  byId("diagnostic-ws-url").textContent = snapshot.wsUrl || "-";
  byId("diagnostic-connection-id").textContent = snapshot.connectionId || "-";
  byId("diagnostic-control").textContent = snapshot.latestControlMessage || "-";
  byId("diagnostic-close").textContent = snapshot.closeCode === null
    ? "-"
    : `${snapshot.closeCode} / ${snapshot.closeReason || "UNKNOWN"}`;
  byId("diagnostic-error").textContent = snapshot.lastError || "-";
  renderEventLog(snapshot.logs);

  const busy = snapshot.status === ConnectionStatus.REQUESTING_INFO
    || snapshot.status === ConnectionStatus.CONNECTING;
  byId("reconnect-button").disabled = busy || snapshot.status === ConnectionStatus.CONNECTED;
  byId("disconnect-button").disabled = !busy && snapshot.status !== ConnectionStatus.CONNECTED;
}

function renderRouteKey() {
  const loginId = authStore.load()?.loginId || "{loginId}";
  const key = `xchat:ws:route:${loginId}:WEB`;
  byId("diagnostic-redis-key").textContent = key;
  byId("redis-get-command").textContent = `GET ${key}`;
  byId("redis-ttl-command").textContent = `PTTL ${key}`;
}

byId("api-base-url").value = getApiBaseUrl();
byId("api-config-form").addEventListener("submit", event => {
  event.preventDefault();
  try {
    const saved = saveApiBaseUrl(new FormData(event.currentTarget).get("apiBaseUrl"));
    byId("api-base-url").value = saved;
    showMessage("API 地址已保存。", "success");
  } catch (error) {
    showMessage(error.message, "error");
  }
});

byId("login-tab").addEventListener("click", () => setAuthTab("login"));
byId("register-tab").addEventListener("click", () => setAuthTab("register"));
byId("register-form").elements.phone.addEventListener("input", () => {
  const phone = getRegisterPhone();
  if (phone && captchaCooldown.remainingSeconds(phone) > 0) {
    startCaptchaCountdown();
    return;
  }
  clearInterval(captchaCountdownTimer);
  captchaCountdownTimer = null;
  renderCaptchaButton();
});

byId("login-form").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("button[type=submit]");
  const form = new FormData(event.currentTarget);
  button.disabled = true;
  try {
    const tokenInfo = await apiClient.post("/user/login", {
      userAccount: String(form.get("userAccount") || "").trim(),
      userPassword: String(form.get("userPassword") || "")
    }, { auth: false });
    authStore.save(tokenInfo);
    showMessage("登录成功，正在读取个人信息。", "success");
    await loadProfile();
  } catch (error) {
    showMessage(error.message || "登录失败", "error");
  } finally {
    button.disabled = false;
  }
});

byId("get-code-button").addEventListener("click", async event => {
  const phone = getRegisterPhone();
  if (!/^\d{11}$/.test(phone)) {
    showMessage("请先输入 11 位手机号。", "error");
    return;
  }
  captchaRequestInFlight = true;
  renderCaptchaButton();
  try {
    const code = await apiClient.post(
      `/user/phone_code?phone=${encodeURIComponent(phone)}`,
      undefined,
      { auth: false }
    );
    byId("register-code").value = code;
    // 后端已成功写入一分钟频控，此时才开始本地倒计时，避免失败请求误锁页面。
    captchaCooldown.start(phone);
    startCaptchaCountdown();
    showMessage(`测试验证码已获取：${code}`, "success");
  } catch (error) {
    showMessage(error.message || "验证码获取失败", "error");
  } finally {
    captchaRequestInFlight = false;
    renderCaptchaButton();
  }
});

byId("register-form").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("button[type=submit]");
  const form = new FormData(event.currentTarget);
  const userPassword = String(form.get("userPassword") || "");
  const confirmPassword = String(form.get("confirmPassword") || "");
  if (userPassword !== confirmPassword) {
    showMessage("两次输入的密码不一致。", "error");
    return;
  }
  button.disabled = true;
  try {
    const user = await apiClient.post("/user/register", {
      phone: String(form.get("phone") || "").trim(),
      userPassword,
      confirmPassword,
      checkCode: String(form.get("checkCode") || "").trim()
    }, { auth: false });
    byId("registered-account").textContent = user.userAccount;
    byId("register-result").hidden = false;
    showMessage("注册成功，请保存系统账号。", "success");
  } catch (error) {
    showMessage(error.message || "注册失败", "error");
  } finally {
    button.disabled = false;
  }
});

byId("use-account-button").addEventListener("click", () => {
  byId("login-account").value = byId("registered-account").textContent;
  setAuthTab("login");
  byId("login-account").focus();
});

byId("logout-button").addEventListener("click", () => {
  websocketClient.disconnect();
  authStore.clear();
  profile = null;
  showView("auth");
  showMessage("已退出当前页面登录；服务端 Sa-Token 会话未主动注销。", "success");
});

byId("enter-chat-button").addEventListener("click", async () => {
  showView("chat");
  renderRouteKey();
  renderConnection(websocketClient.snapshot());
  await websocketClient.connect();
});

byId("enter-friend-group-button").addEventListener("click", async () => {
  websocketClient.disconnect();
  showView("friendGroup");
  await Promise.all([friendGroupLab.refreshFriends(), friendGroupLab.refreshGroups()]);
});

byId("reconnect-button").addEventListener("click", () => websocketClient.connect());
byId("disconnect-button").addEventListener("click", () => websocketClient.disconnect());
byId("back-profile-button").addEventListener("click", () => {
  websocketClient.disconnect();
  showView("profile");
});
byId("back-profile-from-lab-button").addEventListener("click", () => showView("profile"));

window.addEventListener("beforeunload", () => websocketClient.destroy());
renderConnection(websocketClient.snapshot());
renderCaptchaButton();
friendGroupLab.bind();
loadProfile();
