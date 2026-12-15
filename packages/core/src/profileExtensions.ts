/**
 * 个人中心扩展注册表（个人入口菜单 + 个人中心页签）
 *
 * <p>「顶部个人入口」与「个人中心页签」是框架统一能力，但具体业务入口
 * （如签到、打卡）属于各页面包。分工固定为：</p>
 * <ul>
 *   <li><b>core</b>：只持有注册表与类型契约，不依赖任何页面包，也不渲染 UI；</li>
 *   <li><b>theme（koi）</b>：只消费注册表并渲染——顶栏 ReUser 的账户菜单渲染
 *       {@link ProfileMenuExtension}，个人中心 mine 页渲染
 *       {@link ProfileTabExtension}；</li>
 *   <li><b>pages/*</b>：安装（包入口被 import）时调用
 *       {@link registerProfileMenuExtensions} / {@link registerProfileTabExtensions}
 *       埋点登记自己的入口与页签，不需要改顶栏模板、也不需要改个人中心页。</li>
 * </ul>
 *
 * <p>登记语义：按 `id` upsert，同一 id 重复登记（例如 HMR 重装）只更新不叠加；
 * 列表按 `order` 升序、同 order 按登记先后渲染。未登记的应用行为与改造前完全一致
 * （菜单里没有「快捷入口」段、个人中心没有扩展页签）。</p>
 */
import { computed, ref, type Component, type ComputedRef } from "vue";
import { log } from "@repo/utils";

/** 个人入口菜单的跳转目标 */
export type ProfileMenuTarget =
  /** 打开个人中心并激活指定扩展页签（tabId 与页签注册的 id 对应） */
  | { type: "tab"; tabId: string; query?: Record<string, string> }
  /** 跳转任意应用内路由 */
  | { type: "route"; path: string; query?: Record<string, string> };

/**
 * 个人扩展可见性上下文（由主题层组装，core 不依赖 pinia store）。
 *
 * <p>页面包声明权限谓词时只读这份上下文，不需要 import 主题或 store。
 * `permissions` 为当前用户的按钮权限/权限码集合，`roles` 为角色集合；
 * 两者为空表示当前宿主未下发对应权限（谓词应据此决定显隐）。</p>
 */
export interface ProfileVisibilityContext {
  /** 当前用户权限码集合（userStore.perms / authStore.buttonList） */
  permissions: readonly string[];
  /** 当前用户角色集合 */
  roles: readonly string[];
  /** 是否已登录 */
  loggedIn: boolean;
}

/** 可见性谓词：返回 false 时该菜单/页签不渲染 */
export type ProfileVisiblePredicate = (ctx: ProfileVisibilityContext) => boolean;

/**
 * 角标值：静态值、函数、ref/computed 三种形态。
 *
 * <p>函数与 ref 在主题渲染时求值；函数抛错时降级为不显示角标，不阻断菜单渲染。</p>
 */
export type ProfileBadgeValue =
  | string
  | number
  | (() => string | number | null | undefined)
  | { value: string | number | null | undefined };

/** 角标语义色调：neutral=灰底计数（默认）/ urgent=紧急 / warning=提醒 / ok=正常 */
export type ProfileBadgeTone = "neutral" | "urgent" | "warning" | "ok";

/** 顶部个人入口菜单里登记的一条快捷入口 */
export interface ProfileMenuExtension {
  /** 稳定标识（同 id 重复登记为更新） */
  id: string;
  /** 显示文案 */
  label: string;
  /** 图标组件（如 Element Plus 图标组件对象）；不填则只显示文案 */
  icon?: Component | string;
  /** 排序（小在前），同值按登记先后 */
  order?: number;
  /** 可选角标（如待办数，支持函数/ref 实时求值），不填不显示 */
  badge?: ProfileBadgeValue;
  /** 角标语义色调，缺省 neutral */
  badgeTone?: ProfileBadgeTone;
  /** 来源包标识（批量注销用，如 "signin"）；不填时回落 id */
  source?: string;
  /** 悬浮提示文案；不填不显示 tooltip */
  tip?: string;
  /** 目标：tab 型与页签注册对应；route 型为应用内任意路由 */
  target: ProfileMenuTarget;
  /** 是否启用，false 时快捷段不渲染该条 */
  enabled?: boolean;
  /** 权限可见性谓词；返回 false 时不渲染（主题层按当前用户权限求值） */
  visible?: ProfileVisiblePredicate;
}

