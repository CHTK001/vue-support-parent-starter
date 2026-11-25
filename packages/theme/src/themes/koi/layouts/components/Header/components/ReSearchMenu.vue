<template>
  <div class="search-menu-trigger">
    <!-- 命令面板入口：icons-animated 动画放大镜（hover/focus 播放）。
         去掉 koi-pulse-i——它是 hover 期间无限脉动，会与图标自带动画持续抢帧。 -->
    <div
      class="hover:bg-[--el-header-icon-hover-bg-color] koi-icon w-36px h-36px rounded-md flex flex-justify-center flex-items-center"
      @click="isShowSearch = true"
    >
      <el-tooltip :content="$t('header.commandPalette.tip')">
        <ReIcon name="anim:tabler:search" size="18" />
      </el-tooltip>
    </div>

    <ReDialog
      v-model="isShowSearch"
      class="search-menu-dialog"
      width="560"
      :show-close="false"
      top="10vh"
      append-to-body
      destroy-on-close
    >
      <div class="search-menu">
        <div class="search-menu__search">
          <el-input
            ref="menuInputRef"
            v-model="keyword"
            :placeholder="$t('header.commandPalette.placeholder')"
            size="large"
            clearable
          >
            <template #prefix>
              <el-icon><Search /></el-icon>
            </template>
          </el-input>
        </div>

        <div class="search-menu__content">
          <div v-if="!keyword.trim() && !resultList.length" class="search-menu__placeholder">
            <div class="search-menu__placeholder-icon">
              <ReIcon name="koi-search" size="28" />
            </div>
            <p class="search-menu__placeholder-title">{{ $t("header.commandPalette.title") }}</p>
            <p class="search-menu__placeholder-desc">{{ $t("header.commandPalette.hint") }}</p>
          </div>

          <!-- 有关键字但一无所获：专用空态 + 清空按钮（区别于无关键字时的默认引导） -->
          <div
            v-else-if="keyword.trim() && !displayList.length && !isSearchingSources"
            class="search-menu__placeholder"
          >
            <div class="search-menu__placeholder-icon">
              <ReIcon name="koi-search" size="28" />
            </div>
            <p class="search-menu__placeholder-title">{{ $t("header.commandPalette.noMatchTitle") }}</p>
            <p class="search-menu__placeholder-desc">
              {{ $t("header.commandPalette.noMatchDesc", { kw: keyword.trim() }) }}
            </p>
            <button class="search-menu__clear" type="button" @click="clearKeyword">
              {{ $t("header.commandPalette.clearKeyword") }}
            </button>
          </div>

          <el-scrollbar v-else-if="displayList.length || isSearchingSources" max-height="380">
            <div ref="menuListRef" class="search-menu__list">
              <template v-for="item in displayList" :key="item.id">
                <div v-if="item.groupLabel" class="search-menu__group">{{ item.groupLabel }}</div>
                <div
                  :class="['search-menu__item', { 'is-active': item.id === activeId }]"
                  @mouseenter="activeId = item.id"
                  @click="invoke(item)"
                >
                  <div class="search-menu__item-icon">
                    <ReIcon v-if="item.icon" :name="item.icon" size="16" />
                    <el-icon v-else :size="16"><Menu /></el-icon>
                  </div>
                  <div class="search-menu__item-meta">
                    <span class="search-menu__item-title">
                      <template v-for="(seg, si) in highlightSegments(item.title, keyword)" :key="si">
                        <mark v-if="seg.hit" class="search-menu__hit">{{ seg.text }}</mark>
                        <template v-else>{{ seg.text }}</template>
                      </template>
                    </span>
                    <span class="search-menu__item-path">
                      <template v-for="(seg, si) in highlightSegments(item.hint, keyword)" :key="si">
                        <mark v-if="seg.hit" class="search-menu__hit">{{ seg.text }}</mark>
                        <template v-else>{{ seg.text }}</template>
                      </template>
                    </span>
                  </div>
                  <span
                    v-if="item.kind === 'action'"
                    :class="['search-menu__badge', { 'is-danger': item.dangerous }]"
                  >
                    {{
                      item.dangerous
                        ? $t("header.commandPalette.badgeDanger")
                        : $t("header.commandPalette.badgeAction")
                    }}
                  </span>
                  <span v-if="item.id === activeId" class="search-menu__item-enter">↵</span>
                </div>
              </template>
              <div v-if="isSearchingSources && !sourceItems.length" class="search-menu__item search-menu__item--loading">
                <div class="search-menu__item-meta">
                  <span class="search-menu__item-title">{{ $t("header.commandPalette.searching") }}</span>
                </div>
              </div>
              <div v-if="truncatedNote" class="search-menu__truncated">{{ truncatedNote }}</div>
            </div>
          </el-scrollbar>

          <el-empty v-else :image-size="72" :description="$t('msg.null')" />
        </div>

        <div class="search-menu__footer">
          <span class="search-menu__shortcut">
            <kbd>↑</kbd><kbd>↓</kbd>
            {{ $t("header.searchMenuSelect") }}
          </span>
          <span class="search-menu__shortcut">
            <kbd>↵</kbd>
            {{ $t("header.searchMenuEnter") }}
          </span>
          <span class="search-menu__shortcut">
            <kbd>ESC</kbd>
            {{ $t("header.searchMenuEsc") }}
          </span>
          <span class="search-menu__shortcut">
            <kbd>F2</kbd>
            {{ $t("header.searchMenuF2") }}
          </span>
        </div>
      </div>
    </ReDialog>
  </div>
