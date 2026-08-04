import { useState, type ReactNode } from "react";

interface IconProps {
  size?: number;
}

function svgProps(size: number) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const
  };
}

function wrap({ size = 20 }: IconProps, children: ReactNode) {
  return <svg {...svgProps(size)}>{children}</svg>;
}

/** 消息气泡图标（左侧导航“消息”）。 */
export function IconChat(props: IconProps) {
  return wrap(props, (
    <>
      <path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20l1.1-5.4A8.5 8.5 0 1 1 21 11.5Z" />
      <circle cx="8.5" cy="11.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="11.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="11.5" r="1" fill="currentColor" stroke="none" />
    </>
  ));
}

/** 双人图标（左侧导航“联系人”）。 */
export function IconContacts(props: IconProps) {
  return wrap(props, (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8" />
      <path d="M17.5 14.2a6.5 6.5 0 0 1 4 5.8" />
    </>
  ));
}

/** 退出登录图标。 */
export function IconLogout(props: IconProps) {
  return wrap(props, (
    <>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="M16 17l5-5-5-5" />
      <path d="M21 12H9" />
    </>
  ));
}

/** 图片图标（输入工具栏）。 */
export function IconImage(props: IconProps) {
  return wrap(props, (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M3 17l5-5 4 4 3-3 6 6" />
    </>
  ));
}

/** 视频图标（输入工具栏）。 */
export function IconVideo(props: IconProps) {
  return wrap(props, (
    <>
      <rect x="2.5" y="6" width="13" height="12" rx="3" />
      <path d="M15.5 10.5l6-3.5v10l-6-3.5" />
    </>
  ));
}

/** 文件图标（输入工具栏与文件卡片）。 */
export function IconFile(props: IconProps) {
  return wrap(props, (
    <>
      <path d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v5h5" />
      <path d="M9 13h6M9 17h6" />
    </>
  ));
}

/** 发送图标（输入区按钮）。 */
export function IconSend(props: IconProps) {
  return wrap(props, (
    <>
      <path d="M22 2 11 13" />
      <path d="M22 2 15 22l-4-9-9-4Z" />
    </>
  ));
}

const AVATAR_COLORS = ["#12b7f5", "#34c38f", "#f0a030", "#8f6fe8", "#e85c8f", "#2f9dfa", "#17b6a6", "#e08b4f"];

/**
 * 圆形头像：传了 src 时优先展示图片，加载失败自动回退为文字头像；
 * 无 src 时取用户名首字符，背景色按用户 ID 稳定分配。
 */
export function Avatar({ name, id, size = 40, src }: { name: string; id?: number | string; size?: number; src?: string }) {
  const [broken, setBroken] = useState(false);
  const seed = typeof id === "number" ? id : [...name].reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const color = AVATAR_COLORS[Math.abs(seed) % AVATAR_COLORS.length];
  const letter = (name.trim().charAt(0) || "?").toUpperCase();
  if (src && !broken) {
    return (
      <span className="avatar avatar-img" style={{ width: size, height: size, background: color }} title={name}>
        <img src={src} alt={name} onError={() => setBroken(true)} />
      </span>
    );
  }
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.42), background: color }} title={name}>
      {letter}
    </span>
  );
}
