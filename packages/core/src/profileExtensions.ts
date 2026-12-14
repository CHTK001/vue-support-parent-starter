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
  | { type: "tab"; tabId: string }
  /** 跳转任意应用内路由 */
  | { type: "route"; path: string; query?: Record<string, string> };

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
  /** 可选角标（如待办数，灰色 `bg-fill` 计数徽标），不填不显示 */
  badge?: string | number;
  /** 目标：tab 型与页签注册对应；route 型为应用内任意路由 */
  target: ProfileMenuTarget;
  /** 是否启用，false 时快捷段不渲染该条 */
  enabled?: boolean;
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
  /** 可选角标，不填不显示 */
  badge?: string | number;
  /** 页签内容组件的懒加载器（动态 import，模块需默认导出组件） */
  loader: () => Promise<unknown>;
  /** 是否启用，false 时不渲染页签（菜单里对应入口应同步停用） */
  enabled?: boolean;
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