</template>

<script setup lang="ts">
/**
 * 命令面板（原「搜索菜单」升级版）
 *
 * <p>三合一：**菜单跳转 + 动作执行 + 最近访问**，一个输入框搞定。
 * 之所以不新开一个顶栏组件，是因为搜索入口已经存在——再挂一个图标只会让
 * 顶栏变挤，而两者的交互形态本来就是一回事（输入 → 选中 → 执行）。</p>
 *
 * <p>结果统一成 {@link PaletteItem}：`kind=menu|recent` 走路由跳转，
 * `kind=action` 直接执行。空输入时给出「最近访问 + 动作」的默认面板，
 * 输入后对三类一起过滤。</p>
 *
 * <p>快捷键 F2 全局唤起（再按一次关闭）。</p>
 */
import { ref, computed, nextTick, watch, onMounted, onBeforeUnmount } from "vue";
import { Menu, Search } from "@element-plus/icons-vue";
import type { InputInstance } from "element-plus";
import useAuthStore from "@repo/pinia/modules/auth";
import useTabsStore from "@repo/pinia/modules/tabs";
import useGlobalStore from "@repo/pinia/modules/global";
import { useRouter } from "vue-router";
import { useDebounceFn, useFullscreen } from "@vueuse/core";
import { useI18n } from "vue-i18n";
import { getMenuLanguage } from "@repo/languages";
import { useTheme } from "@repo/theme";
import { mittBus } from "@repo/utils";
import ReDialog from "@repo/ui/re-dialog";
import {
  clearSessionStorage,
  clearAuthCacheKeepToken,
} from "@repo/utils";
import { message } from "@repo/core";
import {
  collectPageCommands,
  paletteSources,
  withSourceTimeout,
  limitSourceItems,
  PALETTE_SOURCE_MAX_ITEMS,
  PALETTE_SOURCE_TIMEOUT_MS,
} from "./paletteRegistry";
import type { PaletteSourceItem } from "./paletteRegistry";

const router = useRouter();
const authStore = useAuthStore();
const tabsStore = useTabsStore();
const globalStore = useGlobalStore();
const { locale, t, te } = useI18n();
const { changeThemeMode } = useTheme();
const { toggle: toggleFullscreen } = useFullscreen();

