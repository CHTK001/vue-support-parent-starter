<script setup lang="ts">
/**
 * 顶部菜单入口
 *
 * 读取权限菜单中「菜单位置=top」的菜单，渲染为顶栏**纯图标按钮**。
 * 顶部菜单默认脱离菜单控制(remind=1)，不进入侧边栏。
 *
 * 弹出类型（与底部入口 NavSettingEntry 共用 useMenuEntryActivate，四选一）：
 *   - page（顶部默认，历史行为）：新浏览器标签打开；目标为 meta.standalone 无壳页时即「独立页面」，
 *     新标签共享登录态、路由守卫放行、不套后台壳、不跳登录；
 *   - dialog：当前页弹框（description + children）；
 *   - menu：弹出 popover 列出 children，子项各自再按自己的 mode 递归执行；
 *   - route：当前应用内跳路由。
 * 类型来源：菜单节点 meta.mode / meta.popupType；缺省 page。
 *
 * 图标口径与左侧菜单完全一致（ReAsideSubMenu）：meta.icon || resolveMenuDefaultIcon()。
 */
import { computed, onBeforeUnmount, ref } from "vue";
import { useRouter } from "vue-router";
import { resolveMenuDefaultIcon } from "@repo/config";
import ReIcon from "@repo/ui/components/ReIcon/theme/default/ReIcon.vue";
import useAuthStore from "@repo/pinia/modules/auth";
import { getStaticMenu } from "@repo/pinia";
import { getMenuLanguage } from "@repo/languages";
import { useMenuEntryActivate } from "../../Menu/useMenuEntryActivate";
import type { MenuFooterEntry } from "@repo/config";

const authStore = useAuthStore();
const router = useRouter();
const menuDefaultIcon = resolveMenuDefaultIcon();

/** 是否为顶部菜单（兼容原样字段与 meta 两种形态） */
function isTopMenu(menu: Record<string, unknown>): boolean {
  const raw = menu.sysMenuPosition ?? (menu.meta as Record<string, unknown> | undefined)?.position;
  return raw === "top";
}

/** 目标路径是否已注册（口径同 NavSettingEntry，排除兜底 404 路由） */
function hasPath(path: string | undefined): boolean {
  if (!path) return false;
  try {
    const resolved = router.resolve(path);
    const last = resolved.matched[resolved.matched.length - 1];
    if (!last) return false;
    if (String(last.path ?? "").includes("pathMatch")) return false;
    if (resolved.path === "/404" && path !== "/404") return false;
    return true;
  } catch {
    return false;
  }
}

/** 是否 http(s) 外链 */
function isExternal(path: string | undefined): boolean {
  return !!path && /^https?:\/\//i.test(path.trim());
}

/** 菜单节点 → 统一入口条目 */
function toEntry(node: Record<string, unknown>): MenuFooterEntry & { remind?: boolean } {
  const meta = (node.meta ?? {}) as Record<string, unknown>;
  const rawChildren = Array.isArray(node.children) ? (node.children as Record<string, unknown>[]) : [];
  const visibleChildren = rawChildren.filter((child) => {
    const cm = (child.meta ?? {}) as Record<string, unknown>;
    if (String(cm.isVisible ?? "1") === "0") return false;
    return child.sysMenuHidden !== 1;
  });
  const children = visibleChildren.map(toEntry);
  const path = String(node.path ?? meta.path ?? "").trim() || undefined;
  const frameSrc = (node.sysMenuFrameSrc ?? meta.frameSrc ?? node.frameSrc) as string | undefined;
  const declaredMode = String(meta.mode ?? meta.popupType ?? "").trim();
  const validModes = ["route", "dialog", "page", "menu"];
  const mode = (validModes.includes(declaredMode) ? declaredMode : undefined) as MenuFooterEntry["mode"];
  return {
    key: String(node.path ?? node.name ?? Math.random()),
    label: getMenuLanguage(String(node.sysMenuTitle ?? node.menuName ?? meta.title ?? node.name ?? "菜单")),
    icon: (node.sysMenuIcon ?? node.icon ?? meta.icon) as string | undefined,
    // 顶部缺省 page（新标签），保持历史行为
    mode: mode ?? "page",
    path: frameSrc || path,
    children: children.length ? children : undefined,
    remind: Boolean(node.remind ?? meta.remind),
  };
}

function collectTopMenus(list: unknown, out: MenuFooterEntry[]): void {
  if (!Array.isArray(list)) return;
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const node = item as Record<string, unknown>;
    if (isTopMenu(node)) out.push(toEntry(node));
    collectTopMenus(node.children, out);
  }
}

const entries = computed<MenuFooterEntry[]>(() => {
  const out: MenuFooterEntry[] = [];
  collectTopMenus(authStore.getMenuList, out);
  collectTopMenus(authStore.showMenuList, out);
  collectTopMenus(getStaticMenu(), out);
  const seen = new Set<string>();
  return out
    .filter((m) => (seen.has(m.key) ? false : (seen.add(m.key), true)))
    .filter(available);
});

function available(entry: MenuFooterEntry): boolean {
  const mode = entry.mode ?? "page";
  if (mode === "route") return hasPath(entry.path);
  if (mode === "page") return isExternal(entry.path) || hasPath(entry.path);
  if (mode === "menu") return (entry.children ?? []).some(available);
  return true;
}