/** 个人中心页里登记的一个扩展页签 */
export interface ProfileTabExtension {
  /** 稳定标识，必须与菜单目标 `tabId` 对应 */
  id: string;
  /** 页签标题（快捷入口跳转过来时按 id 定位） */
  label: string;
  /** 页签图标组件（如 Element Plus 图标组件对象） */
  icon?: Component | string;
  /** 排序（小在前），同值按登记先后 */
  order?: number;
  /** 可选角标，支持函数/ref 实时求值；不填不显示 */
  badge?: ProfileBadgeValue;
  /** 角标语义色调，缺省 neutral */
  badgeTone?: ProfileBadgeTone;
  /** 来源包标识（批量注销用）；不填时回落 id */
  source?: string;
  /** 页签内容组件的懒加载器（动态 import，模块需默认导出组件） */
  loader: () => Promise<unknown>;
  /** 是否启用，false 时不渲染页签（菜单里对应入口应同步停用） */
  enabled?: boolean;
  /** 权限可见性谓词；返回 false 时不渲染页签 */
  visible?: ProfileVisiblePredicate;
}

const menuExtensions = ref<ProfileMenuExtension[]>([]);
const tabExtensions = ref<ProfileTabExtension[]>([]);
/** 登记先后序号，同 order 时先登记者在前 */
const menuSeq = new Map<string, number>();
const tabSeq = new Map<string, number>();
let seqCounter = 0;

function assertValidMenu(item: ProfileMenuExtension): boolean {
  if (!item?.id?.trim() || !item?.label?.trim()) {
    log.warn("profile", `忽略无效的个人入口登记（id/label 必填）：${JSON.stringify(item)}`);
    return false;
  }
  const t = item.target;
  if (!t || (t.type !== "tab" ? !t.path?.trim() : !t.tabId?.trim())) {
    log.warn("profile", `忽略无效的个人入口登记（target 不完整）：${item.id}`);
    return false;
  }
  return true;
}

function assertValidTab(item: ProfileTabExtension): boolean {
  if (!item?.id?.trim() || !item?.label?.trim() || typeof item?.loader !== "function") {
    log.warn("profile", `忽略无效的个人中心页签登记（id/label/loader 必填）：${JSON.stringify(item)}`);
    return false;
  }
  return true;
}

/**
 * 登记顶部个人入口的快捷入口（页面包安装时调用，可一次登记多条）。
 *
 * <p>例：签到页包在入口登记一条，koi 顶栏头像菜单自动出现「快捷入口 → 每日签到」，
 * 点击直达个人中心的签到页签。</p>
 */
export function registerProfileMenuExtensions(
  items: ProfileMenuExtension | readonly ProfileMenuExtension[],
): void {
  const list = Array.isArray(items) ? items : [items];
  for (const item of list) {
    if (!assertValidMenu(item)) continue;
    if (!menuSeq.has(item.id)) menuSeq.set(item.id, seqCounter++);
    const idx = menuExtensions.value.findIndex((e) => e.id === item.id);
    if (idx >= 0) menuExtensions.value.splice(idx, 1, item);
    else menuExtensions.value.push(item);
  }
}

/**
 * 登记个人中心页签（页面包安装时调用，可一次登记多条）。
 *
 * <p>loader 用动态 import 懒加载，contribute 的页面不会进首屏包；
 * 页签按 order 排在内置页签之后渲染。</p>
 */
export function registerProfileTabExtensions(
  items: ProfileTabExtension | readonly ProfileTabExtension[],
): void {
  const list = Array.isArray(items) ? items : [items];
  for (const item of list) {
    if (!assertValidTab(item)) continue;
    if (!tabSeq.has(item.id)) tabSeq.set(item.id, seqCounter++);
    const idx = tabExtensions.value.findIndex((e) => e.id === item.id);
    if (idx >= 0) tabExtensions.value.splice(idx, 1, item);
    else tabExtensions.value.push(item);
  }
}

/** 注销一条快捷入口（对应业务被部署侧关闭时调用） */
export function unregisterProfileMenuExtension(id: string): void {
  const idx = menuExtensions.value.findIndex((e) => e.id === id);
  if (idx >= 0) menuExtensions.value.splice(idx, 1);
  menuSeq.delete(id);
}

/** 注销一个个人中心页签 */
export function unregisterProfileTabExtension(id: string): void {
  const idx = tabExtensions.value.findIndex((e) => e.id === id);
  if (idx >= 0) tabExtensions.value.splice(idx, 1);
  tabSeq.delete(id);
}

