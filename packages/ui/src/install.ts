/**
 * ui 组件按需安装
 *
 * 主入口不自动注册组件，需要安装时显式调用 installUi。
 * 每个组件按需注册，未被传入的组件不会被打包。
 */
import { defineAsyncComponent, type App, type Component, type Plugin } from "vue";
import type { ThemedComponent } from "./theme";
import { log } from "@repo/utils";
import { resolveUiPreset } from "./presets";
import { installSwitchAnimationMixin } from "./components/shared/switchAnimation";

/** 安装选项：需要注册的组件（默认空，全部按需传入） */
export interface UiInstallOptions {
  /** 需要注册的 Re 组件列表，如 ["ReText", "ReButton"] */
  components?: string[];
  /** 额外插件 */
  plugins?: Plugin[];
  /**
   * 组件预设名（如 {@code "monitor"}）—— 由组件库内部维护的成组组件清单。
   *
   * <p>与 {@link components} 可同时使用：preset 先展开，components 后追加。</p>
   */
  preset?: string;
}

/** 已注册组件缓存，避免重复注册 */
const registered = new Set<string>();

/** 组件注册表：懒加载映射，import 时才会加载对应子模块 */
const componentLoaders: Record<string, () => Promise<{ install: unknown }>> = {
  ReText: () => import("./components/ReText"),
  ReButton: () => import("./components/ReButton"),
  ReButtonGroup: () => import("./components/ReButtonGroup"),
  ReInput: () => import("./components/ReInput"),
  ReInputNumber: () => import("./components/ReInputNumber"),
  RePassword: () => import("./components/RePassword"),
  ReSelect: () => import("./components/ReSelect"),
  ReSegmented: () => import("./components/ReSegmented"),
  ReSignature: () => import("./components/ReSignature"),
  ReDatePicker: () => import("./components/ReDatePicker"),
  ReForm: () => import("./components/ReForm"),
  ReTree: () => import("./components/ReTree"),
  ReTimeline: () => import("./components/ReTimeline"),
  ReAlbum: () => import("./components/ReAlbum"),
  ReCard: () => import("./components/ReCard"),
  ReCardTextarea: () => import("./components/ReCardTextarea"),
  ReTextarea: () => import("./components/ReTextarea"),
  ReDialog: () => import("./components/ReDialog"),
  ReFloatWindow: () => import("./components/ReFloatWindow"),
  ReProgressDialog: () => import("./components/ReProgressDialog"),
  ReTable: () => import("./components/ReTable"),
  ReTag: () => import("./components/ReTag"),
  ReBadge: () => import("./components/ReBadge"),
  ReIcon: () => import("./components/ReIcon"),
  ReIp: () => import("./components/ReIp"),
  ReIpText: () => import("./components/ReIpText"),
  ReCostText: () => import("./components/ReCostText"),
  ReTime: () => import("./components/ReTime"),
  ReIconSelect: () => import("./components/ReIconSelect"),
  ReScrollNav: () => import("./components/ReScrollNav"),
  ReSearch: () => import("./components/ReSearch"),
  ReRichText: () => import("./components/ReRichText"),
  ReTagFilter: () => import("./components/ReTagFilter"),
  ReLoading: () => import("./components/ReLoading"),
  ReLoader: () => import("./components/ReLoader"),
  ReDrawer: () => import("./components/ReDrawer"),
  ReSeamlessScroll: () => import("./components/ReSeamlessScroll"),
  ReStatusIndicator: () => import("./components/ReStatusIndicator"),
  ReStatCard: () => import("./components/ReStatCard"),
  ReStatsCard: () => import("./components/ReStatsCard"),
  ReSectionHead: () => import("./components/ReSectionHead"),
  ReTrend: () => import("./components/ReTrend"),
  ReRelationGraph: () => import("./components/ReRelationGraph"),
  ReFlowGraph: () => import("./components/ReFlowGraph"),
  ReChart: () => import("./components/ReChart"),
  ReRouterTopology: () => import("./components/ReChart/topology"),
  ReCharts: () => import("./components/ReChart/charts"),
  ReEcharts: () => import("./components/ReEcharts"),
  ReCropper: () => import("./components/ReCropper"),
  ReCode: () => import("./components/ReCode"),
  ReScrollbar: () => import("./components/ReScrollbar"),
  ReLazy: () => import("./components/ReLazy"),
  ReAsync: () => import("./components/ReAsync"),
  ReCountup: () => import("./components/ReCountup"),
  ReCountdown: () => import("./components/ReCountdown"),
  ReImageCompare: () => import("./components/ReImageCompare"),
  ReImage: () => import("./components/ReImage"),
  ReImageGroup: () => import("./components/ReImageGroup"),
  ReTypeIt: () => import("./components/ReTypeIt"),
  ReChat: () => import("./components/ReChat"),
  ReAvatarCrop: () => import("./components/ReAvatarCrop"),
  ReUpload: () => import("./components/ReUpload"),
  ReUploadChunk: () => import("./components/ReUploadChunk"),
  ReStat: () => import("./components/ReStat"),
  ReCarousel: () => import("./components/ReCarousel"),
  ReBreadcrumb: () => import("./components/ReBreadcrumb"),
  ReFilePicker: () => import("./components/ReFilePicker"),
  ReRagManager: () => import("./components/ReRagManager"),
  ReRagChat: () => import("./components/ReRagChat"),
  ReImageGen: () => import("./components/ReImageGen"),
  ReVideoGen: () => import("./components/ReVideoGen"),
  ReColorize: () => import("./components/ReColorize"),
  ReStationMessage: () => import("./components/ReStationMessage"),
  ReTab: () => import("./components/ReTab"),
  ReTabs: () => import("./components/ReTabs"),
  ReTags: () => import("./components/ReTags"),
  ReSwitch: () => import("./components/ReSwitch"),
  ReCron: () => import("./components/ReCron"),
  ReEmpty: () => import("./components/ReEmpty"),
  ReErrorState: () => import("./components/ReErrorState"),
  ReErrorBar: () => import("./components/ReErrorBar"),
  RePanelError: () => import("./components/RePanelError"),
  ReSkeleton: () => import("./components/ReSkeleton"),
  RePagination: () => import("./components/RePagination"),
  ReRibbon: () => import("./components/ReRibbon"),
  ReFilter: () => import("./components/ReFilter"),
  ReProgress: () => import("./components/ReProgress"),
  ReQrcode: () => import("./components/ReQrcode"),
  ReRemoteSelect: () => import("./components/ReRemoteSelect"),
  ReAvatar3D: () => import("./components/ReAvatar3D"),
  ReClineCharacter: () => import("./components/ReClineCharacter"),
  ReThree: () => import("./components/ReThree"),
  ReMap3D: () => import("./components/ReMap3D"),
  ReSilhouette3D: () => import("./components/ReSilhouette3D"),
  ReCanvasUi: () => import("./components/ReCanvasUi"),
  ReKit: () => import("./components/ReKit"),
  ReStateIcon: () => import("./components/ReStateIcon"),
  ReCommand: () => import("./components/ReCommand"),
  ReContextMenu: () => import("./components/ReContextMenu"),
  ReSplitLayout: () => import("./components/ReSplitLayout"),
  ReLayout: () => import("./components/ReLayout"),
  ReLayoutSwitcher: () => import("./components/ReLayoutSwitcher"),
  ReLayoutTabs: () => import("./components/ReLayoutTabs"),
  ReLayoutTags: () => import("./components/ReLayoutTabs"),
  ReLayoutTree: () => import("./components/ReLayoutTree"),
  ReLayoutStatusBar: () => import("./components/ReLayoutStatusBar"),
  ReLayoutSearch: () => import("./components/ReLayoutSearch"),
  ReLayoutMapCode: () => import("./components/ReLayoutMapCode"),
  ReLayoutStrokeIcon: () => import("./components/ReLayoutStrokeIcon"),
  ReQuickPick: () => import("./components/ReQuickPick"),
  ReElementPicker: () => import("./components/ReElementPicker"),
  RePlaceholderPicker: () => import("./components/RePlaceholderPicker"),
  ReRailSplit: () => import("./components/ReRailSplit"),
  ReRailColumns: () => import("./components/ReRailColumns"),
};

