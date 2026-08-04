import { create } from "zustand";
import { api, clearAuth, saveAuth } from "./api";
import type { LoginInfo, User } from "./types";

interface AuthState { login: LoginInfo | null; user: User | null; restore: () => Promise<void>; signIn: (account: string, password: string) => Promise<void>; signOut: () => void; updateUser: (partial: Partial<User>) => void }

export const useAuthStore = create<AuthState>((set) => ({
  login: null,
  user: null,
  async restore() {
    try {
      const raw = localStorage.getItem("xchat.auth");
      if (!raw) return;
      const login = JSON.parse(raw) as LoginInfo;
      const user = await api<User>("/user/detail");
      set({ login, user });
    } catch { clearAuth(); set({ login: null, user: null }); }
  },
  async signIn(account, password) {
    const login = await api<LoginInfo>("/user/login", "POST", { userAccount: account, userPassword: password }, false);
    saveAuth(login);
    const user = await api<User>("/user/detail");
    set({ login, user });
  },
  signOut() { clearAuth(); set({ login: null, user: null }); },
  updateUser(partial) { set((state) => ({ user: state.user ? { ...state.user, ...partial } : state.user })); }
}));