/** 按来源包批量注销快捷入口（如宿主裁剪某个 pages 包时一次清干净） */
export function unregisterProfileMenuExtensionsBySource(source: string): void {
  if (!source) return;
  for (let i = menuExtensions.value.length - 1; i >= 0; i--) {
    const e = menuExtensions.value[i];
    if ((e.source ?? e.id) === source) {
      menuSeq.delete(e.id);
      menuExtensions.value.splice(i, 1);
    }
  }
}

/** 按来源包批量注销个人中心页签 */
export function unregisterProfileTabExtensionsBySource(source: string): void {
  if (!source) return;
  for (let i = tabExtensions.value.length - 1; i >= 0; i--) {
    const e = tabExtensions.value[i];
    if ((e.source ?? e.id) === source) {
      tabSeq.delete(e.id);
      tabExtensions.value.splice(i, 1);
    }
  }
}

/**
 * 求值角标（主题层渲染时统一调用）。
 *
 * <p>支持静态值、函数、ref/computed（`.value`）；函数抛错或返回空时降级为不显示，
 * 不向上冒泡，避免一个数据源坏掉拖垮整段菜单。</p>
 */
export function resolveProfileBadge(
  badge: ProfileBadgeValue | undefined,
): string | number | null {
  if (badge == null || badge === "") return null;
  try {
    const v =
      typeof badge === "function"
        ? (badge as () => string | number | null | undefined)()
        : typeof badge === "object" && "value" in (badge as object)
          ? (badge as { value: string | number | null | undefined }).value
          : (badge as string | number);
    return v == null || v === "" ? null : v;
  } catch {
    return null;
  }
}

/** 调试快照项（开发面板用）：只含可序列化字段，不含 loader 函数本体 */
export interface ProfileExtensionDebugItem {
  kind: "menu" | "tab";
  id: string;
  label: string;
  source: string;
  order: number;
  enabled: boolean;
  hasBadge: boolean;
  badgeTone: ProfileBadgeTone;
  target?: string;
}

/** 当前已登记的个人扩展快照（开发调试面板与宿主验收用） */
export function getProfileExtensionDebugSnapshot(): ProfileExtensionDebugItem[] {
  const menus: ProfileExtensionDebugItem[] = menuExtensions.value.map((e) => ({
    kind: "menu",
    id: e.id,
    label: e.label,
    source: e.source ?? e.id,
    order: e.order ?? 0,
    enabled: e.enabled !== false,
    hasBadge: resolveProfileBadge(e.badge) != null,
    badgeTone: e.badgeTone ?? "neutral",
    target:
      e.target.type === "tab" ? `tab:${e.target.tabId}` : `route:${e.target.path}`,
  }));
  const tabs: ProfileExtensionDebugItem[] = tabExtensions.value.map((e) => ({
    kind: "tab",
    id: e.id,
    label: e.label,
    source: e.source ?? e.id,
    order: e.order ?? 0,
    enabled: e.enabled !== false,
    hasBadge: resolveProfileBadge(e.badge) != null,
    badgeTone: e.badgeTone ?? "neutral",
  }));
  return [...menus, ...tabs].sort(
    (a, b) => a.order - b.order || a.id.localeCompare(b.id),
  );
}

function byOrder<T extends { id: string; order?: number }>(seq: Map<string, number>) {
  return (a: T, b: T) =>
    (a.order ?? 0) - (b.order ?? 0) || (seq.get(a.id) ?? 0) - (seq.get(b.id) ?? 0);
}

/** 已登记并启用的个人入口快捷项（顶栏 ReUser 渲染用，含排序） */
export function useProfileMenuExtensions(): ComputedRef<readonly ProfileMenuExtension[]> {
  return computed(() => {
    const enabledTabIds = new Set(
      tabExtensions.value.filter((e) => e.enabled !== false).map((e) => e.id),
    );
    return menuExtensions.value
      .filter((e) => {
        if (e.enabled === false) return false;
        if (e.target.type === "tab") return enabledTabIds.has(e.target.tabId);
        return true;
      })
      .sort(byOrder(menuSeq));
  });
}

/** 已登记并启用的个人中心页签（mine 页渲染用，含排序） */
export function useProfileTabExtensions(): ComputedRef<readonly ProfileTabExtension[]> {
  return computed(() =>
    tabExtensions.value
      .filter((e) => e.enabled !== false)
      .sort(byOrder(tabSeq)),
  );
}