/** 一条面板结果 */
interface PaletteItem {
  /** 唯一键：菜单/最近用 path，动作用 action:key */
  id: string;
  kind: "menu" | "recent" | "action";
  title: string;
  /** 次要说明（路径 / 动作说明） */
  hint: string;
  icon?: string;
  /** 新窗口打开（菜单 linkUrl） */
  linkUrl?: string;
  /** 导航目标 */
  path?: string;
  /** 动作执行体（kind=action） */
  run?: () => void;
  /** 危险动作：true 时执行前先弹确认框（仅 kind=action 生效） */
  dangerous?: boolean;
  /** 分组标题（渲染时插在该项之前，仅在有值的那一项上） */
  groupLabel?: string;
}

/**
 * 与侧边栏一致：只收录可见菜单；有可见子节点则继续递归，仅叶子（可点击项）进入搜索。
 * 数据源用 recursiveMenuList，包含 staticRouter 与后端动态路由，解决仅 menuList（仅后端扁平）搜不到静态菜单的问题。
 */
function flattenVisibleLeafMenus(routes: any[] | undefined, bucket: any[] = []): any[] {
  if (!Array.isArray(routes)) return bucket;
  for (const item of routes) {
    if (String(item?.meta?.isVisible) !== "1") continue;
    const visibleChildren = (item.children || []).filter((c: any) => String(c?.meta?.isVisible) === "1");
    if (visibleChildren.length > 0) {
      flattenVisibleLeafMenus(visibleChildren, bucket);
    } else {
      bucket.push(item);
    }
  }
  return bucket;
}

const menuList = computed(() => flattenVisibleLeafMenus(authStore.recursiveMenuList));

const localizedMenuList = computed(() => {
  locale.value;
  return menuList.value.map((item: any) => ({
    ...item,
    localizedTitle: getMenuLanguage(item.meta?.title ?? ""),
    originalTitle: item.meta?.title ?? "",
  }));
});

/** 刷新路由：清空菜单/布局/用户信息缓存（保留 token）后重新拉取并 reload */
async function runRefresh(): Promise<void> {
  clearSessionStorage();
  clearAuthCacheKeepToken();
  globalStore.$reset();
  try {
    await Promise.allSettled([authStore.listRouters(), authStore.getLoginUserInfo()]);
  } catch {
    /* 拉取失败不阻塞刷新 */
  }
  window.location.reload();
}

/** 动作集：全部走已有公共 API，不新增跨组件耦合 */
const ACTIONS = computed<PaletteItem[]>(() => [
  {
    id: "action:refresh",
    kind: "action",
    title: t("header.refreshCache"),
    hint: t("header.commandPalette.actionHint.refresh"),
    icon: "anim:tabler:refresh",
    dangerous: true,
    run: () => void runRefresh(),
  },
  {
    id: "action:theme-light",
    kind: "action",
    title: t("header.lightMode"),
    hint: t("header.commandPalette.actionHint.theme"),
    icon: "anim:tabler:sun",
    run: () => void changeThemeMode("light"),
  },
  {
    id: "action:theme-dark",
    kind: "action",
    title: t("header.darkMode"),
    hint: t("header.commandPalette.actionHint.theme"),
    icon: "anim:tabler:moon",
    run: () => void changeThemeMode("dark"),
  },
  {
    id: "action:theme-auto",
    kind: "action",
    title: t("header.autoMode"),
    hint: t("header.commandPalette.actionHint.theme"),
    icon: "anim:tabler:sun-moon",
    run: () => void changeThemeMode("auto"),
  },
  {
    id: "action:fullscreen",
    kind: "action",
    title: t("header.fullScreen"),
    hint: t("header.commandPalette.actionHint.fullscreen"),
    icon: "anim:tabler:arrows-maximize",
    run: () => void toggleFullscreen(),
  },
  {
    id: "action:settings",
    kind: "action",
    title: t("header.settings"),
    hint: t("header.commandPalette.actionHint.settings"),
    icon: "anim:tabler:settings",
    run: () => mittBus.emit("handleThemeConfig"),
  },
]);

