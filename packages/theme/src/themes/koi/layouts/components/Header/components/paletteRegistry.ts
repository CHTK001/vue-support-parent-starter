/**
 * 命令面板业务数据源注册表（ReSearchMenu 扩展点）
 *
 * <p>顶栏搜索（F2 命令面板）默认只搜「菜单 / 动作 / 最近访问」三类壳内静态数据；
 * 要把它变成真搜索，各业务模块需要把自己的数据（主机资产、告警策略、告警规则…）
 * 注册进来，输入关键字后即可直达对应页面。</p>
 *
 * <p>与 home widget 同一套分层：本文件在共享主题包（theme）里只定义<b>契约</b>
 * （类型 + 注册表 + 贡献适配器），<b>不</b>import 任何 {@code pages/xx} 业务包；
 * 业务源由应用壳在 {@code main.ts} 里通过 {@link definePaletteContribution} 注册
 * （走 {@code createContextApp().widgets(...)} 通道，与 widget 贡献同机制）。</p>
 */
import { computed, shallowRef } from "vue";

/** 一条业务搜索结果（命令面板列表项） */
export interface PaletteSourceItem {
  /** 唯一键：建议带业务域前缀，如 host:12 / policy:3 */
  id: string;
  /** 主标题（主机名 / 策略名 / 指标名） */
  title: string;
  /** 次要说明（IP 地址 / 阈值 / 编号） */
  hint: string;
  /** 图标名（ReIcon；缺省回落到源级 {@link PaletteSource#icon}） */
  icon?: string;
  /**
   * 跳转目标（vue-router path，可带 ?query）。
   * <p>与 {@link action} 二选一：给了 {@link action} 时本条作为「动作」渲染（kind=action），
   * 选中后直接执行而不跳转；否则按普通菜单项渲染（跳 {@link path}）。</p>
   */
  path?: string;
  /**
   * 动作执行体（可选）：业务源条目带动作时由命令面板在选中后执行。
   * <p>典型场景：全量刷新、导出、运行诊断等无需落页面的操作。执行前面板先关闭
   * （与内置动作同一时机，120ms 后执行）。</p>
   */
  action?: () => void;
  /**
   * 危险动作标记（可选，仅对带 {@link action} 的条目生效）：true 时执行前
   * 先弹确认框，用户取消则不执行。用于清缓存、批量删除这类不可逆操作。
   */
  dangerous?: boolean;
}

/** 一个业务数据源：关键字 → 结果列表 */
export interface PaletteSource {
  /** 注册键（重复注册幂等覆盖） */
  key: string;
  /** 分组标题（如「主机资产」「告警策略」） */
  groupLabel: string;
  /** 该组结果的默认图标（ReIcon name） */
  icon?: string;
  /** 查询函数：仅在关键字非空时被调用；抛错由消费方兜底，不影响其它源 */
  query: (keyword: string) => Promise<PaletteSourceItem[]>;
}

const sources = new Map<string, PaletteSource>();
const version = shallowRef(0);

/**
 * 注册一个业务源（幂等：同 key 覆盖）。
 * 供 {@link definePaletteContribution} 调用，一般不需要业务侧直接使用。
 *
 * @param source 业务源
 */
export function registerPaletteSource(source: PaletteSource): void {
  sources.set(source.key, source);
  version.value++;
}

/**
 * 当前全部业务源（响应式：注册后自动失效）。
 *
 * <p>必须基于它而不是模块求值期的静态数组——各 {@code pages} 模块是在
 * {@code main.ts → mount()} 期间注册的，晚于本文件求值。</p>
 */
export const paletteSources = computed<PaletteSource[]>(() => {
  version.value; // 建立响应式依赖
  return [...sources.values()];
});

/**
 * 构造一个「app 级贡献」，供 {@code createContextApp().widgets(...)} 接线。
 *
 * <p>与 {@code @repo/theme/koi/views/home/registry} 的
 * {@code defineWidgetContribution} 同一套路：{@code @repo/app} 刻意不反向依赖
 * 本主题，只认结构最小的 {@code AppContribution}（namespace + register）；
 * 本函数把业务源列表适配成它，由 app 在 mount() 时按顺序执行一次。</p>
 *
 * @param list 本应用贡献的业务源列表
 * @returns 可交给 app 构建器的贡献对象
 */
export function definePaletteContribution(
  list: readonly PaletteSource[],
): { namespace: string; register: () => void } {
  return {
    namespace: "command-palette-sources",
    register: () => {
      for (const source of list) registerPaletteSource(source);
    },
  };
}

/** 业务源单次查询超时（毫秒）：超时的源按「无结果」处理，不拖垮整个面板 */
export const PALETTE_SOURCE_TIMEOUT_MS = 3000;

/** 业务源单次返回的条目上限：超出部分截断，避免长尾结果淹没面板 */
export const PALETTE_SOURCE_MAX_ITEMS = 20;

