# 验证码倒计时 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在最小 Web 注册页中显示并持久化与后端一分钟频控一致的验证码重发倒计时。

**Architecture:** 新增无 DOM 依赖的 `captcha-cooldown.js`，只负责按手机号记录 60 秒冷却截止时间和计算剩余秒数。`app.js` 在验证码请求成功后开始冷却并刷新按钮文案；页面加载时按当前手机号恢复倒计时，刷新不会绕过服务端的频控。

**Tech Stack:** 原生 ES Module、浏览器 `localStorage`、Node.js 内置 `node:test`。

## Global Constraints

- 不新增第三方依赖或前端框架。
- 只在 HTTP 请求进行中或 60 秒冷却未结束时禁用“获取验证码”。
- 手机号为空或变化时不复用其他手机号的倒计时。
- 前端倒计时只表达现有后端一分钟频控，不修改后端验证码安全策略。

---

### Task 1: 可测试的验证码冷却状态

**Files:**
- Create: `js/captcha-cooldown.js`
- Create: `test/captcha-cooldown.test.js`

**Interfaces:**
- Produces: `createCaptchaCooldown(storage, now)`，返回 `start(phone)`、`remainingSeconds(phone)`、`clearExpired(phone)`。
- Consumes: `Storage` 兼容对象与可注入时钟函数。

- [x] **Step 1: Write the failing test**

```js
test("开始冷却后返回60秒，刷新后仍按同一截止时间计算", () => {
  let currentTime = 1_000;
  const storage = new MemoryStorage();
  const cooldown = createCaptchaCooldown(storage, () => currentTime);
  cooldown.start("13800138000");
  assert.equal(cooldown.remainingSeconds("13800138000"), 60);

  currentTime += 15_100;
  const restored = createCaptchaCooldown(storage, () => currentTime);
  assert.equal(restored.remainingSeconds("13800138000"), 45);
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `node --test test/captcha-cooldown.test.js`

Expected: FAIL because `js/captcha-cooldown.js` does not exist.

- [x] **Step 3: Write minimal implementation**

```js
const COOLDOWN_MS = 60_000;

export function createCaptchaCooldown(storage = globalThis.localStorage, now = Date.now) {
  const keyFor = phone => `xchat.captcha.cooldown:${phone}`;
  return {
    start(phone) { storage.setItem(keyFor(phone), String(now() + COOLDOWN_MS)); },
    remainingSeconds(phone) {
      const remainingMs = Number(storage.getItem(keyFor(phone))) - now();
      return remainingMs > 0 ? Math.ceil(remainingMs / 1_000) : 0;
    },
    clearExpired(phone) {
      if (this.remainingSeconds(phone) === 0) storage.removeItem(keyFor(phone));
    }
  };
}
```

- [x] **Step 4: Run test to verify it passes**

Run: `node --test test/captcha-cooldown.test.js`

Expected: PASS.

### Task 2: 注册页按钮倒计时

**Files:**
- Modify: `js/app.js:1-260`
- Modify: `test/captcha-cooldown.test.js`

**Interfaces:**
- Consumes: `createCaptchaCooldown`。
- Produces: 验证码发送成功后显示“NN 秒后重新获取”；到期或手机号变更后恢复“获取验证码”。

- [x] **Step 1: Add the remaining boundary test**

```js
test("不同手机号不共享冷却状态，到期后清理记录", () => {
  let currentTime = 1_000;
  const storage = new MemoryStorage();
  const cooldown = createCaptchaCooldown(storage, () => currentTime);
  cooldown.start("13800138000");
  assert.equal(cooldown.remainingSeconds("13900139000"), 0);
  currentTime += 60_000;
  cooldown.clearExpired("13800138000");
  assert.equal(storage.getItem("xchat.captcha.cooldown:13800138000"), null);
});
```

- [x] **Step 2: Run the complete cooldown test file**

Run: `node --test test/captcha-cooldown.test.js`

Expected: PASS; the second test guards the already-implemented expiry cleanup and prevents a future regression.

- [x] **Step 3: Write minimal UI integration**

```js
const captchaCooldown = createCaptchaCooldown();
let captchaCountdownTimer = null;

function renderCaptchaButton() {
  const phone = String(new FormData(byId("register-form")).get("phone") || "").trim();
  const remaining = captchaCooldown.remainingSeconds(phone);
  const button = byId("get-code-button");
  button.disabled = remaining > 0;
  button.textContent = remaining > 0 ? `${remaining} 秒后重新获取` : "获取验证码";
}
```

在发送成功后调用 `captchaCooldown.start(phone)` 并启动每秒刷新；在手机号 `input` 事件、初始化和倒计时到期时调用 `renderCaptchaButton()`。

- [x] **Step 4: Run verification**

Run: `npm test && node --check js/app.js && node --check js/captcha-cooldown.js`

Expected: 全部测试通过，两个模块语法检查退出码为 0。

- [x] **Step 5: Commit**

```powershell
git add js/captcha-cooldown.js js/app.js test/captcha-cooldown.test.js README.md docs/superpowers/plans/2026-07-22-captcha-cooldown.md
git commit -m "feat: 增加验证码重发倒计时"
```