/** 最近访问：已打开的标签，取最后 5 个（排除当前页） */
const recentItems = computed<PaletteItem[]>(() => {
  // 触碰 locale：标签里存的是 i18n key（menu.xxx），切语言后这里要重算
  locale.value;
  const current = router.currentRoute.value.path;
  const list = (tabsStore.tabList ?? []).filter((tab: any) => tab?.path && tab.path !== current);
  return list
    .slice(-5)
    .reverse()
    .map((tab: any) => ({
      id: `recent:${tab.path}`,
      kind: "recent" as const,
      // 标签 title 可能是 i18n key（menu.home.work.name）也可能是普通标题，
      // getMenuLanguage 只对 menu. 前缀走翻译，其余原样返回
      title: getMenuLanguage(String(tab.title ?? "")) || String(tab.path),
      hint: String(tab.path),
      icon: "anim:tabler:clock",
      path: String(tab.path),
    }));
});

/**
 * 当前页面的快捷命令 → 面板条目。
 *
 * <p>pages 包经 {@code definePageCommandsContribution} 注册各页面的快捷命令，
 * 这里按当前路由过滤（站在哪个页面，F2 里先看到那个页面的快捷方式）：
 * 空关键字时全量展示、排在面板最前；有关键字时按 title/hint/keywords 过滤后
 * 仍排在全局菜单之前（比菜单更具体）。</p>
 */
/** 命令文案 i18n：优先按 key 取当前语言文案，缺翻译回落注册时的原文 */
function translateCommandText(text: string, key: string | undefined): string {
  if (key && te(key)) return t(key);
  return text;
}

function toPagePaletteItems(kw: string): PaletteItem[] {
  const currentPath = router.currentRoute.value.path;
  let lastConfigKey = "";
  return collectPageCommands(currentPath, kw).map((command) => {
    const opensGroup = command.configKey !== lastConfigKey;
    lastConfigKey = command.configKey;
    return {
      id: `page:${command.configKey}:${command.id}`,
      // 带 action 的命令选中后直接执行；否则按菜单条目跳 path
      kind: command.action ? ("action" as const) : ("menu" as const),
      // 显示层走 i18n（titleKey 优先）；关键字匹配仍按注册原文（registry 层已过滤）
      title: translateCommandText(command.title, command.titleKey),
      hint: command.hint || String(command.path ?? ""),
      icon: command.icon || command.groupIcon,
      path: command.path,
      run: command.action,
      dangerous: command.dangerous,
      ...(opensGroup
        ? {
            groupLabel:
              translateCommandText(command.groupLabel || "", command.groupLabelKey) ||
              t("header.commandPalette.pageCommands"),
          }
        : {}),
    };
  });
}

const activeId = ref("");
const menuInputRef = ref<InputInstance | null>(null);
const menuListRef = ref<HTMLElement | null>(null);
const isShowSearch = ref(false);
const keyword = ref("");
const resultList = ref<PaletteItem[]>([]);

/** 业务数据源结果（异步，晚于壳内静态结果到达） */
const sourceItems = ref<PaletteItem[]>([]);
/** 异步请求序号：只有最新一次发起的查询允许落盘，防快速输入时旧结果覆盖新结果 */
let sourceRequestSeq = 0;

/** 正在等待业务源返回（结果区显示轻量「搜索中…」，避免空白闪烁） */
const isSearchingSources = ref(false);

/** 渲染列表：壳内静态结果先行，业务源结果随后（各自带分组标题） */
const displayList = computed<PaletteItem[]>(() => [...resultList.value, ...sourceItems.value]);

/**
 * 查询全部已注册业务源，把结果并入现有分组。
 *
 * <p>各源并发执行、Promise.allSettled 兜底：某个源失败只丢弃它自己，
 * 不影响其它源与壳内静态结果。状态只在“最新一次”请求里被接受，
 * 快速输入时旧请求的迟到结果直接丢弃。</p>
 */
/** 发生截断的业务源分组名（面板底部提示「仅显示前 N 条」） */
const truncatedGroups = ref<string[]>([]);
const truncatedNote = computed(() => {
  if (truncatedGroups.value.length === 0) return "";
  return t("header.commandPalette.truncatedNote", {
    groups: truncatedGroups.value.join("、"),
    max: PALETTE_SOURCE_MAX_ITEMS,
  });
});

