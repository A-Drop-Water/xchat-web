import test from "node:test";
import assert from "node:assert/strict";

import { createCaptchaCooldown } from "../js/captcha-cooldown.js";

class MemoryStorage {
  values = new Map();

  getItem(key) {
    return this.values.has(key) ? this.values.get(key) : null;
  }

  setItem(key, value) {
    this.values.set(key, String(value));
  }

  removeItem(key) {
    this.values.delete(key);
  }
}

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
