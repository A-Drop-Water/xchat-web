import test from "node:test";
import assert from "node:assert/strict";

import { ApiClient, ApiError } from "../js/api-client.js";

function response(body, status = 200) {
  return {
    status,
    async text() {
      return typeof body === "string" ? body : JSON.stringify(body);
    }
  };
}

test("未认证POST请求发送JSON并只返回BaseResponse数据", async () => {
  let captured;
  const client = new ApiClient({
    getBaseUrl: () => "http://localhost:8080/api",
    getAuth: () => null,
    fetchImpl: async (url, options) => {
      captured = { url, ...options };
      return response({ code: 0, data: { tokenName: "satoken" }, message: "ok" });
    }
  });

  const data = await client.post(
    "/user/login",
    { userAccount: "10000001", userPassword: "pass" },
    { auth: false }
  );

  assert.deepEqual(data, { tokenName: "satoken" });
  assert.equal(captured.url, "http://localhost:8080/api/user/login");
  assert.equal(captured.method, "POST");
  assert.equal(captured.headers["Content-Type"], "application/json");
  assert.equal(JSON.parse(captured.body).userAccount, "10000001");
  assert.equal(captured.headers.satoken, undefined);
});

test("认证请求使用登录响应返回的动态令牌名", async () => {
  let captured;
  const client = new ApiClient({
    getBaseUrl: () => "http://localhost:8080/api",
    getAuth: () => ({ tokenName: "xchat-token", tokenValue: "secret", loginId: "7" }),
    fetchImpl: async (url, options) => {
      captured = { url, ...options };
      return response({ code: 0, data: { userAccount: "10000001" }, message: "ok" });
    }
  });

  await client.get("/user/detail");

  assert.equal(captured.headers["xchat-token"], "secret");
  assert.equal(captured.headers.Authorization, undefined);
});

test("业务失败保留业务码和消息", async () => {
  const client = new ApiClient({
    getBaseUrl: () => "http://localhost:8080/api",
    getAuth: () => null,
    fetchImpl: async () => response({ code: 40000, data: null, message: "账号或者密码错误" })
  });

  await assert.rejects(
    () => client.post("/user/login", {}, { auth: false }),
    error => error instanceof ApiError
      && error.code === 40000
      && error.message === "账号或者密码错误"
  );
});

test("登录态失效时通知应用并抛出40100", async () => {
  let unauthorizedCount = 0;
  const client = new ApiClient({
    getBaseUrl: () => "http://localhost:8080/api",
    getAuth: () => ({ tokenName: "satoken", tokenValue: "secret", loginId: "7" }),
    fetchImpl: async () => response({ code: 40100, data: null, message: "未登录" }),
    onUnauthorized: () => {
      unauthorizedCount += 1;
    }
  });

  await assert.rejects(() => client.get("/user/detail"), error => error.code === 40100);
  assert.equal(unauthorizedCount, 1);
});

test("非JSON响应作为HTTP协议错误处理", async () => {
  const client = new ApiClient({
    getBaseUrl: () => "http://localhost:8080/api",
    getAuth: () => null,
    fetchImpl: async () => response("<html>gateway error</html>", 502)
  });

  await assert.rejects(
    () => client.get("/user/detail", { auth: false }),
    error => error instanceof ApiError && error.status === 502 && /无法解析/.test(error.message)
  );
});
