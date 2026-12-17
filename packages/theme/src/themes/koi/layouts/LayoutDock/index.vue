<template>
  <!-- 悬浮 Dock 布局：内容整页铺满，一级菜单收进底部悬浮玻璃 Dock；
       二级为 Dock 上方竖列方形卡片，三级及以上为横排小卡片（见 DockCards.vue） -->
  <div class="layout-dock-host" :class="{ 'is-minimal': dockMode === 'minimal', 'is-island': isIsland, 'is-macos': isMacos }">
    <div class="layout-dock-body">
      <el-header v-if="dockHeaderShown" class="layout-header">
        <Logo :layout="globalStore.layout" class="flex-shrink-0" />
        <Header class="header m-l-8px" />
      </el-header>
      <div class="layout-dock-main-wrap">
        <Main class="layout-dock-main" />
      </div>
    </div>

    <!-- 悬浮 Dock：弹层 + 磁贴条 -->
    <div v-if="globalStore.dockShown" ref="dockRootRef" class="dock-root" :class="`is-${globalStore.dockPosition}`" @mouseenter="enterDock" @mouseleave="leaveDock">
      <!-- 折叠悬停垫：peek 时兜住整片坞区（dock-root 本体 pointer-events:none），
           把手卸载后鼠标移向磁贴条途中命中链不断，避免「刚显出就缩回」的振荡 -->
      <div v-if="globalStore.dockCollapsed && peek" class="dock-peek-pad" aria-hidden="true"></div>
      <transition name="dock-popup">
        <div v-if="openMenu && dockVisible" ref="popupRef" class="dock-popup" :style="popupShiftStyle">
          <!-- 二级：竖列方形卡片 -->
          <div class="dock-col">
            <div v-for="item in openMenuChildren" :key="item.path" class="dock-col-cell">
              <el-tooltip :content="titleOf(item)" :placement="cardTooltipPlacement" :show-after="300">
                <button type="button" class="dock-card koi-nav-item" :class="cardClass(item)" :aria-label="titleOf(item)" :aria-current="cardClass(item)['is-active-leaf'] ? 'page' : undefined" :aria-expanded="hasChildren(item) ? expandedPaths.includes(String(item.path)) : undefined" @click="handleCardClick(item)">
                  <ReIcon :name="item.meta?.icon || menuDefaultIcon" size="20" />
                  <span v-if="dockMode === 'minimal'" class="dock-card-label">{{ titleOf(item) }}</span>
                  <i v-if="hasChildren(item)" class="dock-card-dot" />
                </button>
              </el-tooltip>
            </div>
          </div>
          <!-- 三级及以上：横排小卡片 -->
          <DockCards
            v-if="expandedL2"
            :items="visibleChildren(expandedL2)"
            :depth="3"
            :expanded-paths="expandedPaths"
            :active-menu="activeMenu"
            :menu-default-icon="menuDefaultIcon"
            :show-labels="dockMode === 'minimal'"
            @toggle="handleToggle"
            @navigate="handleNavigate"
          />
        </div>
      </transition>

      <!-- 岛式气泡：磁贴条带缺口遮罩，气泡必须与条同级（放条内会被遮罩裁掉）；x 由脚本按当前项测量 -->
      <transition name="dock-bubble">
        <span v-if="islandBubbleVisible && dockVisible" class="dock-bubble" aria-hidden="true">
          <ReIcon :name="bubbleIcon" size="24" />
        </span>
      </transition>

      <!-- 磁贴条折叠/展开动画：收起时向所在边缘滑出消隐，恢复时滑回；把手弹出/缩回 -->
      <transition name="dock-bar">
        <div v-show="dockVisible" ref="barRef" class="dock-bar" :class="{ 'is-scatter': dockMode === 'existing' && globalStore.dockTileStyle === 'scatter', 'is-island': isIsland, 'is-macos': isMacos, 'has-bubble': islandBubbleVisible && dockVisible, 'is-peek': isPeekPreview }">
          <div
            class="dock-items"
            role="toolbar"
            :aria-label="t('themeConfig.interface.dockToolbarLabel')"
            @scroll.passive="onItemsScroll"
            @mouseenter="captureMagnifyCenters"
            @mousemove="onDockPointerMove"
            @mouseleave="resetMagnify"
            @keydown="onDockKeydown"
            @focusout="onDockFocusOut"
          >
            <el-tooltip
              v-for="item in topLevelMenus"
              :key="item.path"
              :content="titleOf(item)"
              :placement="tileTooltipPlacement" :show-after="300"
            >
              <button
                type="button"
                class="dock-tile koi-nav-item"
                :class="tileClass(item)"
                :aria-label="titleOf(item)"
                :aria-expanded="hasChildren(item) ? openMenuPath === String(item.path) : undefined"
                :tabindex="tileTabindex(item)"
                :data-dock-path="item.path"
                :ref="(el: Element | ComponentPublicInstance | null) => setTileRef(item.path, el)"
                @click="handleTileClick(item)"
                @mouseenter="handleTileHover(item)"
                @focus="onTileFocus(item)"
              >
                <ReIcon :name="item.meta?.icon || menuDefaultIcon" size="20" />
                <span v-if="dockMode === 'minimal' || isIsland || isMacos" class="dock-tile-label">{{ titleOf(item) }}</span>
              </button>
            </el-tooltip>
          </div>

          <!-- 悬浮坞专属配置：条尾齿轮按钮 + popover，就地调整悬浮导航配置（无需进设置抽屉） -->
          <el-popover :placement="configPopoverPlacement" :width="272" trigger="click" popper-class="dock-config-popover">
            <template #reference>
              <button type="button" class="dock-config" :aria-label="t('themeConfig.interface.dockConfig')">
                <el-icon :size="16"><Setting /></el-icon>
              </button>
            </template>
            <div class="dock-config-panel">
              <div class="dock-config-title">{{ t("themeConfig.interface.dockSection") }}</div>
              <DockDisplaySettings />
              <div class="dock-config-row">
                <span class="dock-config-label">{{ t("themeConfig.interface.dockPosition.label") }}</span>
                 <ReSegmented
                  v-model="dockPositionModel"
                  size="small"
                  :options="[
                    { label: t('themeConfig.interface.dockPosition.top'), value: 'top' },
                    { label: t('themeConfig.interface.dockPosition.bottom'), value: 'bottom' },
                    { label: t('themeConfig.interface.dockPosition.left'), value: 'left' },
                    { label: t('themeConfig.interface.dockPosition.right'), value: 'right' }
                  ]"
                />
              </div>
              <div v-if="dockMode === 'existing'" class="dock-config-row">
                <span class="dock-config-label">{{ t("themeConfig.interface.dockTileStyle.label") }}</span>
                 <ReSegmented
                  v-model="dockTileStyleModel"
                  size="small"
                  :options="[
                    { label: t('themeConfig.interface.dockTileStyle.aggregate'), value: 'aggregate' },
                    { label: t('themeConfig.interface.dockTileStyle.scatter'), value: 'scatter' }
                  ]"
                />
              </div>
              <div class="dock-config-row">
                <span class="dock-config-label">{{ t("themeConfig.switchBlocks.dockHoverOpen.title") }}</span>
                 <ReSegmented
                  v-model="dockHoverOpenModel"
                  size="small"
                  :options="[
                    { label: t('themeConfig.interface.switchOn'), value: true },
                    { label: t('themeConfig.interface.switchOff'), value: false }
                  ]"
                />
              </div>
              <div class="dock-config-row">
                <span class="dock-config-label">{{ t("themeConfig.switchBlocks.dockHoverPeek.title") }}</span>
                 <ReSegmented
                  v-model="dockHoverPeekModel"
                  size="small"
                  :options="[
                    { label: t('themeConfig.interface.switchOn'), value: true },
                    { label: t('themeConfig.interface.switchOff'), value: false }
                  ]"
                />
              </div>
            </div>
          </el-popover>

          <!-- 折叠按钮：点击收起 Dock（缩为边缘角落把手，悬停显出、点把手恢复） -->
          <button
            v-if="!globalStore.dockCollapsed"
            type="button"
            class="dock-fold"
            :aria-label="t('themeConfig.interface.dockCollapse')"
            :title="t('themeConfig.interface.dockCollapse')"
            @click="collapseDock"
          >
            <el-icon :size="16"><Fold /></el-icon>
          </button>
        </div>
      </transition>

      <!-- 折叠把手：Dock 折叠时缩至所在边缘角落。常驻不随 peek 卸载——
           若 mouseenter 即卸载，点击会落在空处，「点击恢复」永远点不中（实测缺陷） -->
      <transition name="dock-handle">
        <button
          v-if="globalStore.dockCollapsed"
          type="button"
          class="dock-handle"
          :class="`is-${globalStore.dockPosition}`"
          :aria-label="t('themeConfig.interface.dockRestore')"
          :title="t('themeConfig.interface.dockRestore')"
          :aria-expanded="false"
          @click="restoreDock"
          @mouseenter="enterDock"
        >
          <el-icon :size="18"><Menu /></el-icon>
        </button>
      </transition>
    </div>
  </div>
