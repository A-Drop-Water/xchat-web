import test from "node:test";
import assert from "node:assert/strict";

import { createAuthStore } from "../js/auth-store.js";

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

test("保存并读取登录响应中的动态令牌信息", () => {
  const authStore = createAuthStore(new MemoryStorage());

  authStore.save({ tokenName: "satoken", tokenValue: "secret", loginId: 7 });

  assert.deepEqual(authStore.load(), {
    tokenName: "satoken",
    tokenValue: "secret",
    loginId: "7"
  });
});

test("清理登录态后其它标签页不能再读取", () => {
  const storage = new MemoryStorage();
  const firstTab = createAuthStore(storage);
  const secondTab = createAuthStore(storage);
  firstTab.save({ tokenName: "satoken", tokenValue: "secret", loginId: "9" });

  secondTab.clear();

  assert.equal(firstTab.load(), null);
});

test("损坏或字段不完整的登录态不会继续使用", () => {
  const storage = new MemoryStorage();
  storage.setItem("xchat.auth", "not-json");
  const authStore = createAuthStore(storage);

  assert.equal(authStore.load(), null);
  assert.throws(
    () => authStore.save({ tokenName: "satoken", tokenValue: "", loginId: 1 }),
    /登录信息不完整/
  );
});
