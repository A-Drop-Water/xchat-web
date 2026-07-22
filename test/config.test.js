import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_API_BASE_URL,
  getApiBaseUrl,
  saveApiBaseUrl
} from "../js/config.js";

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

test("未配置时使用本地后端默认地址", () => {
  assert.equal(getApiBaseUrl(new MemoryStorage()), DEFAULT_API_BASE_URL);
  assert.equal(DEFAULT_API_BASE_URL, "http://localhost:8080/api");
});

test("保存API地址时去除空白和末尾斜杠", () => {
  const storage = new MemoryStorage();

  const saved = saveApiBaseUrl(" http://127.0.0.1:8080/api/ ", storage);

  assert.equal(saved, "http://127.0.0.1:8080/api");
  assert.equal(getApiBaseUrl(storage), saved);
});

test("拒绝非HTTP协议和空地址", () => {
  const storage = new MemoryStorage();

  assert.throws(() => saveApiBaseUrl("", storage), /API 地址不能为空/);
  assert.throws(() => saveApiBaseUrl("file:///api", storage), /HTTP/);
});