async function queryPaletteSources(kw: string): Promise<void> {
  const seq = ++sourceRequestSeq;
  // 壳内静态结果（菜单/动作/最近）由 watch(keyword) 的 debounce 重建；
  // 这里等它先落一次再追加业务源，避免再次双份渲染
  await Promise.resolve();
  const sources = paletteSources.value;
  if (sources.length === 0) return;
  isSearchingSources.value = true;
  const truncatedLocal: string[] = [];
  try {
    const settled = await Promise.allSettled(
      sources.map(async (source) => {
        // 单源超时 + 每源截断：慢源/长尾结果不拖垮整个面板（超时按无结果处理）；
        // 抛错经 console.warn 留痕（带分组名），便于定位「哪个源坏了」
        const raw = await withSourceTimeout(source.query(kw), PALETTE_SOURCE_TIMEOUT_MS, source.groupLabel);
        const limited = limitSourceItems(raw);
        if (limited.truncated) truncatedLocal.push(source.groupLabel);
        return sourceItemsFrom(source.key, source.groupLabel, source.icon, limited.items);
      }),
    );
    if (seq !== sourceRequestSeq) return; // 已有更新的输入，丢弃本次结果
    const merged = settled
      .filter((r): r is PromiseFulfilledResult<PaletteItem[]> => r.status === "fulfilled")
      .flatMap((r) => r.value);
    sourceItems.value = merged;
    truncatedGroups.value = truncatedLocal;
    // 选中项自愈：业务源结果并入后，若当前选中项已不在列表中（异步期间被清空），
    // 回落到第一条，保证按 ↵ 时永远有可执行目标
    if (!displayList.value.some((item) => item.id === activeId.value)) {
      activeId.value = displayList.value[0]?.id ?? "";
    }
  } finally {
    if (seq === sourceRequestSeq) isSearchingSources.value = false;
  }
}

/** 源结果 → 面板条目（首条带分组标题；hint 为空时回落到“跳转目标”） */
function sourceItemsFrom(
  key: string,
  groupLabel: string,
  groupIcon: string | undefined,
  items: PaletteSourceItem[],
): PaletteItem[] {
  // 过滤无效条目：无标题、或既无跳转目标又无动作的条目选中后无法执行，直接丢弃
  const usable = items.filter(
    (item) =>
      item &&
      typeof item.title === "string" &&
      item.title.trim() !== "" &&
      (Boolean(item.action) || Boolean(item.path)),
  );
  return usable.map((item, i) => ({
    // id 用「源 key:业务 id」做命名空间隔离：不同源按序号兜底时不会互相撞 id
    id: item.id ? `${key}:${item.id}` : `${key}:${i}`,
    // 业务源条目带 action → 动作条目（选中直接执行）；否则按菜单条目跳 path
    kind: item.action ? "action" : "menu",
    title: item.title,
    hint: item.hint || String(item.path ?? ""),
    icon: item.icon || groupIcon,
    path: item.path,
    run: item.action,
    dangerous: item.dangerous,
    ...(i === 0 ? { groupLabel } : {}),
  }));
}

