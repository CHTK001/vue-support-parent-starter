/**
 * 主题运行时同步
 *
 * ┌─────────────────────────────────────────────────────────────┐
 * │  设计原则：能 CSS 就不 JS                                      │
 * ├─────────────────────────────────────────────────────────────┤
 * │  布局主题（header / aside / menu / optimum）                  │
 * │    → theme-vars.scss，切换 html class 即可，浏览器即时重算       │
 * │    → 替代原 config/theme.ts + 循环 setProperty（慢、易卡顿）    │
 * ├─────────────────────────────────────────────────────────────┤
 * │  用户主题色 themeColor（#2992FF 等）                           │
 * │    → themeColor.ts，仅写入 primary + light-1~9 + dark-2       │
 * │    → EP 组件内部按 hex 解析，无法用 color-mix / rgba 替代       │
 * └─────────────────────────────────────────────────────────────┘
 *
 * html class 与 store 映射（applyTheme）：
 *   skin-spring-festival / skin-pixel ← themeSkin 当前值（默认皮肤 default 不写皮肤类）
 *   dark              ← isDark
 *   header-inverted   ← headerInverted && !isDark（暗色下反转无意义，由 dark 覆盖）
 *   aside-inverted    ← asideInverted && !isDark
 *   layout-horizontal ← layout === "horizontal"（影响顶栏菜单是否跟随头部反转）
 *   grey-mode / weak-mode ← isGrey / isWeak
 *
 * 菜单反转规则（与改造前 setMenuTheme 一致，现由 CSS 选择器表达）：
 *   侧边栏反转：html.aside-inverted:not(.dark)
 *   横向+头部/侧栏反转：html.layout-horizontal + header-inverted（侧栏反转时 theme 同步加 header-inverted）
 */
import { ElMessage } from "element-plus";
import { storeToRefs } from "pinia";
import { watch } from "vue";
import { DEFAULT_THEME, getConfig } from "@repo/config";
import { applyPrimaryColorVars, applyMessageColorVars } from "@repo/utils";
import { getThemeContext } from "./appContext";

type ThemeModeValue = "light" | "dark" | "auto";

/** 皮肤注册表项：新增皮肤只需在此登记一行 + 落一份 skins/<id>/index.scss；
    ThemeConfig 面板、导入校验与 html 类生成都读这一份，不再三处硬编码。 */
export interface ThemeSkinDef {
  /** 值（与 html.skin-<id> 类、store 值一致） */
  id: string;
  /** 样式文件相对 src/styles/skins 的路径（koi 经 @use 转发引入） */
  style: string;
  /** i18n 键（themeConfig.themeSkinTabs.<labelKey>），面板选项从注册表生成 */
  labelKey: string;
  /** 面板图标名（ReTabItem.icon） */
  icon: string;
}

/** 皮肤注册表：顺序即面板展示顺序，default 必须在列首（零装饰、默认激活） */
export const THEME_SKINS: ThemeSkinDef[] = [
  { id: "default", style: "", labelKey: "default", icon: "Star" },
  { id: "spring-festival", style: "skins/spring-festival/index.scss", labelKey: "springFestival", icon: "Present" },
  { id: "pixel", style: "skins/pixel/index.scss", labelKey: "pixel", icon: "Grid" },
];

/** 主题皮肤值（由注册表派生）：新增皮肤只改注册表一处 */
export type ThemeSkinValue = (typeof THEME_SKINS)[number]["id"];

/** 合法皮肤值（导入配置 / 持久化水合时收敛，未知值一律回落默认皮肤） */
export const THEME_SKIN_VALUES: ThemeSkinValue[] = THEME_SKINS.map((s) => s.id as ThemeSkinValue);

/** 皮肤值收敛：非字符串或不在注册表内一律回落默认皮肤，保证默认皮肤始终可达 */
export function normalizeThemeSkin(value: unknown): ThemeSkinValue {
  return typeof value === "string" && THEME_SKINS.some((s) => s.id === value)
    ? (value as ThemeSkinValue)
    : "default";
}

/** 春节装饰密度（仅春季节日皮肤生效）：full=全量 / standard=标准 / minimal=精简 */
export type SeasonDecoDensityValue = "full" | "standard" | "minimal";

