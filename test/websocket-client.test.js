import test from "node:test";
import assert from "node:assert/strict";

import { ConnectionStatus } from "../js/connection-state.js";
import { WebSocketClient } from "../js/websocket-client.js";

class FakeWebSocket {
  static instances = [];

  constructor(url) {
    this.url = url;
    this.readyState = 0;
    FakeWebSocket.instances.push(this);
  }

  emitOpen() {
    this.readyState = 1;
    this.onopen?.({});
  }

  emitMessage(payload) {
    this.onmessage?.({ data: typeof payload === "string" ? payload : JSON.stringify(payload) });
  }

  emitError() {
    this.onerror?.({});
  }

  emitClose(code, reason) {
    this.readyState = 3;
    this.onclose?.({ code, reason, wasClean: code !== 1006 });
  }

  close(code, reason) {
    this.closedWith = { code, reason };
    this.emitClose(code, reason);
  }
}

function setup() {
  FakeWebSocket.instances = [];
  let ticketNumber = 0;
  const calls = [];
  const apiClient = {
    async post(path, body) {
      ticketNumber += 1;
      calls.push({ path, body });
      return {
        wsUrl: "ws://localhost:8090/ws",
        ticket: `ticket ${ticketNumber}`,
        expiresAt: Date.now() + 30_000
      };
    }
  };
  const timers = [];
  const snapshots = [];
  const client = new WebSocketClient({
    apiClient,
    WebSocketImpl: FakeWebSocket,
    setTimeoutImpl(callback, delay) {
      const timer = { callback, delay, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimeoutImpl(timer) {
      if (timer) {
        timer.cleared = true;
      }
    },
    onChange(snapshot) {
      snapshots.push(snapshot);
    }
  });
  return { client, calls, timers, snapshots };
}

test("每次手动连接都申请新ticket并正确编码到URL", async () => {
  const { client, calls } = setup();

  await client.connect();
  const firstSocket = FakeWebSocket.instances.at(-1);
  firstSocket.emitOpen();
  firstSocket.emitMessage({ type: "CONNECTED", connectionId: "connection-a" });
  client.disconnect();
  await client.connect();
  const secondSocket = FakeWebSocket.instances.at(-1);

  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], {
    path: "/ws/connection-info",
    body: { clientType: "WEB" }
  });
  assert.match(firstSocket.url, /ticket=ticket(?:\+|%20)1/);
  assert.match(secondSocket.url, /ticket=ticket(?:\+|%20)2/);
});

test("WebSocket open不等于业务连接成功", async () => {
  const { client } = setup();

  await client.connect();
  const socket = FakeWebSocket.instances[0];
  socket.emitOpen();

  assert.equal(client.snapshot().status, ConnectionStatus.CONNECTING);

  socket.emitMessage({ type: "CONNECTED", connectionId: "connection-a" });

  assert.equal(client.snapshot().status, ConnectionStatus.CONNECTED);
  assert.equal(client.snapshot().connectionId, "connection-a");
});

test("被替换连接关闭后不产生隐式重连", async () => {
  const { client, calls, timers } = setup();

  await client.connect();
  const socket = FakeWebSocket.instances[0];
  socket.emitOpen();
  socket.emitMessage({ type: "CONNECTED", connectionId: "connection-a" });
  socket.emitMessage({ type: "KICKED", reason: "REPLACED" });
  socket.emitClose(4001, "REPLACED");

  assert.equal(client.snapshot().status, ConnectionStatus.REPLACED);
  assert.equal(client.snapshot().allowAutomaticReconnect, false);
  assert.equal(calls.length, 1);
  assert.equal(FakeWebSocket.instances.length, 1);
  assert.ok(timers.every(timer => timer.cleared));
});

test("主动断开使用客户端关闭码且不再申请ticket", async () => {
  const { client, calls } = setup();
  await client.connect();
  const socket = FakeWebSocket.instances[0];

  client.disconnect();

  assert.deepEqual(socket.closedWith, { code: 1000, reason: "CLIENT_DISCONNECT" });
  assert.equal(client.snapshot().status, ConnectionStatus.MANUAL_DISCONNECTED);
  assert.equal(calls.length, 1);
});

test("十秒内没有CONNECTED时关闭无效连接", async () => {
  const { client, timers } = setup();
  await client.connect();
  const socket = FakeWebSocket.instances[0];
  socket.emitOpen();

  assert.equal(timers[0].delay, 10_000);
  timers[0].callback();

  assert.deepEqual(socket.closedWith, { code: 4000, reason: "CONNECTED_TIMEOUT" });
  assert.equal(client.snapshot().status, ConnectionStatus.FAILED);
  assert.match(client.snapshot().lastError, /10 秒/);
});

test("格式错误和未知控制消息只记录诊断而不破坏连接", async () => {
  const { client } = setup();
  await client.connect();
  const socket = FakeWebSocket.instances[0];
  socket.emitOpen();

  socket.emitMessage("not-json");
  socket.emitMessage({ type: "FUTURE_EVENT", tokenValue: "should-not-log" });

  assert.equal(client.snapshot().status, ConnectionStatus.CONNECTING);
  const logs = JSON.stringify(client.snapshot().logs);
  assert.match(logs, /协议消息不是合法 JSON|未知控制消息/);
  assert.doesNotMatch(logs, /should-not-log/);
});