/**
 * 判定组件模块导出的是否为「主题化组件」：同时提供可渲染的异步组件外壳
 * （{@code component}）与注册函数（{@code install}）。
 */
function isThemedComponent(value: unknown): value is ThemedComponent {
  if (!value || typeof value !== "object") return false;
  const themed = value as Partial<ThemedComponent>;
  return typeof themed.install === "function" && themed.component != null;
}

/**
 * 首屏挂载前不预载主题 chunk 的「重型」组件。
 *
 * <p>这些组件的主题实现会拖进大型可视化库：ReThree → three.js 2.7MB、
 * ReRelationGraph → G6 1.6MB、ReChart → echarts 1MB。它们只出现在特定页面
 * （3D 画布 / 关系图谱 / 图表实验页），首屏为它们付下载与编译成本纯属浪费。</p>
 *
 * <p>注册异步组件外壳即可满足「组件已注册」，chunk 在真正渲染时才加载；
 * 其余主题化组件仍按原样「装好再挂载」，避免首屏出现组件晚到造成的空位。</p>
 */
const DEFERRED_THEMED_COMPONENTS = new Set(["ReThree", "ReRelationGraph", "ReChart", "ReCharts"]);

/**
 * 连组件模块本身都不预载、只注册「纯异步外壳」的重型组件。
 *
 * <p>与 {@link DEFERRED_THEMED_COMPONENTS} 的区别：后者仍会在挂载前预载组件的
 * 轻量 index.ts（重型实现在主题 chunk 里，另行延迟）；而这里的组件连 index.ts
 * 都不在挂载前加载 —— installUi 只注册一个 {@link defineAsyncComponent} 外壳，
 * 加载推迟到首次真正渲染该组件时。</p>
 *
 * <p><b>为什么 ReTable 必须整只推迟：</b>dev 下 {@code @repo/ui} 在 optimizeDeps
 * 预打包清单里，rolldown 会把整个包熔成按 chunk 切分的产物 —— install.ts 里
 * {@code import("./components/ReTable")} 被改写成指向一个<b>静态 import 了
 * ReTable.vue / ReTableToolbar.vue（连带 vxe-table / vxe-pc-ui，约 10MB）</b>的
 * facade chunk。于是只要 installUi 在挂载前「预载」ReTable 的模块入口，vxe 全家
 * 就进了首屏；组件 index.ts 内部再怎么用 defineAsyncComponent 也拦不住（模块图
 * 在预打包期已被熔死）。把 loader 的调用推迟到首次渲染，facade chunk 才会落到
 * 挂载之后。</p>
 */
