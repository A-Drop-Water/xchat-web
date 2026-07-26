export class ApiError extends Error {
  constructor(message, { code = null, status = null, cause = null } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export class ApiClient {
  constructor({
    getBaseUrl,
    getAuth,
    fetchImpl = globalThis.fetch?.bind(globalThis),
    onUnauthorized = () => {}
  }) {
    if (typeof getBaseUrl !== "function" || typeof getAuth !== "function") {
      throw new TypeError("ApiClient 缺少地址或登录态读取函数");
    }
    if (typeof fetchImpl !== "function") {
      throw new TypeError("当前环境不支持 fetch");
    }
    this.getBaseUrl = getBaseUrl;
    this.getAuth = getAuth;
    this.fetchImpl = fetchImpl;
    this.onUnauthorized = onUnauthorized;
  }

  get(path, options = {}) {
    return this.request(path, { ...options, method: "GET" });
  }

  post(path, body, options = {}) {
    return this.request(path, { ...options, method: "POST", body });
  }

  put(path, body, options = {}) {
    return this.request(path, { ...options, method: "PUT", body });
  }

  delete(path, options = {}) {
    return this.request(path, { ...options, method: "DELETE" });
  }

  async request(path, { method = "GET", body, auth = true } = {}) {
    const headers = { Accept: "application/json" };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    if (auth) {
      const login = this.getAuth();
      if (!login?.tokenName || !login?.tokenValue) {
        this.onUnauthorized();
        throw new ApiError("登录状态不存在", { code: 40100 });
      }
      // 请求头名称来自登录响应，避免把 Sa-Token 的可配置 tokenName 写死。
      headers[login.tokenName] = login.tokenValue;
    }

    const baseUrl = String(this.getBaseUrl()).replace(/\/+$/, "");
    const requestPath = String(path).startsWith("/") ? path : `/${path}`;
    let response;
    try {
      response = await this.fetchImpl(`${baseUrl}${requestPath}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body)
      });
    } catch (error) {
      throw new ApiError("无法连接后端服务", { cause: error });
    }

    const text = await response.text();
    let payload;
    try {
      payload = JSON.parse(text);
    } catch (error) {
      throw new ApiError("后端响应无法解析为 JSON", {
        status: response.status,
        cause: error
      });
    }

    if (typeof payload?.code !== "number") {
      throw new ApiError("后端响应缺少业务状态码", { status: response.status });
    }
    if (payload.code === 0) {
      return payload.data;
    }
    if (payload.code === 40100) {
      this.onUnauthorized();
    }
    throw new ApiError(payload.message || "请求失败", {
      code: payload.code,
      status: response.status
    });
  }
}
