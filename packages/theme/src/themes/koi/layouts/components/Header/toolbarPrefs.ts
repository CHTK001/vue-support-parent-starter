/**
 * 顶栏 / 布局开关的「用户偏好」层
 *
 * <p>与天气同一套双开关口径：</p>
 * <ul>
 *   <li>部署侧 yaml 的 {@code other.toolbar.<key>} 是 master：写 false 时该条目
 *       直接不渲染，主题配置抽屉里也不再出现这一行开关（没部署的功能不该让用户拨）；</li>
 *   <li>用户偏好只决定「我自己看不看」，存框架 storage（加密并按账号隔离），
 *       刷新 / 重登保持，不影响其他账号。</li>
 * </ul>
 *
 * <p>没设过偏好的用户默认显示，与改造前逐字一致。</p>
 */
import { reactive } from "vue";
import { getConfig } from "@repo/config";
import { getFrameworkStorage, getUserInfo } from "@repo/utils";
import { HEADER_FLAG_KEYS } from "./components/headerKeys";

/** 本地偏好键（版本化，改结构时换 v2 自动回落默认） */
const KEY = "koi:toolbar:prefs:v1";
const TOOLBAR_PREF_KEYS = new Set<string>([
  ...HEADER_FLAG_KEYS,
  "timer",
  "breadcrumb",
  "breadcrumbDropdown",
  "breadcrumbIcon",
  "tabIcon",
  "logo",
  "quickNoteConfirm",
  "quickNoteHoverPeek",
]);

function normalizePrefs(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, boolean> = {};
  for (const [key, enabled] of Object.entries(value)) {
    if (TOOLBAR_PREF_KEYS.has(key) && typeof enabled === "boolean") out[key] = enabled;
  }
  return out;
}

function currentUserId(): string {
  const info = getUserInfo<{ userId?: string | number; sysUserId?: string | number }>();
  const id = info?.userId ?? info?.sysUserId;
  return id === undefined || id === null || id === "" ? "anonymous" : String(id);
}

function readPrefs(userId: string): Record<string, boolean> {
  if (typeof window === "undefined") return {};
  try {
    const parsed = getFrameworkStorage().get<unknown>(KEY);
    // Only migrate the old shared value while anonymous; a signed-in account must never
    // inherit another account's unscoped preference.
    const legacy = userId === "anonymous" ? window.localStorage?.getItem(KEY) : null;
    const oldValue = legacy ? JSON.parse(legacy) : undefined;
    const value = parsed ?? oldValue;
    return normalizePrefs(value);
  } catch {
    return {};
  }
}

/** 用户偏好（响应式）：true = 用户要显示 */
let loadedUserId = "";
export const toolbarPrefs = reactive<Record<string, boolean>>({});

function syncCurrentUser(): string {
  const userId = currentUserId();
  if (userId === loadedUserId) return userId;
  loadedUserId = userId;
  Object.keys(toolbarPrefs).forEach((key) => delete toolbarPrefs[key]);
  Object.assign(toolbarPrefs, readPrefs(userId));
  return userId;
}

function persist(): void {
  if (typeof window === "undefined") return;
  try {
    getFrameworkStorage().set(KEY, { ...toolbarPrefs });
  } catch {
    /* 存不下不影响本次会话 */
  }
}

/**
 * 部署侧是否提供了这个开关
 *
 * @param key 开关键（toolbar.<key>）
 * @returns yaml 里不是显式 false 时为 true
 */
export function isToolbarDeployed(key: string): boolean {
  const toolbar = getConfig()?.other?.toolbar as unknown as Record<string, unknown> | undefined;
  const value = toolbar?.[key];
  if (value === false) return false;
  // 兼容能力开关写法 `{ enable: false }`（如 announcement）
  if (value && typeof value === "object" && (value as { enable?: unknown }).enable === false) {
    return false;
  }
  return true;
}

/**
 * 用户自己的选择
 *
 * @param key 开关键
 * @returns 没设过时默认 true（显示）
 */
export function isToolbarUserEnabled(key: string): boolean {
  syncCurrentUser();
  return toolbarPrefs[key] ?? true;
}

/** 当前账号的可同步偏好快照。 */
export function getToolbarPrefsSnapshot(): Record<string, boolean> {
  syncCurrentUser();
  return normalizePrefs(toolbarPrefs);
}

/**
 * 最终是否显示：部署侧开放且用户没关
 *
 * @param key 开关键
 * @returns 是否渲染
 */
export function isToolbarVisible(key: string): boolean {
  return isToolbarDeployed(key) && isToolbarUserEnabled(key);
}

/**
 * 写入用户偏好
 *
 * @param key   开关键
 * @param value 是否显示
 */
export function setToolbarUserPref(key: string, value: boolean): void {
  if (!TOOLBAR_PREF_KEYS.has(key)) return;
  syncCurrentUser();
  toolbarPrefs[key] = value;
  persist();
}