/** 结果组装：菜单 → 动作 → 最近；空输入时只给「动作 + 最近」 */
function buildResults(): void {
  const kw = keyword.value.trim().toLowerCase();
  const withGroup = (items: PaletteItem[], label: string): PaletteItem[] =>
    items.map((item, i) => (i === 0 ? { ...item, groupLabel: label } : item));

  const menuAll: PaletteItem[] = localizedMenuList.value.map((item: any) => ({
    id: `menu:${item.path}`,
    kind: "menu",
    title: item.localizedTitle,
    hint: item.path,
    icon: item.meta?.icon,
    linkUrl: item.meta?.linkUrl,
    path: item.path,
  }));

  if (!kw) {
    resultList.value = [
      ...toPagePaletteItems(""),
      ...withGroup(recentItems.value, t("header.commandPalette.recent")),
      ...withGroup(ACTIONS.value, t("header.commandPalette.actions")),
    ];
    // 清空输入时不需要业务源，直接落壳内静态结果；在途请求一并作废
    sourceRequestSeq++;
    sourceItems.value = [];
    truncatedGroups.value = [];
    isSearchingSources.value = false;
    activeId.value = resultList.value[0]?.id ?? "";
    return;
  }

  const match = (text: string) => text.toLowerCase().includes(kw);
  const menus = menuAll.filter(
    (m) => match(m.title) || match(m.hint) || match(m.id),
  );
  const actions = ACTIONS.value.filter((a) => match(a.title) || match(a.hint));
  const recents = recentItems.value.filter((r) => match(r.title) || match(r.hint));

  resultList.value = [
    ...toPagePaletteItems(kw),
    ...withGroup(menus, t("header.commandPalette.menus")),
    ...withGroup(actions, t("header.commandPalette.actions")),
    ...withGroup(recents, t("header.commandPalette.recent")),
  ];
  activeId.value = resultList.value[0]?.id ?? "";
  // 关键字搜索：壳内静态结果先展示，业务源结果异步追加到面板尾部（含分组标题）
  void queryPaletteSources(kw);
}

const debouncedBuild = useDebounceFn(buildResults, 150);

watch(keyword, () => {
  debouncedBuild();
  scrollListToTop();
});

watch(locale, () => {
  if (isShowSearch.value) buildResults();
});

watch(isShowSearch, (val) => {
  if (val) {
    buildResults();
    document.addEventListener("keydown", keyboardOperation);
    nextTick(() => {
      setTimeout(() => menuInputRef.value?.focus(), 50);
    });
  } else {
    document.removeEventListener("keydown", keyboardOperation);
    sourceRequestSeq++; // 面板已关闭，作废仍在途的业务请求
    keyword.value = "";
    resultList.value = [];
    sourceItems.value = [];
    truncatedGroups.value = [];
    isSearchingSources.value = false;
    activeId.value = "";
  }
});

const scrollActiveIntoView = () => {
  nextTick(() => {
    menuListRef.value?.querySelector(".search-menu__item.is-active")?.scrollIntoView({ block: "nearest" });
  });
};

/** 关键字变化后把结果列表滚回顶部：新一轮结果从上往下看，不停留在上一轮的滚动位置 */
const scrollListToTop = () => {
  nextTick(() => {
    const wrap = menuListRef.value?.closest(".el-scrollbar__wrap");
    if (wrap) wrap.scrollTop = 0;
  });
};

const moveActive = (direction: number) => {
  const length = displayList.value.length;
  if (length === 0) return;
  const index = displayList.value.findIndex((item) => item.id === activeId.value);
  const newIndex = (index + direction + length) % length;
  activeId.value = displayList.value[newIndex].id;
  scrollActiveIntoView();
};

/** 命中高亮：把 text 按关键字出现位置切成「命中/未命中」分段（大小写不敏感） */
interface HighlightSegment {
  text: string;
  hit: boolean;
}

function highlightSegments(text: string, keyword: string): HighlightSegment[] {
  const source = String(text ?? "");
  const needle = keyword.trim().toLowerCase();
  if (!needle) return [{ text: source, hit: false }];
  const lower = source.toLowerCase();
  const segments: HighlightSegment[] = [];
  let cursor = 0;
  while (cursor <= source.length) {
    const idx = lower.indexOf(needle, cursor);
    if (idx === -1) break;
    if (idx > cursor) segments.push({ text: source.slice(cursor, idx), hit: false });
    segments.push({ text: source.slice(idx, idx + needle.length), hit: true });
    cursor = idx + needle.length;
  }
  if (cursor < source.length) segments.push({ text: source.slice(cursor), hit: false });
  return segments.length > 0 ? segments : [{ text: source, hit: false }];
}

/** 清空搜索关键字并回焦输入框（空态「清空关键字」按钮用） */
function clearKeyword(): void {
  keyword.value = "";
  nextTick(() => menuInputRef.value?.focus());
}