</template>

<script setup lang="ts" name="LayoutDock">
import Header from "@repo/theme/koi/layouts/components/Header/index.vue";
import Logo from "@repo/theme/koi/layouts/components/Logo/index.vue";
import Main from "@repo/theme/koi/layouts/components/Main/index.vue";
import DockCards from "./DockCards.vue";
import DockDisplaySettings from "./DockDisplaySettings.vue";
import { useDockPreferences } from "./useDockPreferences";
import { computed, ref, watch, nextTick, onMounted, onBeforeUnmount, type ComponentPublicInstance } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import useAuthStore from "@repo/pinia/modules/auth";
import useGlobalStore from "@repo/pinia/modules/global";
import { getMenuLanguage } from "@repo/languages";
import { HOME_URL, resolveMenuDefaultIcon } from "@repo/config";
import { msgWarning } from "@repo/core";
import { Menu, Fold, Setting } from "@element-plus/icons-vue";
import type { Placement } from "element-plus";

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const globalStore = useGlobalStore();
const { t } = useI18n();
const { mode: dockMode, headerShown: dockHeaderShown } = useDockPreferences();

// 缺省菜单图标：菜单未配置 meta.icon 时兜底，避免图标位空白
const menuDefaultIcon = resolveMenuDefaultIcon();

/** 顶级菜单[第一层级] */
const topLevelMenus = computed(() => authStore.showMenuList.filter((item: any) => item.meta?.isVisible == "1"));

/** 当前激活路由（与其它布局同口径：优先 meta.activeMenu） */
const activeMenu = computed(() => (route.meta?.activeMenu ? route.meta.activeMenu : route.path) as string);

const titleOf = (item: any) => getMenuLanguage(item.meta?.title);

const hasChildren = (item: any) =>
  !!(item.children?.length && item.children.some((c: any) => c.meta?.isVisible == "1"));

const visibleChildren = (item: any) => (item.children || []).filter((c: any) => c.meta?.isVisible == "1");

/** 当前路由是否落在该项子树内（path 优先，name 兜底动态参数路由） */
const containsActive = (menu: any, target: string): boolean => {
  if (String(menu.path) === String(target)) return true;
  if (menu.name && String(menu.name) === String(route.name)) return true;
  if (menu.children?.length) {
    for (const child of menu.children) {
      if (containsActive(child, target)) return true;
    }
  }
  return false;
};

/** 当前激活的顶级菜单（按 path 标识：静态菜单没有 meta.menuId，按 menuId 比较会全量误命中） */
const activeTopPath = computed(() => {
  for (const item of topLevelMenus.value) {
    if (containsActive(item, activeMenu.value)) return String(item.path);
  }
  return undefined;
});

// ==================== 弹层与展开链 ====================

/** 当前弹出面板的顶级菜单 path（与激活标识同口径） */
const openMenuPath = ref<string | null>(null);
/** 展开链：各级已展开项的 path（单链，uniqueOpened 语义） */
const expandedPaths = ref<string[]>([]);
const openMenu = computed(() =>
  topLevelMenus.value.find((item: any) => String(item.path) === openMenuPath.value) || null
);

const openMenuChildren = computed(() => (openMenu.value ? visibleChildren(openMenu.value) : []));

/** 二级里当前展开的那一项（其子级渲染为横排小卡片） */
const expandedL2 = computed(() => openMenuChildren.value.find((item: any) => expandedPaths.value.includes(String(item.path))) || null);

// ==================== 弹层锚定：跟随点击的磁贴 ====================

const popupRef = ref<HTMLElement | null>(null);
/** 各磁贴 DOM 引用：计算弹层锚点用 */
const tileEls = new Map<string, HTMLElement>();
const setTileRef = (path: unknown, el: Element | ComponentPublicInstance | null) => {
  if (el instanceof HTMLElement) tileEls.set(String(path), el);
  else tileEls.delete(String(path));
};

const isVerticalDock = () => globalStore.dockPosition === "left" || globalStore.dockPosition === "right";

// ==================== 岛式模式：跟随当前项的气泡 + 条上缺口 ====================

/** 岛式布局：条上沿按当前项开缺口，气泡抬到缺口里；左右坞不显示气泡，用渐变激活卡代替 */
const isIsland = computed(() => dockMode.value === "island");
const verticalDock = computed(() => isVerticalDock());
/** 气泡跟随项：优先弹层打开项，其次当前路由所在顶级菜单 */
const bubblePath = computed(() => openMenuPath.value ?? activeTopPath.value ?? "");
const bubbleItem = computed(
  () => topLevelMenus.value.find((item: any) => String(item.path) === bubblePath.value) || null
);
const bubbleIcon = computed(() => bubbleItem.value?.meta?.icon || menuDefaultIcon);
const islandBubbleVisible = computed(() => isIsland.value && !verticalDock.value && !!bubbleItem.value);

/** 气泡中心相对坞区左缘的像素位置：直接写到 CSS 变量，避免逐帧触发组件重渲染。
 *  坞区（底/顶）铺满视口、磁贴条居中，两者左缘不一致：气泡用坞区坐标，缺口用磁贴条坐标。 */
const barRef = ref<HTMLElement | null>(null);
let barOffset = 0;
const setBubbleX = (value: number) => {
  dockRootRef.value?.style.setProperty("--dock-bubble-x", `${value}px`);
  barRef.value?.style.setProperty("--dock-notch-x", `${value - barOffset}px`);
};
let bubbleRaf = 0;
let bubbleCurrent = 0;
let bubbleTarget = 0;
let bubbleVelocity = 0;

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

const stopBubble = () => {
  if (bubbleRaf) cancelAnimationFrame(bubbleRaf);
  bubbleRaf = 0;
};

/** 弹簧跟随：气泡与缺口用同一个变量，逐帧更新才能同步滑动（CSS 变量本身不可过渡） */
const runBubble = () => {
  const step = () => {
    const accel = (bubbleTarget - bubbleCurrent) * 0.16 - bubbleVelocity * 0.42;
    bubbleVelocity += accel;
    bubbleCurrent += bubbleVelocity;
    setBubbleX(bubbleCurrent);
    if (Math.abs(bubbleTarget - bubbleCurrent) > 0.3 || Math.abs(bubbleVelocity) > 0.3) {
      bubbleRaf = requestAnimationFrame(step);
      return;
    }
    bubbleCurrent = bubbleTarget;
    bubbleVelocity = 0;
    setBubbleX(bubbleCurrent);
    bubbleRaf = 0;
  };
  bubbleRaf = requestAnimationFrame(step);
};

let bubbleWasVisible = false;

/** 测量当前项中心并驱动气泡；切换布局/位置/显隐时重新对位 */
const syncBubble = (animate = true) => {
  if (!islandBubbleVisible.value || !dockVisible.value) {
    bubbleWasVisible = false;
    return;
  }
  const root = dockRootRef.value;
  const tile = bubblePath.value ? tileEls.get(bubblePath.value) : undefined;
  if (!root || !tile || !root.offsetWidth) return;
  const rootRect = root.getBoundingClientRect();
  const tileRect = tile.getBoundingClientRect();
  const barRect = barRef.value?.getBoundingClientRect();
  barOffset = barRect ? barRect.left - rootRect.left : 0;
  bubbleTarget = tileRect.left + tileRect.width / 2 - rootRect.left;
  // 刚进入岛式（气泡从无到有）直接落在目标位，不从左缘滑入
  const shouldAnimate = animate && bubbleWasVisible;
  bubbleWasVisible = true;
  if (!shouldAnimate || prefersReducedMotion()) {
    stopBubble();
    bubbleCurrent = bubbleTarget;
    bubbleVelocity = 0;
    setBubbleX(bubbleCurrent);
    return;
  }
  if (!bubbleRaf) runBubble();
};

/** 岛式：磁贴条横向滚动时让气泡与缺口跟随当前项（滚动中直接对齐，不做弹簧） */
const onItemsScroll = () => {
  if (isIsland.value) syncBubble(false);
};

// ==================== 放大形态（dockMode=macos）：指针邻近放大 ====================

/** macOS Dock 观感：光标附近的磁贴放大并向上抬起，远离按平方衰减回落；
 *  激活项不用色块，只在下方显示「运行中」小点，与系统坞一致。 */
const isMacos = computed(() => dockMode.value === "macos");
/** 影响半径与最大放大倍数：半径约等于 2 个磁贴宽，缩放上限 1.42（同 macOS 手感） */
const MACOS_RANGE = 116;
const MACOS_AMPLITUDE = 0.42;
/** 放大基准在轴上的中心（进入坞时缓存一次）：磁贴放大不改轴中心，缓存可避免逐帧读跨缩放矩形 */
const magnifyCenters = new Map<string, number>();
let magnifyRaf = 0;
let magnifyPointer: { x: number; y: number } | null = null;

