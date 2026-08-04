import type { LoginInfo } from "./types";

const AUTH_KEY = "xchat.auth";
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "/api";

export class ApiError extends Error {}

function auth(): LoginInfo | null {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY) || "null") as LoginInfo | null; } catch { return null; }
}

export function saveAuth(value: LoginInfo) { localStorage.setItem(AUTH_KEY, JSON.stringify(value)); }
export function clearAuth() { localStorage.removeItem(AUTH_KEY); }

export async function api<T>(path: string, method = "GET", body?: unknown, useAuth = true): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (useAuth) {
    const login = auth();
    if (!login?.tokenName || !login.tokenValue) throw new ApiError("登录状态不存在，请重新登录。");
    headers[login.tokenName] = login.tokenValue;
  }
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new ApiError("无法连接后端服务。"); }
  const payload = await response.json().catch(() => { throw new ApiError("后端响应不是 JSON。"); });
  if (payload?.code === 0) return payload.data as T;
  if (payload?.code === 40100) clearAuth();
  throw new ApiError(payload?.message || "请求失败。");
}

/** 文件直传对象存储，不携带后端登录凭证；请求头必须与预签名时完全一致。 */
export function uploadObject(
  uploadUrl: string,
  method: string,
  headers: Record<string, string>,
  file: File,
  onProgress: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(method, uploadUrl);
    Object.entries(headers).forEach(([name, value]) => request.setRequestHeader(name, value));
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round(event.loaded * 100 / event.total));
    };
    request.onerror = () => reject(new ApiError("文件上传失败，请检查 MinIO 和跨域配置。"));
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) resolve();
      else reject(new ApiError(`文件上传失败（HTTP ${request.status} ${request.statusText || "未知状态"}）。请检查 MinIO 的 CORS、预签名地址和服务日志。`));
    };
    request.send(file);
  });
}
