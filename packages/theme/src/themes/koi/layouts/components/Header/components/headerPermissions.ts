import useAuthStore from "@repo/pinia/modules/auth";

/** Route paths owned by the monitor management domain and visible in the authorized menu tree. */
const MONITOR_MANAGEMENT_MENU_PATHS = new Set([
  "/alarms",
  "/alarm-policies",
  "/workbench",
  "/monitor/server",
]);

/**
 * 顶栏监控入口从当前用户实际授权菜单中查找监控管理域路由。
 * 告警、策略、监控工作台和监控大屏旧路由归该域。采集、主机资产、APM、日志等
 * 是独立菜单域，不单独授予监控大屏入口。菜单路径是跨宿主稳定的业务契约。
 */
export function hasMonitorMenuAccess(): boolean {
  const authStore = useAuthStore();

  const visit = (items: unknown): boolean => {
    if (!Array.isArray(items)) return false;
    return items.some((item: any) => {
      const path = String(item?.path ?? item?.meta?.path ?? item?.meta?.activePath ?? "").replace(/\/$/, "");
      if (MONITOR_MANAGEMENT_MENU_PATHS.has(path)) return true;
      return visit(item?.children);
    });
  };

  return visit(authStore.recursiveMenuList);
}
