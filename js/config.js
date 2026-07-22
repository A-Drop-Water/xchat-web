export const DEFAULT_API_BASE_URL = "http://localhost:8080/api";
export const API_BASE_STORAGE_KEY = "xchat.apiBaseUrl";

function normalizeApiBaseUrl(value) {
  const text = String(value ?? "").trim();
  if (!text) {
    throw new TypeError("API 地址不能为空");
  }

  let url;
  try {
    url = new URL(text);
  } catch (error) {
    throw new TypeError("API 地址格式不正确", { cause: error });
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new TypeError("API 地址必须使用 HTTP 或 HTTPS");
  }
  if (url.search || url.hash) {
    throw new TypeError("API 地址不能包含查询参数或片段");
  }
  return url.toString().replace(/\/+$/, "");
}

export function getApiBaseUrl(storage = globalThis.localStorage) {
  const saved = storage?.getItem(API_BASE_STORAGE_KEY);
  if (!saved) {
    return DEFAULT_API_BASE_URL;
  }
  try {
    return normalizeApiBaseUrl(saved);
  } catch {
    storage?.removeItem(API_BASE_STORAGE_KEY);
    return DEFAULT_API_BASE_URL;
  }
}

export function saveApiBaseUrl(value, storage = globalThis.localStorage) {
  const normalized = normalizeApiBaseUrl(value);
  storage?.setItem(API_BASE_STORAGE_KEY, normalized);
  return normalized;
}
