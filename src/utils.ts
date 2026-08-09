/** 比较后端以字符串返回的 bigint messageId，避免转 Number 丢失精度。 */
export function compareMessageId(left: string, right: string): number {
  const first = BigInt(left);
  const second = BigInt(right);
  return first < second ? -1 : first > second ? 1 : 0;
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function diffDays(iso: string): number {
  const now = new Date();
  return Math.round((startOfDay(now) - startOfDay(new Date(iso))) / 86_400_000);
}

/** 聊天消息气泡内的时间：今天显示 HH:mm。 */
export function formatTime(iso: string): string {
  const date = new Date(iso);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 会话列表里的时间：今天显示 HH:mm，昨天显示“昨天”，更早显示日期。 */
export function formatListTime(iso: string): string {
  const days = diffDays(iso);
  if (days <= 0) return formatTime(iso);
  if (days === 1) return "昨天";
  const date = new Date(iso);
  const now = new Date();
  if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日`;
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

/** 消息列表中的日期分隔标签。 */
export function dayLabel(iso: string): string {
  const days = diffDays(iso);
  if (days <= 0) return "今天";
  if (days === 1) return "昨天";
  const date = new Date(iso);
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}