const captureMagnifyCenters = () => {
  if (!isMacos.value) return;
  magnifyCenters.clear();
  const vertical = isVerticalDock();
  tileEls.forEach((el, path) => {
    const rect = el.getBoundingClientRect();
    magnifyCenters.set(path, vertical ? rect.top + rect.height / 2 : rect.left + rect.width / 2);
  });
};

const applyMagnify = () => {
  magnifyRaf = 0;
  const pointer = magnifyPointer;
  if (!pointer) return;
  const vertical = isVerticalDock();
  tileEls.forEach((el, path) => {
    const center = magnifyCenters.get(path);
    if (center == null) return;
    const distance = Math.abs((vertical ? pointer.y : pointer.x) - center);
    const falloff = Math.max(0, 1 - distance / MACOS_RANGE);
    // 命中半径外不再写样式：20+ 磁贴时逐帧给全部元素写自定义属性会白白触发样式重算
    if (falloff <= 0) {
      if (el.style.getPropertyValue("--dock-mag")) {
        el.style.removeProperty("--dock-mag");
        el.style.removeProperty("--dock-lift");
      }
      return;
    }
    const scale = 1 + MACOS_AMPLITUDE * falloff * falloff;
    // 以磁贴靠近坞中心的一侧为基准放大：底坞向上长、顶坞向下长
    const lift = (scale - 1) * 30;
    el.style.setProperty("--dock-mag", scale.toFixed(3));
    el.style.setProperty("--dock-lift", lift.toFixed(1));
  });
};

/** 指针在坞内移动：合并到一帧执行，避免每个 mousemove 都降级成多次样式写入 */
const onDockPointerMove = (event: MouseEvent): void => {
  if (!isMacos.value || prefersReducedMotion()) return;
  if (!magnifyCenters.size) captureMagnifyCenters();
  magnifyPointer = { x: event.clientX, y: event.clientY };
  if (!magnifyRaf) magnifyRaf = requestAnimationFrame(applyMagnify);
};

/** 指针离开坞：清掉逐项变量，回到基础尺寸 */
const resetMagnify = (): void => {
  magnifyPointer = null;
  if (magnifyRaf) {
    cancelAnimationFrame(magnifyRaf);
    magnifyRaf = 0;
  }
  magnifyCenters.clear();
  tileEls.forEach((el) => {
    el.style.removeProperty("--dock-mag");
    el.style.removeProperty("--dock-lift");
  });
};

/** 形态/坞位切换后清理放大残留：hover 中切走时 --dock-mag 会留在磁贴上，
 *  再切回放大形态会先以旧倍率闪一帧。 */
watch(dockMode, () => {
  resetMagnify();
});

// ==================== 键盘：roving tabindex + 坞内漫游 + 焦点放大 ====================

/** 当前键盘停留的磁贴：只在坞内移动时记录，供 roving tabindex 决定唯一的 tabindex=0 */
const focusedPath = ref<string | null>(null);

/** roving tabindex：始终只有一个磁贴可 Tab 进入（优先键盘停留项，其次当前页所在项，最后首个） */
const tileTabindex = (item: any): number => {
  if (focusedPath.value) return String(item.path) === focusedPath.value ? 0 : -1;
  const target = activeTopPath.value ?? String(topLevelMenus.value[0]?.path ?? "");
  return String(item.path) === target ? 0 : -1;
};

/** 焦点落到磁贴：记录停留项，并在放大形态下按焦点位置放大（键盘与鼠标同一套手感） */
const onTileFocus = (item: any): void => {
  focusedPath.value = String(item.path);
  if (!isMacos.value || prefersReducedMotion()) return;
  const el = tileEls.get(String(item.path));
  if (!el) return;
  if (!magnifyCenters.size) captureMagnifyCenters();
  const rect = el.getBoundingClientRect();
  magnifyPointer = isVerticalDock() ? { x: 0, y: rect.top + rect.height / 2 } : { x: rect.left + rect.width / 2, y: 0 };
  if (!magnifyRaf) magnifyRaf = requestAnimationFrame(applyMagnify);
};

/** 焦点移出坞：清停留项（roving 回到默认项），放大一起复位 */
const onDockFocusOut = (event: FocusEvent): void => {
  const next = event.relatedTarget as Node | null;
  if (next && (event.currentTarget as HTMLElement).contains(next)) return;
  focusedPath.value = null;
  resetMagnify();
};

/** 坞内方向键：←/→（竖向坞为 ↑/↓）逐个移动焦点，Home/End 到首/末，焦点即放大 */
const onDockKeydown = (event: KeyboardEvent): void => {
  const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];
  if (!keys.includes(event.key)) return;
  const tilesEls = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(".dock-tile")];
  if (tilesEls.length < 2) return;
  const current = tilesEls.findIndex((el) => el === document.activeElement);
  let next = current;
  if (event.key === "Home") next = 0;
  else if (event.key === "End") next = tilesEls.length - 1;
  else {
    const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
    const base = current < 0 ? 0 : current;
    next = (base + (forward ? 1 : -1) + tilesEls.length) % tilesEls.length;
  }
  event.preventDefault();
  tilesEls[next]?.focus({ preventScroll: false });
  tilesEls[next]?.scrollIntoView({ block: "nearest", inline: "nearest" });
};

/** 弹层相对居中位的偏移：底/顶坞走横向（left），左右坞走纵向（top） */const popupShift = ref(0);
const popupShiftStyle = computed(() =>
  isVerticalDock() ? { top: `${popupShift.value}px` } : { left: `${popupShift.value}px` }
);

/** 磁贴中心在锚定轴上的坐标（左右坞取纵向，底/顶坞取横向） */
const tileCenterOnAxis = (path: string): number | null => {
  const tile = tileEls.get(path);
  if (!tile) return null;
  const rect = tile.getBoundingClientRect();
  return isVerticalDock() ? rect.top + rect.height / 2 : rect.left + rect.width / 2;
};

/** 弹层渲染前先按磁贴位置同步预算偏移，避免先闪现在居中位再跳动 */
const presetPopupShift = () => {
  const center = openMenuPath.value ? tileCenterOnAxis(openMenuPath.value) : null;
  if (center == null) {
    popupShift.value = 0;
    return;
  }
  popupShift.value = center - (isVerticalDock() ? window.innerHeight : window.innerWidth) / 2;
};

/** 弹层渲染后按实际尺寸夹取偏移，保证不越出视口（弹层比视口还宽时居中） */
const updatePopupShift = async () => {
  if (!openMenuPath.value) return;
  await nextTick();
  const popup = popupRef.value;
  const center = openMenuPath.value ? tileCenterOnAxis(openMenuPath.value) : null;
  if (!popup || center == null) return;
  const size = popup.getBoundingClientRect()[isVerticalDock() ? "height" : "width"];
  const viewport = isVerticalDock() ? window.innerHeight : window.innerWidth;
  const min = 8 + size / 2 - viewport / 2;
  const max = viewport / 2 - 8 - size / 2;
  const desired = center - viewport / 2;
  popupShift.value = min > max ? 0 : Math.min(Math.max(desired, min), max);
};

watch(openMenuPath, path => {
  if (!path) {
    popupShift.value = 0;
    return;
  }
  presetPopupShift();
  updatePopupShift();
});

// 展开链变化（如出现第三级横排卡片）会改变弹层尺寸，需要重新夹取
watch(expandedPaths, () => {
  if (openMenuPath.value) updatePopupShift();
});

watch(
  [() => globalStore.dockPosition, dockMode],
  () => {
    if (!openMenuPath.value) return;
    presetPopupShift();
    updatePopupShift();
  }
);

/**
 * 切换某项的展开状态（任意层级通用）：
 * 展开 → 保留其祖先链并加入自身；收起 → 截断到其父级为止。
 */
const handleToggle = (item: any) => {
  if (isPeekPreview.value) return; // 折叠预览态：仅展示，不可交互
  const ancestors: string[] = [];
  const walk = (items: any[], trail: string[]): boolean => {
    for (const it of items) {
      if (String(it.path) === String(item.path)) {
        ancestors.push(...trail);
        return true;
      }
      if (it.children?.length && walk(it.children, [...trail, String(it.path)])) return true;
    }
    return false;
  };
  walk(openMenuChildren.value, []);

  const isOpen = expandedPaths.value.includes(String(item.path));
  expandedPaths.value = isOpen ? ancestors : [...ancestors, String(item.path)];
};

/** 点击二级卡片：有子级展开/收起，无子级直接跳转 */
const handleCardClick = (item: any) => {
  if (hasChildren(item)) handleToggle(item);
  else handleNavigate(item);
};

/** 跳转（外链校验与其它布局同口径） */
const handleNavigate = (item: any) => {
  if (isPeekPreview.value) return; // 折叠预览态：仅展示，不可跳转
  if (item.meta?.linkUrl) {
    if (/^https?:\/\//.test(item.meta?.linkUrl)) {
      window.open(item.meta.linkUrl, "_blank");
      return;
    }
    msgWarning("非正确链接地址，禁止跳转");
    return;
  }
  router.push({ path: item.path });
};