/** 装饰密度收敛：未知值回落 full；standard = 标准（仅去掉飘雪） */
export function normalizeSeasonDensity(value: unknown): SeasonDecoDensityValue {
  return value === "minimal" || value === "standard" ? value : "full";
}

interface ViewTransitionLike {
  ready: Promise<void>;
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => ViewTransitionLike;
};

/** 保证全局只注册一次 watch，避免多处 useTheme() 重复监听 */
let themeWatcherInitialized = false;

/** 系统主题 media query */
function systemDarkQuery(): MediaQueryList | undefined {
  if (typeof window === "undefined" || !window.matchMedia) {
    return undefined;
  }
  return window.matchMedia("(prefers-color-scheme: dark)");
}

/** 根据 themeMode 计算实际暗色状态 */
function resolveDarkByMode(themeMode: string, isDark: boolean): boolean {
  if (themeMode === "dark") return true;
  if (themeMode === "light") return false;
  // auto：跟随系统
  return systemDarkQuery()?.matches ?? isDark;
}

export const useTheme = () => {
  const useGlobalStore = getThemeContext().useGlobalStore;
  if (!useGlobalStore) {
    throw new Error(
      "[theme] useGlobalStore 未注册：请在主题框架（如 koi/framework）顶层调用 registerThemeContext({ useGlobalStore })"
    );
  }
  const globalStore = useGlobalStore() as unknown as Record<string, unknown>;
  // globalStore 是响应式 store 对象（pinia Store），storeToRefs 会从 ref / reactive 中
  // 提取 ref。原始 storeToRefs 推断为 never，是因为我们用 unknown 抹掉了类型。
  const refs = storeToRefs(globalStore as never) as unknown as Record<string, import("vue").Ref<unknown>>;
  const layout = refs.layout as import("vue").Ref<string>;
  const isDark = refs.isDark as import("vue").Ref<boolean>;
  const themeMode = refs.themeMode as import("vue").Ref<string>;
  const themeSkin = refs.themeSkin as import("vue").Ref<string> | undefined;
  const seasonDecoDensity = refs.seasonDecoDensity as import("vue").Ref<string> | undefined;
  const themeColor = refs.themeColor as import("vue").Ref<string>;
  const isGrey = refs.isGrey as import("vue").Ref<boolean>;
  const isWeak = refs.isWeak as import("vue").Ref<boolean>;
  const asideInverted = refs.asideInverted as import("vue").Ref<boolean>;
  const headerInverted = refs.headerInverted as import("vue").Ref<boolean>;
  const setGlobalState = (key: string, value: unknown) => {
    (globalStore as unknown as { setGlobalState?: (k: string, v: unknown) => void }).setGlobalState?.(key, value);
  };

  /** 灰度 / 色弱：filter 作用于 body，用 class 控制即可 */
  const applyGreyOrWeak = () => {
    const html = document.documentElement;
    html.classList.toggle("grey-mode", isGrey.value);
    html.classList.toggle("weak-mode", isWeak.value);
  };

  /**
   * 核心同步：只改 class + 主题色阶
   * class 变更后 theme-vars.scss 中的变量自动切换，无需 JS 逐个 setProperty
   */
  const applyTheme = () => {
    const html = document.documentElement;
    // themeMode: light / dark / auto（auto 跟随系统 prefers-color-scheme）
    const effectiveDark = resolveDarkByMode(themeMode.value, isDark.value);
    // 同步 isDark 状态，保证 ReReDark.vue 图标与 CSS 一致
    if (isDark.value !== effectiveDark) {
      setGlobalState("isDark", effectiveDark);
    }
    html.classList.toggle("dark", effectiveDark);
    /* 皮肤层（与明暗正交）：html.skin-<皮肤> 类只开/关对应视觉层；默认皮肤不写任何皮肤类。
       删除旧皮肤类再写当前类，保证切换皮肤时旧规则不残留；未知值收敛为默认皮肤（不加类）。 */
    const skin = normalizeThemeSkin(themeSkin?.value);
    for (const def of THEME_SKINS) {
      if (def.id !== "default") html.classList.toggle(`skin-${def.id}`, skin === def.id);
    }
    /* 装饰密度：仅春节皮肤下生效。minimal 时收起灯笼/梅枝/飘雪/水印只留剪纸条与角标；
       standard 时只收飘雪（动画最抢眼的一层）。窄屏另由 CSS 媒体查询降级。 */
    const density = normalizeSeasonDensity(seasonDecoDensity?.value);
    const isSpringFestival = skin === "spring-festival";
    html.classList.toggle("season-density-minimal", isSpringFestival && density === "minimal");
    html.classList.toggle("season-density-standard", isSpringFestival && density === "standard");
    html.style.colorScheme = effectiveDark ? "dark" : "light";
    /* vxe-table 自带一套明暗两套配色，只认根元素上的 data-vxe-ui-theme 属性：
       [data-vxe-ui-theme=light] 给 --vxe-ui-layout-background-color: #fff、
       --vxe-ui-table-header-background-color: #f8f8f9，
       [data-vxe-ui-theme=dark] 才是 #121212 / #28282a。
       不同步这个属性的后果是 vxe 画的每一处底色都停在亮色值上：
       .vxe-table--body-wrapper（表体）与 .vxe-table--header-wrapper（表头）
       在暗色页面里仍是白底，而单元格自身是透明的 —— 计算样式读单元格会得到
       transparent，看不出问题，只有截图能看出来（2026-10-04 实测）。
       放在这里而不是 ReTable 里：.dark class 也是在这里落地的，
       两者必须同源，否则会出现「class 已切、vxe 主题没切」的分裂状态。 */
    html.setAttribute("data-vxe-ui-theme", effectiveDark ? "dark" : "light");
    const effectiveHeaderInverted =
      headerInverted.value || (layout.value === "horizontal" && asideInverted.value);
    html.classList.toggle("header-inverted", effectiveHeaderInverted && !effectiveDark);
    html.classList.toggle("aside-inverted", asideInverted.value && !effectiveDark);
    html.classList.toggle("layout-horizontal", layout.value === "horizontal");
    applyPrimaryColorVars(html, themeColor.value || DEFAULT_THEME, effectiveDark);
    applyMessageColorVars(html, getConfig().other.statusColors, effectiveDark);
  };

  /** 灰度与色弱互斥，开启一项时关闭另一项 */
  const changeGreyOrWeak = (type: "grey" | "weak", value: boolean) => {
    const html = document.documentElement;
    html.classList.toggle("grey-mode", type === "grey" && value);
    html.classList.toggle("weak-mode", type === "weak" && value);
    const propName = type === "grey" ? "isWeak" : "isGrey";
    setGlobalState(propName, false);
  };

  if (!themeWatcherInitialized) {
    themeWatcherInitialized = true;
    watch([layout, isDark, themeMode, themeSkin, seasonDecoDensity, themeColor, asideInverted, headerInverted].filter(Boolean) as never, applyTheme, { immediate: true });
    watch(() => getConfig().other.statusColors, applyTheme, { deep: true });
    watch([isGrey, isWeak], applyGreyOrWeak, { immediate: true });
    // auto 模式：监听系统主题变化
    const mql = systemDarkQuery();
    if (mql) {
      const handler = () => {
        if (themeMode.value === "auto") {
          applyTheme();
        }
      };
      mql.addEventListener("change", handler);
    }
  }

  /** ReReDark.vue 切换暗色时调用，实际走 applyTheme */
  const switchDark = () => {
    applyTheme();
  };

  /** 主题配置面板选色：更新 store 并重算色阶（布局 class 不变） */
  const changeThemeColor = (val: string | null) => {
    if (!val) {
      val = DEFAULT_THEME;
      ElMessage({ type: "success", message: "主题颜色已重置为默认主题" });
    }
    setGlobalState("themeColor", val);
    applyPrimaryColorVars(document.documentElement, val, resolveDarkByMode(themeMode.value, isDark.value));
  };

  /**
   * 观感统一的切换外壳：支持 View Transition 时把 update 包进同一帧快照，
   * 揭幕圆心与明暗切换一致（顶条右端），进场/退场方向可由 revealNew 指定；
   * 不支持或 reduced-motion 时直接同步更新。连续快速切换时上一帧会被
   * 浏览器自动取消，update 仍照常落地，失败不回滚状态，只收口异常。
   */
  const runThemeTransition = (update: () => void, revealNew: boolean) => {
    const doc = typeof document === "undefined" ? undefined : (document as ViewTransitionDocument);
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (!doc?.startViewTransition || reducedMotion) {
      update();
      return;
    }
    let transition: ViewTransitionLike;
    try {
      transition = doc.startViewTransition(update);
    } catch {
      // View Transition API 可能被策略或旧实现拒绝，主题切换不能因此失败。
      update();
      return;
    }
    void transition.ready.then(() => {
      const revealCenter = "calc(100% - 24px) 0";
      const expandClipPath = [
        `circle(0px at ${revealCenter})`,
        `circle(150vmax at ${revealCenter})`,
      ];
      const shrinkClipPath = [
        `circle(150vmax at ${revealCenter})`,
        `circle(0px at ${revealCenter})`,
      ];
      document.documentElement.animate(
        { clipPath: revealNew ? expandClipPath : shrinkClipPath },
        {
          duration: 420,
          easing: "cubic-bezier(0.4, 0, 0.2, 1)",
          fill: "both",
          pseudoElement: revealNew ? "::view-transition-new(root)" : "::view-transition-old(root)",
        },
      );
    }).catch(() => {
      // ready 被取消时 DOM 已按 update 更新，无需回滚主题状态。
    });
  };

  /**
   * 设置主题模式（light / dark / auto），并统一驱动明暗切换动画。
   *
   * 主题模式不只从顶栏切换：主题配置面板和命令面板也会调用这里。
   * 动画放在公共入口：黑暗从右上向左下铺开，明亮按相反方向揭开。
   */
  const changeThemeMode = (mode: ThemeModeValue) => {
    const updateTheme = () => {
      setGlobalState("themeMode", mode);
      // 同步 isDark 状态，确保与 themeMode 一致
      if (mode === "dark") {
        setGlobalState("isDark", true);
      } else if (mode === "light") {
        setGlobalState("isDark", false);
      } else {
        // auto: 根据系统偏好设置
        setGlobalState("isDark", systemDarkQuery()?.matches ?? false);
      }
      applyTheme();
    };

    /*
     * 半圆揭幕：圆心压在顶条右端（与主题设置入口同一侧），y=0 让视口内
     * 可见区域是一块半圆而不是四分之一圆。暗色由半圆边界从右上向左下铺开；
     * 明亮用同一条边界反向收回（暗色向顶右收，浅色从底左露出来）。
     */
    const effectiveDark = mode === "dark"
      ? true
      : mode === "light"
        ? false
        : systemDarkQuery()?.matches ?? false;
    runThemeTransition(updateTheme, effectiveDark);
  };

  /**
   * 设置主题皮肤（default / spring-festival / pixel）。
   * 皮肤与明暗正交：只切换 html.skin-* 装饰类，不改 themeMode/isDark，
   * 明亮/黑暗/自动三态在任一皮肤下行为一致；未知值收敛为默认皮肤。
    * 切换观感与明暗共用同一套揭幕：进入任一非默认皮肤时新帧铺开、退回默认时旧帧收回，
   * reduced-motion 直接硬切（与 spring-festival.scss 的过渡关闭同口径）。
   */
  const changeThemeSkin = (skin: ThemeSkinValue) => {
    const nextSkin = normalizeThemeSkin(skin);
    const enterSkin = nextSkin !== "default";
    runThemeTransition(() => {
      setGlobalState("themeSkin", nextSkin);
      applyTheme();
    }, enterSkin);
  };

  /** 设置春节装饰密度（full / standard / minimal；未知值收敛为 full） */
  const changeSeasonDecoDensity = (density: SeasonDecoDensityValue) => {
    setGlobalState("seasonDecoDensity", normalizeSeasonDensity(density));
    applyTheme();
  };

  /** App.vue 挂载时调用，与 watch immediate 效果重叠，保留以兼容显式初始化 */
  const initThemeConfig = () => {
    applyTheme();
    applyGreyOrWeak();
  };

  return {
    initThemeConfig,
    switchDark,
    changeThemeColor,
    changeThemeMode,
    changeThemeSkin,
    changeSeasonDecoDensity,
    changeGreyOrWeak,
    applyTheme
  };
};