const SHELL_ONLY_COMPONENTS = new Set(["ReTable"]);

/**
 * 按需安装组件
 * 未在 components / preset 中声明的组件不会被 import，保证打包时被 tree-shaking 掉。
 */
export async function installUi(
  app: App,
  options: UiInstallOptions = {},
): Promise<void> {
  const { components = [], plugins = [], preset } = options;
  // 外观/布局切换过渡：一次装到 app 上，覆盖所有声明了 layout 的 Re* 组件
  installSwitchAnimationMixin(app);
  // preset 先展开（组件库维护的成组清单），components 后追加（宿主临时补单个组件）。
  const presetComponents = preset ? [...resolveUiPreset(preset)] : [];
  // 先收集本轮真正要装的组件：已注册 / 宿主 app 上已存在 / 清单内重复出现的跳过。
  const pending: Array<{
    name: string;
    loader: () => Promise<{ install: unknown }>;
  }> = [];
  const seen = new Set<string>();
  for (const name of [...presetComponents, ...components]) {
    if (registered.has(name) || seen.has(name)) continue;
    const loader = componentLoaders[name];
    if (!loader) {
      log.warn(`[ui] 未找到组件 ${name}`);
      continue;
    }
    // 主题安装器（koi）会先注册 ReIcon / ReScrollNav / ReDrawer —— 它们不走本模块的
    // installUi，registered 集合里查不到。若 preset 恰好也列了这些组件，
    // app.component 会二次注册同名组件，Vue 在生产期打「has already been registered」告警。
    // 这里以「app 上是否已存在同名全局组件」为准再兜一层。
    if (app.component(name)) {
      registered.add(name);
      continue;
    }
    // 纯外壳直装：连模块预载都不做，loader 推迟到首次渲染（见 SHELL_ONLY_COMPONENTS 注释）。
    if (SHELL_ONLY_COMPONENTS.has(name)) {
      seen.add(name);
      registered.add(name);
      app.component(
        name,
        defineAsyncComponent(async () => {
          const mod = (await loader()) as { install?: unknown; default?: Component };
          const plugin = mod.install;
          if (isThemedComponent(plugin)) {
            await plugin.install(app);
            return plugin.component;
          }
          if (plugin && typeof (plugin as Plugin).install === "function") {
            await (plugin as Plugin).install!(app);
          }
          // ReTable 的 index.ts 以 default 导出组件本体（本身已是异步外壳）
          return mod.default as Component;
        }),
      );
      continue;
    }
    seen.add(name);
    pending.push({ name, loader });
  }
  // 并行预载各组件模块入口：首屏挂载前的等待从「逐个串行之和」降为「最慢一个」。
  // 单个组件加载失败只跳过该组件（与原串行行为一致），不中断其余组件注册。
  // 注意：这里的 import 只到各组件的轻量 index.ts；主题 chunk（含 three.js / G6 /
  // echarts 等重型实现）是否在挂载前加载，由下方 DEFERRED_THEMED_COMPONENTS 决定。
  const loaded = await Promise.all(
    pending.map(async ({ name, loader }) => {
      try {
        return { name, mod: await loader() };
      } catch (e) {
        log.warn(`[ui] 组件 ${name} 加载失败`, e);
        return null;
      }
    }),
  );
  // 注册阶段同样并行：主题化组件的 install 内部还会再拉主题 chunk（动态 import），
  // 串行 await 会让挂载前的等待退化为「各主题 chunk 之和」；并行后只等最慢一个。
  // app.component() 是同步的注册表写入，且各组件名互不相同（上方 seen 已去重），
  // 并行注册无竞态；单个 install 失败与原串行版本一样向上抛出，中断本次安装。
  await Promise.all(
    loaded.map(async (item) => {
      if (!item) return;
      if (registered.has(item.name) || app.component(item.name)) {
        registered.add(item.name);
        return;
      }
      const plugin = item.mod.install;
      // 重型主题化组件只注册异步组件外壳，不 await 主题 chunk：
      // 旧实现逐个 await 全部主题 chunk，挂载前必须等最慢的一个（three.js / G6 /
      // echarts 合计约 5.3MB，且是串行等待）。注册外壳后 chunk 在真正渲染时才加载。
      // 其余组件保持「装好再挂载」，首屏不会出现组件晚到的空位。
      if (isThemedComponent(plugin) && DEFERRED_THEMED_COMPONENTS.has(item.name)) {
        app.component(item.name, plugin.component);
      } else if (plugin && typeof (plugin as ThemedComponent).install === "function") {
        await (plugin as ThemedComponent).install(app);
      } else {
        app.use(plugin as Plugin);
      }
      registered.add(item.name);
    }),
  );
  for (const plugin of plugins) {
    app.use(plugin);
  }
}
