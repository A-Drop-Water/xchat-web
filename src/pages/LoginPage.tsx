import { FormEvent, useState } from "react";
import { api } from "../api";
import { useAuthStore } from "../store";

type Notice = { type: "error" | "success"; text: string } | null;

/** 登录 / 注册页：居中卡片式布局，注册走手机号 + 验证码流程。 */
export default function LoginPage() {
  const signIn = useAuthStore((state) => state.signIn);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [account, setAccount] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);

  const switchMode = (next: "login" | "register") => {
    setMode(next);
    setNotice(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await signIn(account.trim(), password);
    } catch (error) {
      setNotice({ type: "error", text: (error as Error).message });
      setBusy(false);
    }
  };

  const getCode = async () => {
    try {
      const value = await api<string>(`/user/phone_code?phone=${encodeURIComponent(phone)}`, "POST", undefined, false);
      setCode(value);
      setNotice({ type: "success", text: `测试验证码已填入：${value}` });
    } catch (error) {
      setNotice({ type: "error", text: (error as Error).message });
    }
  };

  const register = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const user = await api<{ userAccount: string }>("/user/register", "POST", {
        phone, userPassword: password, confirmPassword: password, checkCode: code
      }, false);
      setAccount(user.userAccount);
      setPassword("");
      switchMode("login");
      setNotice({ type: "success", text: `注册成功，系统账号为 ${user.userAccount}。请使用该账号登录。` });
    } catch (error) {
      setNotice({ type: "error", text: (error as Error).message });
    }
    setBusy(false);
  };

  return (
    <div className="login-page">
      <div className="login-blob blob-1" />
      <div className="login-blob blob-2" />
      <div className="login-card">
        <div className="login-brand">
          <span className="login-logo">X</span>
          <h1>XChat</h1>
          <p>简洁、可靠的即时通讯</p>
        </div>
        <div className="login-tabs">
          <button type="button" className={mode === "login" ? "active" : ""} onClick={() => switchMode("login")}>登录</button>
          <button type="button" className={mode === "register" ? "active" : ""} onClick={() => switchMode("register")}>注册</button>
        </div>
        {mode === "login" ? (
          <form className="login-form" onSubmit={submit}>
            <label>
              <span>系统账号</span>
              <input value={account} onChange={(e) => setAccount(e.target.value)} placeholder="输入系统账号" required />
            </label>
            <label>
              <span>密码</span>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="输入密码" required />
            </label>
            <button className="primary-btn" disabled={busy}>{busy ? "登录中…" : "登 录"}</button>
          </form>
        ) : (
          <form className="login-form" onSubmit={register}>
            <label>
              <span>手机号</span>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="numeric" maxLength={11} placeholder="输入手机号" required />
            </label>
            <label>
              <span>密码</span>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="设置登录密码" required />
            </label>
            <div className="code-row">
              <label>
                <span>验证码</span>
                <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="输入验证码" required />
              </label>
              <button type="button" className="ghost-btn" onClick={() => void getCode()}>获取验证码</button>
            </div>
            <button className="primary-btn" disabled={busy}>{busy ? "注册中…" : "注 册"}</button>
          </form>
        )}
        {notice && <p className={`login-notice ${notice.type}`}>{notice.text}</p>}
      </div>
    </div>
  );
}