const { dialogVisible, dialogEntry, menuVisible, menuEntry, activate } =
  useMenuEntryActivate({ hasPath });

const dialogChildren = computed<MenuFooterEntry[]>(() =>
  (dialogEntry.value?.children ?? []).filter(available),
);
const menuChildren = computed<MenuFooterEntry[]>(() =>
  (menuEntry.value?.children ?? []).filter(available),
);

/** 菜单 popover 锚点：记录被点击的那个图标按钮 */
const menuAnchor = ref<HTMLElement>();

function onTrigger(entry: MenuFooterEntry, e: MouseEvent): void {
  menuAnchor.value = e.currentTarget as HTMLElement;
  activate(entry);
}

function iconOf(entry: MenuFooterEntry): string {
  return entry.icon?.trim() || menuDefaultIcon;
}

/** 点击图标按钮与菜单浮层之外 → 关闭菜单 */
function onDocClick(e: MouseEvent): void {
  if (!menuVisible.value) return;
  const t = e.target as HTMLElement | null;
  if (!t) return;
  if (menuAnchor.value?.contains(t)) return;
  if (typeof t.closest === "function" && t.closest(".nav-setting-popover")) return;
  menuVisible.value = false;
}
if (typeof document !== "undefined") {
  document.addEventListener("click", onDocClick, true);
  onBeforeUnmount(() => document.removeEventListener("click", onDocClick, true));
}
</script>

<template>
  <div v-if="entries.length" class="header-top-menus">
    <button
      v-for="entry in entries"
      :key="entry.key"
      type="button"
      class="header-top-menu"
      :title="entry.label"
      :aria-label="entry.label"
      @click="onTrigger(entry, $event)"
    >
      <ReIcon :name="iconOf(entry)" :size="18" aria-hidden="true" />
      <span v-if="(entry as any).remind" class="header-top-menu__dot" aria-hidden="true"></span>
    </button>

    <!-- 菜单档 popover：子项各自再按自己的 mode 递归 -->
    <el-popover
      virtual-triggering
      :virtual-ref="menuAnchor"
      :visible="menuVisible"
      placement="bottom-end"
      :width="208"
      :show-arrow="false"
      :offset="8"
      popper-class="nav-setting-popover"
    >
      <div class="nav-setting-menu" role="menu">
        <div v-if="menuEntry" class="nav-setting-menu__head">{{ menuEntry.label }}</div>
        <button
          v-for="child in menuChildren"
          :key="child.key"
          type="button"
          role="menuitem"
          class="nav-setting-menu__item"
          @click="activate(child)"
        >
          <ReIcon class="nav-setting-menu__icon" :name="iconOf(child)" :size="16" />
          <span class="nav-setting-menu__label">{{ child.label }}</span>
        </button>
        <p v-if="!menuChildren.length" class="nav-setting-menu__empty">该菜单没有可用子项</p>
      </div>
    </el-popover>

    <!-- 弹框档 -->
    <el-dialog v-model="dialogVisible" :title="dialogEntry?.label ?? ''" width="420px" append-to-body>
      <p v-if="dialogEntry?.description" class="nav-setting-menu__desc">{{ dialogEntry.description }}</p>
      <div v-if="dialogChildren.length" class="nav-setting-menu" role="menu">
        <button
          v-for="child in dialogChildren"
          :key="child.key"
          type="button"
          role="menuitem"
          class="nav-setting-menu__item"
          @click="activate(child)"
        >
          <ReIcon class="nav-setting-menu__icon" :name="iconOf(child)" :size="16" />
          <span class="nav-setting-menu__label">{{ child.label }}</span>
        </button>
      </div>
      <p v-else-if="!dialogEntry?.description" class="nav-setting-menu__empty">该入口没有可展示的内容</p>
    </el-dialog>
  </div>
</template>

<style lang="scss" scoped>
.header-top-menus {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 4px;
  margin-right: 4px;
}

.header-top-menu {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  font-size: 16px;
  color: var(--el-text-color-regular);
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: 7px;
  transition:
    color 0.2s ease,
    background 0.2s ease;

  &:hover {
    color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
  }
}

.header-top-menu__dot {
  position: absolute;
  top: 3px;
  right: 3px;
  width: 6px;
  height: 6px;
  background: var(--el-color-danger);
  border-radius: 50%;
}

/* 菜单 / 弹框内容（popover 内容会被 teleport 到 body，但带本组件 data-v，scoped 仍生效） */
.nav-setting-menu {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px;
}

.nav-setting-menu__head {
  padding: 4px 10px 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}

.nav-setting-menu__item {
  display: flex;
  gap: 10px;
  align-items: center;
  width: 100%;
  padding: 7px 10px;
  font-family: inherit;
  font-size: 13px;
  color: var(--el-text-color-regular);
  text-align: left;
  cursor: pointer;
  background: transparent;
  border: none;
  border-radius: 6px;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.nav-setting-menu__item:hover {
  color: var(--el-color-primary);
  background: var(--el-fill-color-light);
}

.nav-setting-menu__icon {
  flex-shrink: 0;
}

.nav-setting-menu__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nav-setting-menu__desc {
  margin: 0 0 12px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

.nav-setting-menu__empty {
  margin: 0;
  padding: 6px 10px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

@media (prefers-reduced-motion: reduce) {
  .header-top-menu,
  .nav-setting-menu__item {
    transition: none;
  }
}
</style>
