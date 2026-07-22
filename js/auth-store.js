export const AUTH_STORAGE_KEY = "xchat.auth";

function normalizeAuth(auth) {
  const tokenName = String(auth?.tokenName ?? "").trim();
  const tokenValue = String(auth?.tokenValue ?? "").trim();
  const loginId = String(auth?.loginId ?? "").trim();
  if (!tokenName || !tokenValue || !loginId) {
    throw new TypeError("登录信息不完整");
  }
  return { tokenName, tokenValue, loginId };
}

export function createAuthStore(storage = globalThis.localStorage) {
  return {
    load() {
      const raw = storage?.getItem(AUTH_STORAGE_KEY);
      if (!raw) {
        return null;
      }
      try {
        return normalizeAuth(JSON.parse(raw));
      } catch {
        storage?.removeItem(AUTH_STORAGE_KEY);
        return null;
      }
    },

    save(auth) {
      const normalized = normalizeAuth(auth);
      storage?.setItem(AUTH_STORAGE_KEY, JSON.stringify(normalized));
      return normalized;
    },

    clear() {
      storage?.removeItem(AUTH_STORAGE_KEY);
    }
  };
}
