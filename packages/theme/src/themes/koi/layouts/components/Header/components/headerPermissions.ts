import { computed, type ComputedRef } from "vue";
import useAuthStore from "@repo/pinia/modules/auth";

/** Route paths owned by the monitor management domain and visible in the authorized menu tree. */
const MONITOR_MANAGEMENT_MENU_PATHS = new Set([
  "/alarms",
  "/alarm-policies",
  "/workbench",
  "/monitor/server",
]);

type MenuNode = {
  path?: unknown;
  meta?: { path?: unknown; activePath?: unknown } | null;
  children?: unknown;
};

function normalizePath(value: unknown): string {
  return String(value ?? "").replace(/\/$/, "");
}

/** 在授权菜单树中任一节点命中监控管理域路由即为真；非数组入参恒 false。 */
export function hasMonitorMenuAccessInTree(items: unknown): boolean {
  if (!Array.isArray(items)) return false;
  return items.some((item: MenuNode) => {
    const path = normalizePath(item?.path ?? item?.meta?.path ?? item?.meta?.activePath);
    if (MONITOR_MANAGEMENT_MENU_PATHS.has(path)) return true;
    return hasMonitorMenuAccessInTree(item?.children);
  });
}

/**
 * 顶栏监控入口从当前用户实际授权菜单中查找监控管理域路由。
 * 告警、策略、监控工作台和监控大屏旧路由归该域。采集、主机资产、APM、日志等
 * 是独立菜单域，不单独授予监控大屏入口。菜单路径是跨宿主稳定的业务契约。
 */
export function hasMonitorMenuAccess(): boolean {
  const authStore = useAuthStore();
  return hasMonitorMenuAccessInTree(authStore.recursiveMenuList);
}

/**
 * 响应式版本：菜单树变化时自动重算，供顶栏条目与弹层共用同一份判定结果，
 * 避免每次求值都重新遍历整棵菜单树，也避免入口与弹层两处口径漂移。
 */
export const monitorMenuAccess: ComputedRef<boolean> = computed(() =>
  hasMonitorMenuAccessInTree(useAuthStore().recursiveMenuList),
);