/** 当前弹层是否由鼠标悬停展开（首次点击转为常驻，不立即收起） */
const hoverOpened = ref(false);

/**
 * 鼠标经过一级磁贴自动展开二级弹层（dockHoverOpen，默认开启）。
 * 注意：只新增弹层、不卸载磁贴自身（dock-handle 前车之鉴——hover 目标
 * 若在 mouseenter 里被卸载，事件链断裂，交互会失效）。
 */
const handleTileHover = (item: any) => {
  if (isPeekPreview.value) return; // 折叠预览态：仅展示，不展开弹层
  if (!globalStore.dockHoverOpen) return;
  if (!hasChildren(item)) return;
  const tilePath = String(item.path);
  if (openMenuPath.value === tilePath) return;
  openMenuPath.value = tilePath;
  hoverOpened.value = true;
  expandActiveChain();
};

/** 点击 Dock 磁贴 */
const handleTileClick = (item: any) => {
  if (isPeekPreview.value) return; // 折叠预览态：仅展示，不可点击（要用导航先点把手恢复常驻）
  if (item.meta?.linkUrl) {
    if (/^https?:\/\//.test(item.meta?.linkUrl)) {
      window.open(item.meta.linkUrl, "_blank");
      return;
    }
    msgWarning("非正确链接地址，禁止跳转");
    return;
  }

  const tilePath = String(item.path);

  // 叶子：直接跳转，顺带收起弹层
  if (!hasChildren(item)) {
    openMenuPath.value = null;
    hoverOpened.value = false;
    router.push({ path: item.path || HOME_URL });
    return;
  }

  // 分支磁贴：切换弹层；打开时把当前路由所在的链路预先展开。
  // 悬停展开的弹层首次点击转为常驻（不收起），再次点击才收起。
  if (openMenuPath.value === tilePath) {
    if (hoverOpened.value) {
      hoverOpened.value = false;
      return;
    }
    openMenuPath.value = null;
    return;
  }
  openMenuPath.value = tilePath;
  hoverOpened.value = false;
  expandActiveChain();
};

/** 弹层打开时，沿当前激活路由把所在链路展开（刷新/切回后定位不丢） */
const expandActiveChain = () => {
  const chain: string[] = [];
  const walk = (items: any[], trail: string[]): boolean => {
    for (const it of items) {
      if (String(it.path) === String(activeMenu.value)) {
        chain.push(...trail);
        return true;
      }
      if (it.children?.length && walk(it.children, [...trail, String(it.path)])) return true;
    }
    return false;
  };
  walk(openMenuChildren.value, []);
  expandedPaths.value = chain;
};

// 路由变化：弹层打开时同步展开链；切到其它顶级菜单则收起弹层
watch(activeMenu, () => {
  if (!openMenuPath.value) return;
  if (openMenuPath.value !== activeTopPath.value) {
    openMenuPath.value = null;
    hoverOpened.value = false;
    return;
  }
  if (openMenuPath.value === activeTopPath.value) expandActiveChain();
});

// 关闭「悬停展开」时立即收起当前弹层：弹层一旦打开就会常驻（悬停/点击打开皆然），
// 不收起的话鼠标划过仍看得到，看起来像配置没生效；重新开启不自动恢复弹层
watch(
  () => globalStore.dockHoverOpen,
  v => {
    if (!v && openMenuPath.value) {
      openMenuPath.value = null;
      hoverOpened.value = false;
    }
  }
);

// 关闭「折叠悬停预览」时立即结束当前预览态（坞体缩回角落把手）
watch(
  () => globalStore.dockHoverPeek,
  v => {
    if (!v) peek.value = false;
  }
);

// ==================== 高亮类名 ====================

const tileClass = (item: any) => {
  const path = String(item.path);
  const isOpen = openMenuPath.value === path;
  // 点击即激活——弹层打开期间被点磁贴保持激活态，其余磁贴（含原激活）
  // 转为未激活；弹层收起后回到路由驱动的激活态
  return {
    "is-active": isOpen || (!openMenuPath.value && activeTopPath.value === path),
    "is-open": isOpen
  };
};

const cardClass = (item: any) => {
  const leafActive =
    String(item.path) === String(activeMenu.value) ||
    (item.name && String(item.name) === String(route.name));
  return {
    "is-branch": hasChildren(item),
    "is-expanded": expandedPaths.value.includes(String(item.path)),
    "is-active-leaf": leafActive,
    "is-active-chain": !leafActive && containsActive(item, activeMenu.value)
  };
};

// ==================== 折叠收缩（悬停显出 / 点击恢复） ====================

/** 折叠后的悬停显出态：鼠标经过把手或坞体时临时展开 */
const peek = ref(false);
/** 折叠时坞体是否显示（未折叠常显；折叠后仅悬停显出） */
const dockVisible = computed(() => !globalStore.dockCollapsed || peek.value);

/** 折叠预览态：折叠期间悬停显出的导航仅作预览，磁贴/卡片不可点击（要用导航先点把手恢复常驻） */
const isPeekPreview = computed(() => globalStore.dockCollapsed && peek.value);

// 岛式气泡对位：当前项、坞显隐、位置或菜单数量变化后重新测量（弹簧动画由 syncBubble 驱动）
watch(
  [bubblePath, islandBubbleVisible, () => globalStore.dockPosition, () => globalStore.dockShown, () => topLevelMenus.value.length, dockVisible],
  () => nextTick(() => syncBubble(true))
);

/** 悬停显出（peek）：受「折叠悬停预览」配置控制，关闭后折叠态不随悬停展开，仅点击把手恢复 */
const enterDock = () => {
  if (globalStore.dockHoverPeek) peek.value = true;
};

/** 离开坞区：结束悬停显出态 */
const leaveDock = () => {
  peek.value = false;
};

/** 点击把手：恢复常驻 Dock */
const restoreDock = () => {
  globalStore.setGlobalState("dockCollapsed", false);
  peek.value = false;
};

/** 点击 Dock 条上的折叠按钮：收起为边缘角落把手（悬停显出，点把手恢复） */
const collapseDock = () => {
  globalStore.setGlobalState("dockCollapsed", true);
  peek.value = false;
};

/** 磁贴提示气泡方向跟随 Dock 位置（左右坞时朝空白侧弹出） */
const tileTooltipPlacement = computed(() =>
  globalStore.dockPosition === "left" ? "right" : globalStore.dockPosition === "right" ? "left" : "top"
);
/** 二级卡片提示气泡方向：右侧坞朝左弹，其余朝右弹 */
const cardTooltipPlacement = computed(() => (globalStore.dockPosition === "right" ? "left" : "right"));

/** 配置 popover 弹出方向：朝页面空白侧（底坞向上、顶坞向下、左右坞朝页心） */
const configPopoverPlacement = computed(() => {
  const map: Record<string, Placement> = { bottom: "top", top: "bottom", left: "right", right: "left" };
  return map[globalStore.dockPosition] || "top";
});

// ==================== 悬浮坞专属配置 popover（与设置抽屉同源读写全局配置） ====================

const dockPositionModel = computed({
  get: () => globalStore.dockPosition,
  set: (v: string) => globalStore.setGlobalState("dockPosition", v)
});

const dockTileStyleModel = computed({
  get: () => globalStore.dockTileStyle,
  set: (v: string) => globalStore.setGlobalState("dockTileStyle", v)
});

const dockHoverOpenModel = computed({
  get: () => globalStore.dockHoverOpen,
  set: (v: boolean) => globalStore.setGlobalState("dockHoverOpen", v)
});

const dockHoverPeekModel = computed({
  get: () => globalStore.dockHoverPeek,
  set: (v: boolean) => globalStore.setGlobalState("dockHoverPeek", v)
});

// ==================== 关闭交互（点空白 / Esc） ====================

const dockRootRef = ref<HTMLElement | null>(null);

const onDocMouseDown = (e: MouseEvent) => {
  if (!openMenuPath.value) return;
  if (dockRootRef.value && !dockRootRef.value.contains(e.target as Node)) {
    openMenuPath.value = null;
    hoverOpened.value = false;
  }
};

const onKeydown = (e: KeyboardEvent) => {
  if (e.key === "Escape" && openMenuPath.value) {
    openMenuPath.value = null;
    hoverOpened.value = false;
  }
};

const onWindowResize = () => {
  if (openMenuPath.value) updatePopupShift();
  syncBubble(false);
};

onMounted(() => {
  document.addEventListener("mousedown", onDocMouseDown);
  document.addEventListener("keydown", onKeydown);
  window.addEventListener("resize", onWindowResize);
  // 首帧磁贴宽度就位后再对位，避免气泡从坞区左缘滑入
  nextTick(() => syncBubble(false));
});