const keyboardOperation = (event: KeyboardEvent) => {
  // 输入法组合输入期间（拼音/五笔选词）不抢键，把按键交还输入法
  if (event.isComposing) return;
  if (event.key === "ArrowUp") {
    event.preventDefault();
    moveActive(-1);
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    moveActive(1);
  } else if (event.key === "Home" && displayList.value.length > 0) {
    event.preventDefault();
    activeId.value = displayList.value[0].id;
    scrollActiveIntoView();
  } else if (event.key === "End" && displayList.value.length > 0) {
    event.preventDefault();
    activeId.value = displayList.value[displayList.value.length - 1].id;
    scrollActiveIntoView();
  } else if (event.key === "Enter") {
    event.preventDefault();
    invokeActive();
  } else if (event.key === "Escape") {
    event.preventDefault();
    isShowSearch.value = false;
  } else if (event.key === "Tab") {
    // 焦点陷阱：面板打开期间 Tab 不把焦点带出对话框；焦点已漂移到面板外时拉回输入框
    event.preventDefault();
    nextTick(() => {
      const dialog = menuListRef.value?.closest(".el-dialog");
      if (!dialog || !dialog.contains(document.activeElement)) menuInputRef.value?.focus();
    });
  }
};

/** 危险动作确认：确认通过返回 true；取消/关闭弹窗返回 false 并提示已取消 */
async function confirmDangerousAction(title: string): Promise<boolean> {
  try {
    await message.confirm(
      t("header.commandPalette.dangerConfirm", { name: title }),
      t("header.commandPalette.dangerTitle"),
    );
    return true;
  } catch {
    // ElMessageBox 取消时会 reject，这里统一按「用户取消」收口
    message.info(t("header.commandPalette.cancelledToast"));
    return false;
  }
}

/** 执行一条结果：动作直接跑（危险动作先确认），菜单/最近走路由（或新窗口） */
async function invoke(item: PaletteItem): Promise<void> {
  if (item.kind === "action") {
    // 危险动作（清缓存等不可逆操作）先确认，取消则不执行
    if (item.dangerous && !(await confirmDangerousAction(item.title))) return;
    isShowSearch.value = false;
    // 关面板后再执行：刷新/全屏这类动作会改布局，先让 dialog 退出更稳
    setTimeout(() => {
      item.run?.();
      message.success(t("header.commandPalette.executedToast", { name: item.title }));
    }, 120);
    return;
  }
  activeId.value = item.id;
  setTimeout(() => {
    if (item.linkUrl) window.open(item.linkUrl, "_blank");
    else if (item.path) void router.push(item.path);
    isShowSearch.value = false;
  }, 120);
}

const invokeActive = () => {
  const item = displayList.value.find((i) => i.id === activeId.value);
  if (item) invoke(item);
};

/** 全局快捷键 F2：开/关面板 */
function onGlobalKeydown(event: KeyboardEvent): void {
  if (event.key === "F2") {
    event.preventDefault();
    isShowSearch.value = !isShowSearch.value;
  }
}

onMounted(() => document.addEventListener("keydown", onGlobalKeydown));
onBeforeUnmount(() => {
  document.removeEventListener("keydown", onGlobalKeydown);
  document.removeEventListener("keydown", keyboardOperation);
});
</script>

<style lang="scss" scoped>
.search-menu-trigger {
  position: relative;
  display: flex;
  align-items: center;
}

.search-menu {
  display: flex;
  flex-direction: column;
  min-height: 420px;
}

.search-menu__search {
  padding: 16px 16px 12px;

  :deep(.el-input__wrapper) {
    border-radius: 10px;
    box-shadow: 0 0 0 1px var(--el-border-color-lighter) inset;
  }

  :deep(.el-input__wrapper.is-focus) {
    box-shadow: 0 0 0 1px var(--el-color-primary) inset;
  }
}

.search-menu__content {
  flex: 1;
  min-height: 280px;
  padding: 0 12px;
}

.search-menu__placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 280px;
  padding: 0 24px;
  text-align: center;
}

.search-menu__placeholder-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  margin-bottom: 14px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border-radius: 14px;
}

