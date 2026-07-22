import test from "node:test";
import assert from "node:assert/strict";

import {
  ConnectionStatus,
  createInitialConnectionState,
  transitionConnectionState
} from "../js/connection-state.js";

test("只有收到CONNECTED控制消息后才进入已连接状态", () => {
  let state = createInitialConnectionState();
  state = transitionConnectionState(state, { type: "REQUEST_INFO", at: "10:00:00" });
  state = transitionConnectionState(state, {
    type: "CONNECTING",
    wsUrl: "ws://localhost:8090/ws",
    at: "10:00:01"
  });
  state = transitionConnectionState(state, { type: "SOCKET_OPEN", at: "10:00:02" });

  assert.equal(state.status, ConnectionStatus.CONNECTING);

  state = transitionConnectionState(state, {
    type: "CONNECTED",
    connectionId: "connection-b",
    at: "10:00:03"
  });

  assert.equal(state.status, ConnectionStatus.CONNECTED);
  assert.equal(state.connectionId, "connection-b");
});

test("REPLACED关闭后保持被替换状态且禁止自动重连", () => {
  let state = createInitialConnectionState();
  state = transitionConnectionState(state, {
    type: "CONNECTED",
    connectionId: "connection-a"
  });
  state = transitionConnectionState(state, { type: "KICKED", reason: "REPLACED" });
  state = transitionConnectionState(state, {
    type: "CLOSED",
    code: 4001,
    reason: "REPLACED"
  });

  assert.equal(state.status, ConnectionStatus.REPLACED);
  assert.equal(state.closeCode, 4001);
  assert.equal(state.closeReason, "REPLACED");
  assert.equal(state.allowAutomaticReconnect, false);
});

test("主动断开与服务端异常关闭使用不同状态", () => {
  const manual = transitionConnectionState(createInitialConnectionState(), {
    type: "MANUAL_DISCONNECT"
  });
  const unavailable = transitionConnectionState(createInitialConnectionState(), {
    type: "CLOSED",
    code: 4004,
    reason: "REDIS_UNAVAILABLE"
  });

  assert.equal(manual.status, ConnectionStatus.MANUAL_DISCONNECTED);
  assert.equal(unavailable.status, ConnectionStatus.FAILED);
  assert.match(unavailable.lastError, /REDIS_UNAVAILABLE/);
});

test("事件日志不会保存token或ticket敏感字段", () => {
  const state = transitionConnectionState(createInitialConnectionState(), {
    type: "DIAGNOSTIC",
    message: "申请连接信息成功",
    details: {
      wsUrl: "ws://localhost:8090/ws",
      ticket: "ticket-secret",
      tokenValue: "token-secret"
    },
    at: "10:00:00"
  });
  const serialized = JSON.stringify(state.logs);

  assert.match(serialized, /ws:\/\/localhost:8090\/ws/);
  assert.doesNotMatch(serialized, /ticket-secret|token-secret|tokenValue|ticket/);
});