onBeforeUnmount(() => {
  document.removeEventListener("mousedown", onDocMouseDown);
  document.removeEventListener("keydown", onKeydown);
  window.removeEventListener("resize", onWindowResize);
  stopBubble();
});
</script>

<style lang="scss" scoped>
.layout-dock-host {
  display: flex;
  flex-direction: column;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  box-sizing: border-box;
}

.layout-dock-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

/* ===== 内容区：主体吃满整页，Dock 悬浮于边缘之上不再挤压内容 ===== */
.layout-dock-main-wrap {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.layout-dock-main {
  flex: 1;
  min-height: 0;
}

/* ===== 顶栏：与经典/分组布局同构的 el-header（同高度、同底色） ===== */
.el-header.layout-header {
  display: flex;
  align-items: center;
  height: $aside-header-height;
  overflow: hidden;
  background-color: var(--koi-surface-header);

  .header-box {
    flex-grow: 1;
    overflow: hidden;
    white-space: nowrap;
  }
}

/* ===== 悬浮 Dock：位置四边可选（bottom/top/left/right） ===== */
.dock-root {
  position: fixed;
  z-index: 2000;
  display: flex;
  gap: 12px;
  pointer-events: none;

  /* 底部（默认）：磁贴条在下、弹层在上 */
  &.is-bottom {
    right: 0;
    bottom: 14px;
    left: 0;
    flex-direction: column;
    align-items: center;
  }

  /* 顶部：磁贴条在上、弹层在下 */
  &.is-top {
    right: 0;
    top: 14px;
    left: 0;
    flex-direction: column-reverse;
    align-items: center;
  }

  /* 左侧：磁贴条在左、弹层在右 */
  &.is-left {
    top: 0;
    bottom: 0;
    left: 14px;
    flex-direction: row-reverse;
    align-items: center;
  }

  /* 右侧：磁贴条在右、弹层在左 */
  &.is-right {
    top: 0;
    bottom: 0;
    right: 14px;
    flex-direction: row;
    align-items: center;
  }
}

.dock-popup,
.dock-bar {
  pointer-events: auto;
}

/* 磁贴区：可横向滚动。
   一级菜单多时（实测 21 项 → 条宽 1054px）坞条会超出视口、两端磁贴不可达，
   因此磁贴区必须成为独立滚动容器，条本身上限留出两侧安全边。 */
.dock-items {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

/* 磁贴条：底部居中玻璃胶囊 */
.dock-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: calc(100vw - 32px);
  height: 54px;
  padding: 0 12px;
  border: 1px solid color-mix(in srgb, var(--el-border-color) 55%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--el-bg-color) 82%, transparent);
  backdrop-filter: blur(20px) saturate(1.15);
  -webkit-backdrop-filter: blur(20px) saturate(1.15);
  box-shadow: 0 12px 32px rgb(15 23 42 / 14%);

  html.dark & {
    border-color: color-mix(in srgb, var(--el-border-color) 60%, transparent);
    box-shadow: 0 12px 32px rgb(0 0 0 / 45%);
  }
}

/* 左右位置：磁贴条转竖排胶囊 */
.is-left .dock-bar,
.is-right .dock-bar {
  flex-direction: column;
  width: 54px;
  height: auto;
  max-height: calc(100vh - 120px);
  padding: 12px 0;
  overflow-y: auto;

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-thumb {
    border-radius: 4px;
    background: var(--el-border-color);
  }
}

/* 左右位置：磁贴区转竖排（超出一屏时纵向滚动，不撑破胶囊） */
.is-left .dock-items,
.is-right .dock-items {
  flex-direction: column;
  gap: 6px;
  overflow-x: visible;
  overflow-y: auto;
}

/* 左右位置：磁贴悬停/激活位移改为横向 */
.is-left .dock-tile:hover {
  transform: translateX(-2px);
}

.is-right .dock-tile:hover {
  transform: translateX(2px);
}

.is-left .dock-tile.is-active {
  transform: translateX(-4px) scale(1.06);
}

.is-right .dock-tile.is-active {
  transform: translateX(4px) scale(1.06);
}

.dock-tile {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: none;
  border-radius: 12px;
  background: transparent;
  color: var(--el-text-color-regular);
  cursor: pointer;
  transition:
    transform 0.18s cubic-bezier(0.34, 1.56, 0.64, 1),
    background-color 0.18s ease,
    color 0.18s ease,
    box-shadow 0.18s ease;

  &:hover {
    background: var(--el-fill-color-light);
    color: var(--el-color-primary);
    transform: translateY(-2px);
  }

  &.is-active {
    background: linear-gradient(135deg, var(--el-color-primary-light-3), var(--el-color-primary));
    color: #fff;
    box-shadow: 0 4px 12px rgb(var(--el-color-primary-rgb) / 40%);
    transform: translateY(-4px) scale(1.06);
  }

  /* 按下反馈：按下去略微下沉收缩（放在激活态之后，覆盖其位移） */
  &:active {
    transform: translateY(0) scale(0.94);
    transition-duration: 0.06s;
  }

}

/* ===== 散开形态（dockTileStyle=scatter）：去胶囊外壳，一级磁贴以二级卡片同款
   方形实底卡散开排布；聚合形态（默认）保持玻璃胶囊条 ===== */
.dock-bar.is-scatter {
  gap: 10px;
  height: auto;
  padding: 2px;
  border: none;
  border-radius: 0;
  background: transparent;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  box-shadow: none;

  html.dark & {
    border-color: transparent;
    box-shadow: none;
  }
}

.dock-bar.is-scatter .dock-items {
  gap: 10px;
  overflow: visible;
}

.dock-bar.is-scatter .dock-tile {
  width: 46px;
  height: 46px;
  border-radius: var(--radius-lg);
  background: var(--el-bg-color);
  color: var(--el-text-color-secondary);
  box-shadow: var(--shadow-md);

  html.dark & {
    box-shadow: var(--shadow-md);
  }

  &:hover {
    background: var(--el-bg-color);
    box-shadow: var(--shadow-lg);
  }

  &.is-active {
    background: linear-gradient(135deg, var(--el-color-primary-light-3), var(--el-color-primary));
    color: #fff;
    box-shadow: 0 4px 12px rgb(var(--el-color-primary-rgb) / 40%);
  }
}

/* 左右位置散开形态：收回竖排胶囊的定宽与内边距，让卡片自然成列 */
.is-left .dock-bar.is-scatter,
.is-right .dock-bar.is-scatter {
  width: auto;
  padding: 2px;
}

/* ===== 折叠悬停垫：peek 期间兜住坞区，保持鼠标命中链 ===== */
.dock-peek-pad {
  position: absolute;
  inset: 0;
  z-index: -1; /* 压在磁贴条/弹层之下，只兜命中不挡点击 */
  pointer-events: auto;
}

/* ===== 折叠预览态：坞体仅作展示，不响应任何鼠标交互（磁贴/卡片/配置按钮、hover、tooltip 全静默）——
   要使用导航先点把手恢复常驻；脚本层 handleTileClick/handleToggle/handleNavigate 拦截作双保险 ===== */
.dock-bar.is-peek {
  pointer-events: none;
}

/* ===== 折叠把手：Dock 折叠时缩至所在边缘角落的小圆钮 ===== */
.dock-handle {
  position: fixed;
  z-index: 2001;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 42px;
  height: 42px;
  padding: 0;
  border: 1px solid color-mix(in srgb, var(--el-border-color) 55%, transparent);
  border-radius: 50%;
  background: color-mix(in srgb, var(--el-bg-color) 82%, transparent);
  backdrop-filter: blur(20px) saturate(1.15);
  -webkit-backdrop-filter: blur(20px) saturate(1.15);
  box-shadow: 0 10px 26px rgb(15 23 42 / 16%);
  color: var(--el-text-color-regular);
  cursor: pointer;
  pointer-events: auto;
  transition:
    transform 0.18s ease,
    color 0.18s ease,
    background-color 0.18s ease,
    border-color 0.18s ease,
    box-shadow 0.18s ease;

  html.dark & {
    border-color: color-mix(in srgb, var(--el-border-color) 60%, transparent);
    box-shadow: 0 10px 26px rgb(0 0 0 / 45%);
  }

  /* 悬停反馈：放大 + 主题色描边/底色/光晕，明确「这里可以点」 */
  &:hover {
    color: var(--el-color-primary);
    border-color: color-mix(in srgb, var(--el-color-primary) 45%, transparent);
    background: color-mix(in srgb, var(--el-color-primary) 10%, var(--el-bg-color));
    transform: scale(1.08);
    box-shadow: 0 12px 30px rgb(var(--el-color-primary-rgb) / 25%);
  }

  /* 各位置的角落落点：底/顶贴右角，左贴左下角，右贴右下角 */
  &.is-bottom {
    right: 18px;
    bottom: 18px;
  }

  &.is-top {
    right: 18px;
    top: 68px; /* 页头（约56px）下方，避免压住页头右侧图标 */
  }

  &.is-left {
    left: 18px;
    bottom: 18px;
  }

  &.is-right {
    right: 18px;
    bottom: 18px;
  }
}

