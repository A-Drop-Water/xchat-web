const COOLDOWN_MS = 60_000;
const STORAGE_KEY_PREFIX = "xchat.captcha.cooldown:";

/**
 * 管理单个手机号获取验证码后的本地倒计时。
 *
 * 后端验证码服务会按手机号限制一分钟内只能获取一次。页面将后端首次成功后的
 * 冷却截止时间保存在 localStorage，使刷新页面不会造成按钮状态与后端频控不一致。
 *
 * @param {Storage} storage 浏览器本地存储或测试替身
 * @param {() => number} now 返回当前毫秒时间戳的时钟函数
 * @returns {{start(phone: string): void, remainingSeconds(phone: string): number, clearExpired(phone: string): void}}
 */
export function createCaptchaCooldown(storage = globalThis.localStorage, now = Date.now) {
  const keyFor = phone => `${STORAGE_KEY_PREFIX}${phone}`;

  return {
    start(phone) {
      storage.setItem(keyFor(phone), String(now() + COOLDOWN_MS));
    },

    remainingSeconds(phone) {
      const expiresAt = Number(storage.getItem(keyFor(phone)));
      const remainingMs = expiresAt - now();
      return remainingMs > 0 ? Math.ceil(remainingMs / 1_000) : 0;
    },

    clearExpired(phone) {
      if (this.remainingSeconds(phone) === 0) {
        storage.removeItem(keyFor(phone));
      }
    }
  };
}
