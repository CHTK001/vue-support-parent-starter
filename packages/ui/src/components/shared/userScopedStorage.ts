/**
 * userScopedStorage —— packages/ui 组件用户级本地持久化（统一入口）
 *
 * <p>组件的「按 id 持久化」（列布局、分栏宽度、页签、弹窗尺寸、历史记录等）一律经由本模块读写
 * localStorage，键自动补上当前登录用户 id 前缀：<code>u:&lt;userId&gt;:&lt;rawKey&gt;</code>，
 * 同一浏览器多账号互不串配置；退出登录时由 @repo/utils 的 clearAllAuthData() 统一删除该用户的全部键。</p>
 *
 * <p>不要在本包组件里直接调用 localStorage，统一走 userLocalStorage。</p>
 */
import { userScopedKey } from "@repo/utils";

function safeLocal(): Storage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** 用户级 localStorage 适配器（接口与 Storage 的 getItem/setItem/removeItem 一致） */
export const userLocalStorage = {
  getItem(rawKey: string): string | null {
    const store = safeLocal();
    if (!store) return null;
    try {
      return store.getItem(userScopedKey(rawKey));
    } catch {
      return null;
    }
  },
  setItem(rawKey: string, value: string): void {
    const store = safeLocal();
    if (!store) return;
    try {
      store.setItem(userScopedKey(rawKey), value);
    } catch {
      /* 配额 / 隐私模式：不影响功能 */
    }
  },
  removeItem(rawKey: string): void {
    const store = safeLocal();
    if (!store) return;
    try {
      store.removeItem(userScopedKey(rawKey));
    } catch {
      /* ignore */
    }
  },
};

/** 把原始键转为用户级实际键（少数需要自行拼接原始存储的场景使用） */
export function userStorageKey(rawKey: string): string {
  return userScopedKey(rawKey);
}