/* ===== 折叠/展开动画：磁贴条收起时向所在边缘滑出消隐、恢复时滑回；把手弹出/缩回 ===== */
.dock-bar-enter-active,
.dock-bar-leave-active {
  transition:
    transform 0.28s cubic-bezier(0.34, 1.56, 0.64, 1),
    opacity 0.22s ease;
}

.dock-bar-enter-from,
.dock-bar-leave-to {
  opacity: 0;
}

.is-bottom .dock-bar-enter-from,
.is-bottom .dock-bar-leave-to {
  transform: translateY(32px) scale(0.92);
}

.is-top .dock-bar-enter-from,
.is-top .dock-bar-leave-to {
  transform: translateY(-32px) scale(0.92);
}

.is-left .dock-bar-enter-from,
.is-left .dock-bar-leave-to {
  transform: translateX(-32px) scale(0.92);
}

.is-right .dock-bar-enter-from,
.is-right .dock-bar-leave-to {
  transform: translateX(32px) scale(0.92);
}

.dock-handle-enter-active,
.dock-handle-leave-active {
  transition:
    transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1),
    opacity 0.2s ease;
}

.dock-handle-enter-from,
.dock-handle-leave-to {
  opacity: 0;
  transform: scale(0.3);
}

/* ===== 折叠按钮：Dock 条尾部的收起钮（点击缩为边缘把手） ===== */
.dock-fold {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  transition:
    color 0.18s ease,
    background-color 0.18s ease;

  &:hover {
    color: var(--el-color-primary);
    background: var(--el-fill-color-light);
  }
}

/* ===== 配置按钮：Dock 条尾部的齿轮钮（点开 popover 就地调整悬浮导航配置） ===== */
.dock-config {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  transition:
    color 0.18s ease,
    background-color 0.18s ease;

  &:hover {
    color: var(--el-color-primary);
    background: var(--el-fill-color-light);
  }
}

/* ===== 悬浮坞专属配置 popover 内部排版（紧凑单行：标签在左、控件在右） ===== */
.dock-config-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.dock-config-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.dock-config-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.dock-config-label {
  font-size: 12px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
}

/* ===== 二级弹层：竖列方形卡片 ===== */
.dock-popup {
  position: relative; /* 供 left/top 锚定偏移：弹层跟随点击的磁贴 */
  display: flex;
  align-items: center;
  gap: 14px;
}

.dock-col {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: calc(100vh - 220px);
  padding: 2px;
  overflow-y: auto;

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-thumb {
    border-radius: 4px;
    background: var(--el-border-color);
  }
}

.dock-col-cell {
  position: relative;
  flex: none;
}

/* 二级卡片：方形实底卡。2026-11-21 修复：原 transparent 底导致卡片与弹层背景
   混在一起（「透明度问题」）；显式 border:none 清掉 button 默认描边（「黑色描边」） */
.dock-col .dock-card {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 46px;
  height: 46px;
  padding: 0;
  border: none;
  border-radius: var(--radius-lg);
  background: var(--el-bg-color);
  color: var(--el-text-color-secondary);
  cursor: pointer;
  box-shadow: var(--shadow-md);

  html.dark & {
    box-shadow: var(--shadow-md);
  }

  transition:
    transform 0.18s cubic-bezier(0.34, 1.56, 0.64, 1),
    background-color 0.18s ease,
    box-shadow 0.18s ease,
    color 0.18s ease;

  &:hover {
    color: var(--el-color-primary);
    transform: translateY(-1px);
  }

  &.is-branch .dock-card-dot {
    position: absolute;
    top: -3px;
    right: -3px;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: linear-gradient(135deg, var(--el-color-primary-light-3), var(--el-color-primary));
    box-shadow: 0 0 0 2px var(--el-bg-color);
  }

  &.is-expanded,
  &.is-active-chain {
    color: var(--el-color-primary);
  }

  &.is-active-leaf {
    background: linear-gradient(135deg, var(--el-color-primary-light-3), var(--el-color-primary));
    color: #fff;
    transform: translateY(-3px);

    &:hover {
      color: #fff;
      transform: translateY(-3px);
    }
  }
}

/* ===== 弹层进出场 ===== */
.dock-popup-enter-active,
.dock-popup-leave-active {
  transition:
    opacity 0.18s ease,
    transform 0.18s ease;
}

.dock-popup-enter-from,
.dock-popup-leave-to {
  opacity: 0;
  transform: translateY(10px);
}

/* 弹层进出场方向跟随 Dock 位置 */
.is-top .dock-popup-enter-from,
.is-top .dock-popup-leave-to {
  transform: translateY(-10px);
}

.is-left .dock-popup-enter-from,
.is-left .dock-popup-leave-to {
  transform: translateX(-10px);
}

.is-right .dock-popup-enter-from,
.is-right .dock-popup-leave-to {
  transform: translateX(10px);
}

/* 简约模式：具名导航与列表面板，尺寸溢出只在导航内部滚动。 */
.is-minimal {
  .dock-root.is-bottom { bottom: max(12px, env(safe-area-inset-bottom)); }
  .dock-root.is-top { top: max(12px, env(safe-area-inset-top)); }
  .dock-root.is-left { left: max(12px, env(safe-area-inset-left)); }
  .dock-root.is-right { right: max(12px, env(safe-area-inset-right)); }

  .dock-bar,
  .dock-bar.is-scatter {
    gap: 6px;
    width: max-content;
    max-width: calc(100vw - 24px);
    height: auto;
    padding: 6px;
    border: 1px solid var(--el-border-color-light);
    border-radius: var(--radius-lg);
    background: var(--el-bg-color-overlay);
    backdrop-filter: none;
    box-shadow: var(--shadow-lg);
  }

  .dock-items {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    min-height: 0;
    overflow: auto;
    scrollbar-width: thin;
  }

  .dock-tile {
    flex: none;
    flex-direction: column;
    gap: 5px;
    width: 64px;
    height: 52px;
    border-radius: var(--radius-md);
    background: transparent;
    box-shadow: none;
    transform: none;
  }

  .dock-tile:hover { transform: none; }
  .dock-tile.is-open { outline: none; }

  .dock-tile-label {
    width: 56px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 10px;
    line-height: 14px;
  }

  .is-left .dock-bar,
  .is-right .dock-bar {
    width: auto;
    max-height: calc(100vh - 112px);
    overflow: visible;
  }

  .is-left .dock-items,
  .is-right .dock-items { flex-direction: column; }

  .dock-popup {
    gap: 8px;
    max-width: calc(100vw - 24px);
    align-items: flex-end;
  }

  .dock-col {
    flex: none;
    width: 184px;
    gap: 4px;
    padding: 6px;
    border: 1px solid var(--el-border-color-light);
    border-radius: var(--radius-lg);
    background: var(--el-bg-color-overlay);
    box-shadow: var(--shadow-lg);
  }

  .dock-col .dock-card {
    justify-content: flex-start;
    gap: 10px;
    width: 100%;
    height: 36px;
    padding: 0 10px;
    border-radius: var(--radius-sm);
    background: transparent;
    box-shadow: none;
    transform: none;
  }

  .dock-col .dock-card:hover { background: var(--el-fill-color-light); }

  .dock-card-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
  }

  .dock-col .dock-card-dot {
    position: static;
    margin-left: auto;
    width: 5px;
    height: 5px;
    background: var(--el-color-primary);
    box-shadow: none;
  }
}

/* ===== 岛式模式（dockMode=island）：条上沿按当前项开缺口，气泡抬进缺口 =====
   缺口与气泡共用 --dock-bubble-x（脚本逐帧弹簧更新）；气泡与条同级，
   放进条内会被缺口遮罩一起裁掉。左右坞不显示气泡，用渐变激活卡代替。 */
