/**
 * 入口条目「弹出类型」统一激活逻辑（顶部入口 ReTopMenus 与底部入口 NavSettingEntry 共用）。
 *
 * 四种 mode：
 *   - route：当前应用内跳 path（底部默认）；
 *   - page ：新浏览器标签打开 path；目标是 meta.standalone 无壳页时即「独立页面」，
 *            新标签共享同源 localStorage 登录态，路由守卫放行、不套后台壳、不跳登录；
 *   - dialog：当前页弹框，展示 description + children；
 *   - menu ：弹出 popover 菜单列出 children，子项各自再按自己的 mode 递归执行。
 *
 * 本 composable 只管「状态 + 动作」；弹框 / popover 的模板由宿主组件各自渲染（触发器形态不同）。
 */
import { ref } from "vue";
import { useRouter } from "vue-router";
import type { MenuFooterEntry } from "@repo/config";

export interface MenuEntryActivateOptions {
  /** 判断内部路由是否已注册（各宿主口径不同，由调用方注入） */
  hasPath: (path?: string) => boolean;
}

export function useMenuEntryActivate(opts: MenuEntryActivateOptions) {
  const router = useRouter();

  const dialogVisible = ref(false);
  const dialogEntry = ref<MenuFooterEntry | null>(null);
  const menuVisible = ref(false);
  const menuEntry = ref<MenuFooterEntry | null>(null);

  /** 是否 http(s) 外链 */
  function isExternal(path?: string): boolean {
    return !!path && /^https?:\/\//i.test(path.trim());
  }

  /** page：新标签打开（外链直开；内部路由解析成含 base/hash 的绝对地址再开） */
  function openNewTab(path?: string): void {
    if (!path) return;
    if (isExternal(path)) {
      window.open(path.trim(), "_blank", "noopener,noreferrer");
      return;
    }
    if (!opts.hasPath(path)) return;
    let href = path;
    try {
      href = router.resolve({ path }).href || path;
    } catch {
      href = path;
    }
    let abs = href;
    try {
      abs = new URL(href, window.location.href).href;
    } catch {
      abs = href;
    }
    window.open(abs, "_blank", "noopener,noreferrer");
  }

  function openDialog(entry: MenuFooterEntry): void {
    dialogEntry.value = entry;
    dialogVisible.value = true;
    menuVisible.value = false;
  }

  function openMenu(entry: MenuFooterEntry): void {
    menuEntry.value = entry;
    menuVisible.value = true;
    dialogVisible.value = false;
  }

  /** 执行一个条目：按 mode 分派；menu/dialog 的子项点击同样走这里（递归） */
  function activate(entry: MenuFooterEntry): void {
    const mode = entry.mode ?? "route";
    if (mode === "dialog") {
      openDialog(entry);
      return;
    }
    if (mode === "menu") {
      openMenu(entry);
      return;
    }
    if (mode === "page") {
      openNewTab(entry.path);
      menuVisible.value = false;
      return;
    }
    // route
    if (!entry.path) return;
    if (!opts.hasPath(entry.path)) return;
    dialogVisible.value = false;
    menuVisible.value = false;
    if (router.currentRoute.value.path !== entry.path) void router.push(entry.path);
  }

  /** 关闭弹框 / 菜单 */
  function closeOverlays(): void {
    dialogVisible.value = false;
    menuVisible.value = false;
  }

  return {
    router,
    dialogVisible,
    dialogEntry,
    menuVisible,
    menuEntry,
    activate,
    openDialog,
    openMenu,
    closeOverlays,
    isExternal,
  };
}