.search-menu__placeholder-title {
  margin: 0 0 6px;
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.search-menu__placeholder-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

/* 分组标题：动作 / 菜单 / 最近访问 */
.search-menu__group {
  padding: 10px 12px 4px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.4px;
  color: var(--el-text-color-placeholder);
}

.search-menu__list {
  padding: 4px 4px 8px;
}

.search-menu__item {
  display: flex;
  gap: 12px;
  align-items: center;
  height: 52px;
  padding: 0 10px;
  margin-bottom: 4px;
  cursor: pointer;
  border-radius: 8px;
  transition:
    background-color 0.2s ease,
    color 0.2s ease,
    box-shadow 0.2s ease;

  &:last-child {
    margin-bottom: 0;
  }

  &:hover,
  &.is-active {
    background-color: var(--el-color-primary-light-9);
  }

  &.is-active {
    box-shadow: inset 0 0 0 1px var(--el-color-primary-light-7);

    .search-menu__item-title {
      color: var(--el-color-primary);
      font-weight: 500;
    }

    .search-menu__item-icon {
      color: var(--el-color-primary);
      background-color: var(--el-color-primary-light-8);
    }
  }
}

.search-menu__item-icon {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  color: var(--el-text-color-secondary);
  background-color: var(--el-fill-color-light);
  border-radius: 8px;
  transition:
    background-color 0.2s ease,
    color 0.2s ease;
}

.search-menu__item-meta {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  line-height: 1.3;
}

.search-menu__item-title {
  overflow: hidden;
  font-size: 14px;
  color: var(--el-text-color-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.search-menu__item-path {
  overflow: hidden;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.search-menu__item-enter {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

.search-menu__item--loading {
  cursor: default;
  pointer-events: none;
  opacity: 0.65;
}

/* 命中高亮：关键字片段用主题色 mark */
.search-menu__hit {
  padding: 0 1px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border-radius: 2px;
}

/* 动作徽标：普通动作 / 危险动作（danger 色） */
.search-menu__badge {
  flex-shrink: 0;
  padding: 2px 8px;
  font-size: 11px;
  line-height: 1.4;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border: 1px solid var(--el-color-primary-light-7);
  border-radius: 999px;
  white-space: nowrap;

  &.is-danger {
    color: var(--el-color-danger);
    background: var(--el-color-danger-light-9);
    border-color: var(--el-color-danger-light-7);
  }
}

/* 空态「清空关键字」按钮 */
.search-menu__clear {
  margin-top: 14px;
  padding: 6px 18px;
  font-size: 13px;
  color: var(--el-color-primary);
  cursor: pointer;
  background: transparent;
  border: 1px solid var(--el-color-primary-light-7);
  border-radius: 8px;
  transition: background-color 0.2s ease;

  &:hover {
    background: var(--el-color-primary-light-9);
  }
}

/* 业务源结果截断提示 */
.search-menu__truncated {
  padding: 6px 12px 10px;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
  text-align: center;
}

.search-menu__footer {
  display: flex;
  gap: 18px;
  align-items: center;
  justify-content: center;
  padding: 10px 16px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-lighter);
  border-top: 1px solid var(--el-border-color-lighter);
}

.search-menu__shortcut {
  display: inline-flex;
  gap: 4px;
  align-items: center;
  white-space: nowrap;

  kbd {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 20px;
    height: 20px;
    padding: 0 5px;
    font-family: inherit;
    font-size: 11px;
    line-height: 1;
    color: var(--el-text-color-regular);
    background: var(--el-bg-color);
    border: 1px solid var(--el-border-color);
    border-radius: 4px;
    box-shadow: 0 1px 0 var(--el-border-color-lighter);
  }
}
</style>

<style lang="scss">
.search-menu-dialog {
  .el-dialog {
    overflow: hidden;
    border-radius: 12px;
    box-shadow: 0 12px 40px rgb(0 0 0 / 12%);
  }

  .el-dialog__header {
    display: none;
  }

  .el-dialog__body {
    padding: 0;
  }
}
</style>