.is-island {
  --dock-island-height: 74px;
  --dock-island-bubble: 58px;
  --dock-island-overlap: 26px;

  /* 气泡凸出条外，弹层与条之间让出它的高度，悬停展开时不被压住 */
  .dock-root.is-bottom,
  .dock-root.is-top {
    gap: 42px;
  }

  .dock-bar.is-island {
    position: relative;
    gap: 2px;
    width: max-content;
    max-width: calc(100vw - 32px);
    height: var(--dock-island-height);
    padding: 0 12px;
    border: 1px solid color-mix(in srgb, var(--border-default) 72%, transparent);
    border-radius: 28px;
    background: color-mix(in srgb, var(--bg-container) 90%, transparent);
    backdrop-filter: blur(22px) saturate(1.15);
    -webkit-backdrop-filter: blur(22px) saturate(1.15);
    /* 条本体被缺口遮罩裁切，外侧阴影会一起被裁掉，只保留内侧高光 */
    box-shadow: inset 0 1px 0 color-mix(in srgb, var(--bg-elevated) 82%, transparent);
  }

  /* 缺口：半径 40px、圆心在条上沿外侧 3px，裁出比气泡略宽的凹槽。
     变量由脚本写在磁贴条上（条内坐标），气泡则写在坞区上（坞区坐标）。 */
  .dock-bar.is-island.has-bubble {
    mask: radial-gradient(circle 40px at var(--dock-notch-x, 50%) -3px, transparent 98%, currentColor 100%);
    -webkit-mask: radial-gradient(circle 40px at var(--dock-notch-x, 50%) -3px, transparent 98%, currentColor 100%);
  }

  .dock-root.is-top .dock-bar.is-island.has-bubble {
    mask: radial-gradient(circle 40px at var(--dock-notch-x, 50%) calc(100% + 3px), transparent 98%, currentColor 100%);
    -webkit-mask: radial-gradient(circle 40px at var(--dock-notch-x, 50%) calc(100% + 3px), transparent 98%, currentColor 100%);
  }

  .dock-bar.is-island .dock-items {
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;

    &::-webkit-scrollbar {
      display: none;
    }
  }

  .dock-bar.is-island .dock-tile {
    position: relative;
    flex: none;
    flex-direction: column;
    width: 62px;
    height: 100%;
    border-radius: 18px;
    background: transparent;
    color: var(--text-tertiary);
    transform: none;
    transition: color 0.2s ease, background-color 0.2s ease;

    &:hover {
      background: transparent;
      color: var(--text-primary);
      transform: none;
    }

    /* 导航全局激活态用 !important（koi/styles/navigation.scss），岛式必须同权重覆盖：
       横向激活项的图标已交给气泡，磁贴本身不画底色，同时隐藏全局的左缘竖条与圆角 */
    &.is-active {
      background: transparent !important;
      color: var(--text-primary) !important;
      border-radius: 18px !important;
      box-shadow: none !important;
      transform: none !important;

      &::after {
        content: none !important;
      }
    }

    > .re-icon {
      transform: translateY(-6px);
      transition: transform 0.55s var(--ease-spring), opacity 0.25s ease;
    }

    /* 激活图标抬进气泡：磁贴内的图标淡出，气泡里显示同一图标 */
    &.is-active > .re-icon {
      opacity: 0;
      transform: translateY(-24px) scale(0.72);
    }
  }

  .dock-bar.is-island .dock-tile-label {
    position: absolute;
    right: 2px;
    bottom: 10px;
    left: 2px;
    overflow: hidden;
    color: var(--text-primary);
    font-size: 11px;
    font-weight: 600;
    line-height: 15px;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
    opacity: 0;
    transform: translateY(6px);
    pointer-events: none;
    transition: opacity 0.28s ease, transform 0.45s var(--ease-spring);
  }

  .dock-bar.is-island .dock-tile.is-active .dock-tile-label {
    opacity: 1;
    transform: none;
  }

  .dock-bar.is-island .dock-config,
  .dock-bar.is-island .dock-fold {
    width: 32px;
    height: 32px;
    color: var(--text-tertiary);
  }

  .dock-bar.is-island .dock-config:hover,
  .dock-bar.is-island .dock-fold:hover {
    background: color-mix(in srgb, var(--brand-500) 12%, transparent);
    color: var(--brand-500);
  }

  /* 气泡：渐变圆 + 品牌阴影，圆心 = 当前磁贴中心 */
  .dock-bubble {
    position: absolute;
    bottom: calc(var(--dock-island-height) - var(--dock-island-overlap));
    left: var(--dock-bubble-x, 50%);
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: center;
    width: var(--dock-island-bubble);
    height: var(--dock-island-bubble);
    margin-left: calc(var(--dock-island-bubble) / -2);
    border-radius: 50%;
    background: var(--brand-gradient);
    color: var(--text-inverse);
    box-shadow: var(--shadow-brand);
    pointer-events: none;
  }

  .dock-root.is-top .dock-bubble {
    top: calc(var(--dock-island-height) - var(--dock-island-overlap));
    bottom: auto;
  }

  /* 顶部坞整体镜像：图标靠下（朝气泡），标签落在条上沿 */
  .dock-root.is-top .dock-bar.is-island .dock-tile-label {
    top: 10px;
    bottom: auto;
    transform: translateY(-6px);
  }

  .dock-root.is-top .dock-bar.is-island .dock-tile.is-active .dock-tile-label {
    transform: none;
  }

  .dock-root.is-top .dock-bar.is-island .dock-tile > .re-icon {
    transform: translateY(6px);
  }

  .dock-root.is-top .dock-bar.is-island .dock-tile.is-active > .re-icon {
    transform: translateY(24px) scale(0.72);
  }

  /* 左右坞：竖排岛式，不显示气泡与缺口，激活项用渐变圆角卡 */
  .dock-root.is-left .dock-bar.is-island,
  .dock-root.is-right .dock-bar.is-island {
    flex-direction: column;
    width: 76px;
    height: auto;
    max-height: calc(100vh - 120px);
    padding: 10px 0;
    gap: 6px;
    overflow-y: auto;
    mask: none;
    -webkit-mask: none;

    &::-webkit-scrollbar {
      width: 4px;
    }

    &::-webkit-scrollbar-thumb {
      border-radius: 4px;
      background: var(--border-default);
    }
  }

  .dock-root.is-left .dock-bar.is-island .dock-items,
  .dock-root.is-right .dock-bar.is-island .dock-items {
    flex-direction: column;
    gap: 6px;
    overflow: visible;
  }

  .dock-root.is-left .dock-bar.is-island .dock-tile,
  .dock-root.is-right .dock-bar.is-island .dock-tile {
    width: 58px;
    height: 58px;
    border-radius: 18px;
  }

  .dock-root.is-left .dock-bar.is-island .dock-tile:hover,
  .dock-root.is-right .dock-bar.is-island .dock-tile:hover {
    transform: none;
  }

  .dock-root.is-left .dock-bar.is-island .dock-tile.is-active,
  .dock-root.is-right .dock-bar.is-island .dock-tile.is-active {
    background: var(--brand-gradient) !important;
    color: var(--text-inverse) !important;
    border-radius: 18px !important;
    box-shadow: var(--shadow-brand) !important;
    transform: none !important;

    &::after {
      content: none !important;
    }
  }

  .dock-root.is-left .dock-bar.is-island .dock-tile.is-active > .re-icon,
  .dock-root.is-right .dock-bar.is-island .dock-tile.is-active > .re-icon {
    opacity: 1;
    transform: translateY(-7px);
  }

  .dock-root.is-left .dock-bar.is-island .dock-tile-label,
  .dock-root.is-right .dock-bar.is-island .dock-tile-label {
    bottom: 6px;
    color: inherit;
    font-size: 10px;
    line-height: 14px;
  }

  .dock-root.is-left .dock-bar.is-island .dock-tile.is-active .dock-tile-label,
  .dock-root.is-right .dock-bar.is-island .dock-tile.is-active .dock-tile-label {
    opacity: 1;
    transform: none;
  }
}

/* ===== 放大形态（dockMode=macos）：指针邻近放大 + 运行指示点 =====
   参考 macOS Dock 的手感：光标附近的图标放大并向上抬起，距离按平方衰减；
   激活项不铺色块，只在图标下方留一个运行小点。放大不改变坞条高度，
   图标从条上沿溢出，因此条本体必须允许溢出（不加 overflow 裁切）。 */
