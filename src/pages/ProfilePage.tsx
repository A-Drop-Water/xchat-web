import { FormEvent, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuthStore } from "../store";
import type { User } from "../types";
import { Avatar } from "../components/icons";

type Notice = { type: "error" | "success"; text: string } | null;

/** 个人资料编辑页：修改昵称、个性签名与头像链接，点击左侧导航栏头像进入。 */
export default function ProfilePage() {
  const { user, updateUser } = useAuthStore();
  const navigate = useNavigate();
  const [userName, setUserName] = useState(user?.userName || "");
  const [userProfile, setUserProfile] = useState(user?.userProfile || "");
  const [userAvatar, setUserAvatar] = useState(user?.userAvatar || "");
  const [notice, setNotice] = useState<Notice>(null);
  const [saving, setSaving] = useState(false);

  // 刷新页面后详情恢复时，把表单同步为最新资料。
  useEffect(() => {
    setUserName(user?.userName || "");
    setUserProfile(user?.userProfile || "");
    setUserAvatar(user?.userAvatar || "");
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!userName.trim()) {
      setNotice({ type: "error", text: "昵称不能为空" });
      return;
    }
    setSaving(true);
    try {
      const updated = await api<User>("/user/update", "PUT", {
        userName: userName.trim(),
        userProfile: userProfile.trim(),
        userAvatar: userAvatar.trim()
      });
      updateUser({ userName: updated.userName, userProfile: updated.userProfile, userAvatar: updated.userAvatar });
      setNotice({ type: "success", text: "资料已保存" });
    } catch (error) {
      setNotice({ type: "error", text: (error as Error).message });
    } finally {
      setSaving(false);
    }
  };

  if (!user) return null;

  return (
    <div className="login-page profile-page">
      <div className="login-blob blob-1" />
      <div className="login-blob blob-2" />
      <div className="login-card profile-card">
        <button type="button" className="profile-back" onClick={() => navigate("/")}>← 返回聊天</button>
        <div className="profile-avatar">
          <Avatar name={userName || "我"} id={user.id} size={84} src={userAvatar || undefined} />
        </div>
        <h1>个人资料</h1>
        <form className="login-form" onSubmit={save}>
          <label>
            <span>昵称</span>
            <input value={userName} onChange={(e) => setUserName(e.target.value)} maxLength={64} placeholder="输入昵称" required />
          </label>
          <label>
            <span>个性签名</span>
            <textarea value={userProfile} onChange={(e) => setUserProfile(e.target.value)} maxLength={512} rows={3} placeholder="介绍一下自己（可留空）" />
          </label>
          <label>
            <span>头像链接</span>
            <input value={userAvatar} onChange={(e) => setUserAvatar(e.target.value)} maxLength={1024} placeholder="http(s):// 头像图片地址（可留空）" />
          </label>
          <div className="profile-readonly">
            <div><span>系统账号</span><strong>{user.userAccount || "-"}</strong></div>
            <div><span>手机号</span><strong>{user.phone || "-"}</strong></div>
          </div>
          <button className="primary-btn" disabled={saving}>{saving ? "保存中…" : "保存资料"}</button>
        </form>
        {notice && <p className={`login-notice ${notice.type}`}>{notice.text}</p>}
      </div>
    </div>
  );
}