/**
 * 给业务源查询包一层超时：超时或抛错都按「该源无结果」返回空数组。
 *
 * <p>抛错时经 console.warn 留痕（带源标识），避免「某个源坏了但面板只是静默少一组」
 * 无从排查；查询先于超时返回时清理定时器，不留 3s 空转尾巴。</p>
 *
 * @param promise   业务源查询 Promise
 * @param timeoutMs 超时毫秒数（缺省 {@link PALETTE_SOURCE_TIMEOUT_MS}）
 * @param label     源标识（用于失败日志定位，建议传 groupLabel 或 key）
 */
export function withSourceTimeout<T>(
  promise: Promise<T[]> | undefined,
  timeoutMs: number = PALETTE_SOURCE_TIMEOUT_MS,
  label = "",
): Promise<T[]> {
  if (!promise) return Promise.resolve([]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const quiet = promise.catch((error: unknown) => {
    console.warn(`[command-palette] 业务源查询失败${label ? `（${label}）` : ""}，按无结果处理:`, error);
    return [] as T[];
  });
  const raced = Promise.race([
    quiet,
    new Promise<T[]>((resolve) => {
      timer = setTimeout(() => resolve([]), timeoutMs);
    }),
  ]);
  void raced.then(() => clearTimeout(timer));
  return raced;
}

/**
 * 把业务源结果截断到上限，并标记是否发生了截断（供面板提示「仅显示前 N 条」）。
 *
 * @param items 业务源原始结果
 * @param max   截断上限（缺省 {@link PALETTE_SOURCE_MAX_ITEMS}）
 */
export function limitSourceItems<T>(
  items: readonly T[] | undefined | null,
  max: number = PALETTE_SOURCE_MAX_ITEMS,
): { items: T[]; truncated: boolean } {
  const list = Array.isArray(items) ? [...items] : [];
  if (list.length <= max) return { items: list, truncated: false };
  return { items: list.slice(0, max), truncated: true };
}

/**
 * ── 页面级命令（F2 面板按当前路由展示） ─────────────────────────────
 *
 * <p>「业务数据源」是<b>关键字驱动</b>的异步搜索（按名称找主机、找策略）；
 * 「页面命令」是<b>路由驱动</b>的本地快捷方式：每个 {@code pages/xx} 包用一份
 * 统一形态的 {@code src/commands.ts} 声明本包各页面的快捷命令（跳子页签、
 * 直达常用入口、预置查询参数…），壳经 {@code createContextApp().widgets(...)}
 * 注册后，命令面板按<b>当前路由</b>过滤展示 —— 站在哪个页面，F2 里先看到
 * 那个页面的快捷方式。</p>
 *
 * <p>与 {@link defineWidgetContribution} 同一套分层：本文件在 theme 里只定义
 * <b>契约</b>（类型 + 注册表 + 贡献适配器），不 import 任何 {@code pages/xx}；
 * 配置由应用壳在 {@code main.ts} 里经 {@link definePageCommandsContribution}
 * 注册（走 {@code createContextApp().widgets(...)} 通道）。</p>
 */

/** 一条页面级快捷命令 */
export interface PageCommandItem {
  /** 包内唯一键（运行时与配置 key 一起拼成面板条目 id） */
  id: string;
  /** 展示标题（如「健康检查页签」「新建主机」） */
  title: string;
  /** 次要说明（不填回落到跳转目标） */
  hint?: string;
  /** 图标（ReIcon name；缺省回落到配置级 {@link PageCommandsConfig#icon}） */
  icon?: string;
  /**
   * 跳转目标（vue-router path，可带 ?query；如 {@code /actuator?tab=health}）。
   * 与 {@link action} 二选一；两者都缺省的条目会被忽略。
   */
  path?: string;
  /** 动作执行体（选中后面板先关闭、约 120ms 后执行，与业务源动作同时机） */
  action?: () => void;
  /** 额外匹配词：关键字搜索时与 title / hint / path 一起参与 includes 匹配 */
  keywords?: readonly string[];
  /**
   * 展示标题的 i18n key（如 {@code pageCommands.monitor.services}）。
   * 渲染层优先按 key 取当前语言文案，取不到回落 {@link title} 原文。
   */
  titleKey?: string;
  /**
   * 权限码（string 或 string[]，命中其一即见）。未声明则始终可见；
   * 校验器由应用壳注入（见 {@link setPageCommandPermissionChecker}），契约层不依赖鉴权实现。
   */
  permission?: string | string[];
  /** 危险动作标记：true 时执行前先弹确认框（仅对带 {@link action} 的条目生效） */
  dangerous?: boolean;
}

/** 一个 pages 包的页面命令配置（统一形态，见各包 {@code src/commands.ts}） */
export interface PageCommandsConfig {
  /** 配置键（惯例 = 包名去掉 {@code @pages/} 前缀），重复注册幂等覆盖 */
  key: string;
  /** 面板里的分组标题（如「主机资产」） */
  groupLabel: string;
  /** 分组标题的 i18n key（如 {@code pageCommands.monitor.groupLabel}）；取不到回落 {@link groupLabel} */
  groupLabelKey?: string;
  /** 该组默认图标（ReIcon name） */
  icon?: string;
  /**
   * 生效路由前缀：当前路由 path 全等或以「前缀 + /」开头时，
   * 本组命令进入 F2 面板。写各包路由树的一级 path 即可覆盖整组页面
   * （{@code /device} 命中 {@code /device/events}，不误伤 {@code /device-assets}）。
   */
  matchPaths: readonly string[];
  /** 命令清单（可为空数组：保留统一配置占位，后续补条目即可） */
  commands: readonly PageCommandItem[];
}

/** 页面命令权限校验器：返回 true = 当前用户可见该命令 */
export type PageCommandPermissionChecker = (permission: string | string[]) => boolean;

let pageCommandPermissionChecker: PageCommandPermissionChecker | null = null;

/**
 * 注入页面命令权限校验器（应用壳启动时调用一次，如传 {@code @repo/core} 的 hasPerm）。
 * 传 null 撤销校验，全部命令可见（回归默认行为）。契约层不 import 任何鉴权实现。
 *
 * @param checker 权限校验器或 null
 */
export function setPageCommandPermissionChecker(checker: PageCommandPermissionChecker | null): void {
  pageCommandPermissionChecker = checker;
}

const pageCommandConfigs = new Map<string, PageCommandsConfig>();
const pageCommandsVersion = shallowRef(0);

/**
 * 注册一个页面命令配置（幂等：同 key 覆盖）。
 * 供 {@link definePageCommandsContribution} 调用，业务侧一般不直接使用。
 *
 * @param config 页面命令配置
 */
export function registerPageCommands(config: PageCommandsConfig): void {
  pageCommandConfigs.set(config.key, config);
  pageCommandsVersion.value++;
}

/**
 * 当前全部页面命令配置（响应式：注册后自动失效）。
 *
 * <p>必须基于它而不是模块求值期的静态数组 —— 各 {@code pages} 模块是在
 * {@code main.ts → mount()} 期间注册的，晚于本文件求值。</p>
 */
export const pageCommandsConfigs = computed<PageCommandsConfig[]>(() => {
  pageCommandsVersion.value; // 建立响应式依赖
  return [...pageCommandConfigs.values()];
});

/**
 * 判断当前路由是否命中某配置的路由前缀：
 * path 全等，或以「前缀 + /」开头。
 *
 * @param currentPath 当前路由 path（不含 hash 的 {@code router.currentRoute.path}）
 * @param matchPaths  配置声明的路由前缀列表
 */
export function matchesPagePath(currentPath: string, matchPaths: readonly string[]): boolean {
  return matchPaths.some((raw) => {
    const prefix = raw.endsWith("/") ? raw.slice(0, -1) : raw;
    return currentPath === prefix || currentPath.startsWith(`${prefix}/`);
  });
}

/**
 * 收集「当前页面」的命令条目（可选按关键字过滤）。
 *
 * <p>按注册顺序遍历配置，命中 {@link PageCommandsConfig#matchPaths} 的配置里
 * 逐条取出命令；有关键字时按 title / hint / keywords / path 过滤。
 * 返回条目附带分组信息，供面板按配置分组渲染。</p>
 *
 * @param currentPath 当前路由 path（如 {@code /actuator}）
 * @param keyword     关键字（空串 = 全量）
 */
export function collectPageCommands(
  currentPath: string,
  keyword = "",
): Array<
  PageCommandItem & {
    groupLabel: string;
    groupLabelKey?: string;
    groupIcon?: string;
    configKey: string;
  }
> {
  const kw = keyword.trim().toLowerCase();
  const result: Array<
    PageCommandItem & {
      groupLabel: string;
      groupLabelKey?: string;
      groupIcon?: string;
      configKey: string;
    }
  > = [];
  for (const config of pageCommandsConfigs.value) {
    if (!matchesPagePath(currentPath, config.matchPaths)) continue;
    for (const command of config.commands) {
      if (!command.path && !command.action) continue; // 无落点也无动作的条目不生效
      // 权限过滤：声明了 permission 的条目必须通过壳注入的校验器；未注入校验器时不过滤
      if (command.permission && pageCommandPermissionChecker && !pageCommandPermissionChecker(command.permission)) {
        continue;
      }
      if (kw) {
        const haystack = [
          command.title,
          command.hint ?? "",
          ...(command.keywords ?? []),
          command.path ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(kw)) continue;
      }
      result.push({
        ...command,
        groupLabel: config.groupLabel,
        groupLabelKey: config.groupLabelKey,
        groupIcon: config.icon,
        configKey: config.key,
      });
    }
  }
  return result;
}

/**
 * 构造页面命令的「app 级贡献」，供 {@code createContextApp().widgets(...)} 接线。
 *
 * <p>与 {@link definePaletteContribution} 同一套路：{@code @repo/app} 只认结构最小的
 * {@code AppContribution}（namespace + register），本函数把配置列表适配成它，
 * 由 app 在 mount() 时执行一次注册。</p>
 *
 * @param list 本应用贡献的页面命令配置列表
 * @returns 可交给 app 构建器的贡献对象
 */
export function definePageCommandsContribution(
  list: readonly PageCommandsConfig[],
): { namespace: string; register: () => void } {
  return {
    namespace: "page-commands",
    register: () => {
      for (const config of list) registerPageCommands(config);
    },
  };
}