.is-macos {
  --dock-macos-height: 68px;
  --dock-macos-tile: 52px;

  /* 放大后的图标会高出坞条，弹层要再让开一些，避免被压住 */
  .dock-root.is-bottom,
  .dock-root.is-top {
    gap: 30px;
  }

  .dock-bar.is-macos {
    height: var(--dock-macos-height);
    padding: 0 14px;
    border-radius: 26px;
    overflow: visible;
    align-items: flex-end;
  }

  /* 磁贴区必须是滚动容器（一级菜单可能 20+ 项），而滚动容器会裁掉竖向溢出；
     放大时图标要长到条外，因此把滚动盒向上扩展 26px（padding-top + 负 margin 抵消），
     让抬升与放大的部分落在 padding 区里可见，同时保留横向滚动。 */
  .dock-bar.is-macos .dock-items {
    display: flex;
    align-items: flex-end;
    gap: 4px;
    min-width: 0;
    max-width: 100%;
    padding-top: 26px;
    margin-top: -26px;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;

    &::-webkit-scrollbar {
      display: none;
    }
  }

  .dock-bar.is-macos .dock-tile {
    position: relative;
    flex: none;
    width: var(--dock-macos-tile);
    height: var(--dock-macos-tile);
    margin-bottom: 8px;
    border-radius: 16px;
    background: transparent;
    color: var(--text-secondary);
    /* 以贴近坞条的一侧为基准放大：底坞向上长、顶坞向下长 */
    transform-origin: center bottom;
    transform: translateY(calc(var(--dock-lift, 0) * -1px)) scale(var(--dock-mag, 1));
    transition:
      transform 0.12s ease-out,
      background-color 0.18s ease,
      color 0.18s ease;

    &:hover {
      background: color-mix(in srgb, var(--bg-elevated) 70%, transparent);
      color: var(--text-primary);
      /* 悬停只换底色，位移与缩放仍由指针放大接管，两者不能互相覆盖 */
      transform: translateY(calc(var(--dock-lift, 0) * -1px)) scale(var(--dock-mag, 1));
    }

    /* 按下反馈：放大倍率上再收一档，松手回到指针倍率 */
    &:active {
      transform: translateY(calc(var(--dock-lift, 0) * -1px)) scale(calc(var(--dock-mag, 1) * 0.94));
      transition-duration: 0.06s;
    }

    /* 导航全局激活态用 !important 铺品牌底 + 左缘竖条，放大形态不需要这些：
       只保留图标与运行小点，与系统坞的「无底色 + 指示点」一致 */
    &.is-active {
      background: transparent !important;
      color: var(--text-primary) !important;
      border-radius: 16px !important;
      box-shadow: none !important;
      transform: translateY(calc(var(--dock-lift, 0) * -1px)) scale(var(--dock-mag, 1)) !important;
    }

    /* 激活态用 !important 锁了 transform，按下反馈必须同权重覆盖，否则按下去没反应 */
    &.is-active:active {
      transform: translateY(calc(var(--dock-lift, 0) * -1px)) scale(calc(var(--dock-mag, 1) * 0.94)) !important;
      transition-duration: 0.06s;
    }

    /* 运行指示点：接管全局 ::after 的左缘竖条（全局用 inset 占满左缘，
       这里先 inset:auto 清位再定位，否则 top:0 会与 height 冲突把点顶到左上角） */
    &.is-active::after {
      content: "" !important;
      position: absolute !important;
      inset: auto !important;
      left: 50% !important;
      bottom: -6px !important;
      width: 5px !important;
      height: 5px !important;
      border: 0 !important;
      border-radius: 50% !important;
      background: var(--brand-500) !important;
      transform: translateX(-50%) !important;
      opacity: 1 !important;
      pointer-events: none !important;
    }
  }

  .dock-bar.is-macos .dock-tile > .re-icon {
    transition: filter 0.18s ease;
  }

  /* 名称：macos 只在激活项显示（与 island 同口径），避免图标墙无字可读；
     用条内绝对定位，不参与放大的 transform，位置始终压在图标下方 */
  .dock-bar.is-macos .dock-tile-label {
    position: absolute;
    right: 0;
    bottom: -2px;
    left: 0;
    overflow: hidden;
    color: var(--text-primary);
    font-size: 10px;
    font-weight: 600;
    line-height: 12px;
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
    opacity: 0;
    transform: translateY(4px);
    pointer-events: none;
    transition: opacity 0.24s ease, transform 0.4s var(--ease-spring);
  }

  .dock-bar.is-macos .dock-tile.is-active .dock-tile-label {
    opacity: 1;
    transform: none;
  }

  /* 顶部坞：名称落在图标上方 */
  .dock-root.is-top .dock-bar.is-macos {
    align-items: flex-start;
  }

  .dock-root.is-top .dock-bar.is-macos .dock-items {
    align-items: flex-start;
    padding-top: 0;
    padding-bottom: 26px;
    margin-top: 0;
    margin-bottom: -26px;
  }

  .dock-root.is-top .dock-bar.is-macos .dock-tile-label {
    top: -2px;
    bottom: auto;
    transform: translateY(-4px);
  }

  .dock-root.is-top .dock-bar.is-macos .dock-tile.is-active .dock-tile-label {
    transform: none;
  }

  .dock-bar.is-macos .dock-tile.is-active > .re-icon {
    filter: drop-shadow(0 2px 6px color-mix(in srgb, var(--brand-500) 45%, transparent));
  }

  .dock-bar.is-macos .dock-config,
  .dock-bar.is-macos .dock-fold {
    width: 30px;
    height: 30px;
    margin-bottom: 12px;
    color: var(--text-tertiary);
  }

  .dock-bar.is-macos .dock-config:hover,
  .dock-bar.is-macos .dock-fold:hover {
    background: color-mix(in srgb, var(--brand-500) 12%, transparent);
    color: var(--brand-500);
  }

  /* 顶部坞整体镜像：放大基准与指示点都翻到上沿 */
  .dock-root.is-top .dock-bar.is-macos .dock-tile {
    margin-top: 8px;
    margin-bottom: 0;
    transform-origin: center top;
    transform: translateY(var(--dock-lift, 0px)) scale(var(--dock-mag, 1));

    &:hover {
      transform: translateY(var(--dock-lift, 0px)) scale(var(--dock-mag, 1));
    }

    &.is-active {
      transform: translateY(var(--dock-lift, 0px)) scale(var(--dock-mag, 1)) !important;
    }

    &.is-active:active {
      transform: translateY(var(--dock-lift, 0px)) scale(calc(var(--dock-mag, 1) * 0.94)) !important;
      transition-duration: 0.06s;
    }

    &.is-active::after {
      top: -6px !important;
      bottom: auto !important;
    }
  }

  /* 左右坞：竖排，放大基准改为靠坞中心一侧，位移沿横向 */
  .dock-root.is-left .dock-bar.is-macos,
  .dock-root.is-right .dock-bar.is-macos {
    flex-direction: column;
    width: 62px;
    height: auto;
    max-height: calc(100vh - 120px);
    padding: 12px 0;
    align-items: center;
    overflow-y: auto;
  }

  .dock-root.is-left .dock-bar.is-macos .dock-items,
  .dock-root.is-right .dock-bar.is-macos .dock-items {
    flex-direction: column;
    align-items: center;
    gap: 4px;
    /* 竖向坞的放大沿横向溢出：给滚动盒左右留出抬升区，避免被滚动裁剪 */
    padding: 0 18px;
    margin: 0 -18px;
    overflow-x: hidden;
    overflow-y: auto;
  }

  /* 竖向坞名称放在图标右侧，不参与放大 transform */
  .dock-root.is-left .dock-bar.is-macos .dock-tile-label,
  .dock-root.is-right .dock-bar.is-macos .dock-tile-label {
    right: auto;
    bottom: auto;
    left: 100%;
    top: 50%;
    width: max-content;
    max-width: 96px;
    padding-left: 6px;
    text-align: left;
    transform: translateY(-50%);
  }

  .dock-root.is-left .dock-bar.is-macos .dock-tile.is-active .dock-tile-label,
  .dock-root.is-right .dock-bar.is-macos .dock-tile.is-active .dock-tile-label {
    transform: translateY(-50%);
  }

  .dock-root.is-left .dock-bar.is-macos .dock-tile,
  .dock-root.is-right .dock-bar.is-macos .dock-tile {
    margin: 0;
    transform-origin: center left;
    transform: translateX(var(--dock-lift, 0px)) scale(var(--dock-mag, 1));

    &:hover {
      transform: translateX(var(--dock-lift, 0px)) scale(var(--dock-mag, 1));
    }

    &.is-active {
      transform: translateX(var(--dock-lift, 0px)) scale(var(--dock-mag, 1)) !important;
    }

    &.is-active:active {
      transform: translateX(var(--dock-lift, 0px)) scale(calc(var(--dock-mag, 1) * 0.94)) !important;
      transition-duration: 0.06s;
    }

    /* 竖向坞的指示点放左侧，避免压住图标 */
    &.is-active::after {
      left: -6px !important;
      top: 50% !important;
      bottom: auto !important;
      transform: translateY(-50%) !important;
    }
  }

  .dock-root.is-right .dock-bar.is-macos .dock-tile {
    transform-origin: center right;
    transform: translateX(calc(var(--dock-lift, 0) * -1px)) scale(var(--dock-mag, 1));

    &:hover,
    &.is-active {
      transform: translateX(calc(var(--dock-lift, 0) * -1px)) scale(var(--dock-mag, 1)) !important;
    }

    &.is-active:active {
      transform: translateX(calc(var(--dock-lift, 0) * -1px)) scale(calc(var(--dock-mag, 1) * 0.94)) !important;
      transition-duration: 0.06s;
    }

    &.is-active::after {
      right: -6px !important;
      left: auto !important;
      top: 50% !important;
      bottom: auto !important;
      transform: translateY(-50%) !important;
    }
  }
}

/* 气泡进出场跟随坞体：淡入 + 轻微弹出 */
.dock-bubble-enter-active,
.dock-bubble-leave-active {
  transition:
    opacity 0.24s ease,
    transform 0.3s var(--ease-spring);
}

.dock-bubble-enter-from,
.dock-bubble-leave-to {
  opacity: 0;
  transform: scale(0.6);
}

@media (prefers-reduced-motion: reduce) {
  .dock-tile,
  .dock-popup,
  .dock-col .dock-card,
  .dock-handle,
  .dock-bubble,
  .dock-tile-label,
  .dock-tile > .re-icon {
    transition: none;
  }
}
</style>
