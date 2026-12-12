/**
 * OSGi 展示纯逻辑：jar 异常标记、服务生效与分组、bundle 保护判定与状态配色。
 *
 * <p>页面只负责响应式状态、接口编排与表格渲染；这里不依赖 Vue，
 * 语义与拆分前逐字一致。需要页面状态的判定（live 集合、筛选键）改由参数传入。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import type { OsgiBundle, OsgiJar, OsgiService } from "../types/osgi";

/** 基础设施 bundle 的符号名（精确匹配） */
export const INFRASTRUCTURE_SYMBOLIC_NAMES = new Set(["native-rdp-spi"]);

/** 基础设施 bundle 的符号名前缀（Gogo / SSHD / native 等） */
export const INFRASTRUCTURE_SYMBOLIC_PREFIXES = [
  "org.apache.felix.framework",
  "org.apache.felix.gogo.",
  "org.apache.sshd.",
  "native-",
];

/**
 * 车辆段文件的异常标记。
 *
 * <ul>
 *   <li>清单失配：框架声称已安装，但 bundle 清单里找不到对应符号名；</li>
 *   <li>无法识别：文件读不出符号名，永远不可能被装进框架（孤儿文件）；</li>
 *   <li>重名副本：同符号名插件已在框架中，这是多余的旧版本文件。</li>
 * </ul>
 */
export function jarFlag(jar: OsgiJar, liveBundleNames: ReadonlySet<string>): { text: string; tone: "warning" | "danger" | "info"; tip: string } | null {
  if (jar.installed && (!jar.symbolicName || !liveBundleNames.has(jar.symbolicName))) {
    return {
      text: "清单失配",
      tone: "warning",
      tip: "框架报告该文件已安装，但 bundle 清单中找不到对应符号名，请刷新或核对框架状态",
    };
  }
  if (!jar.installed && !jar.symbolicName) {
    return {
      text: "无法识别",
      tone: "danger",
      tip: "该文件读不出符号名（可能不是 OSGi bundle 或已损坏），不会被框架加载",
    };
  }
  if (!jar.installed && jar.symbolicName && liveBundleNames.has(jar.symbolicName)) {
    return {
      text: "重名副本",
      tone: "info",
      tip: `同名插件 ${jar.symbolicName} 已在框架中，这是多余的旧版本文件，确认后可删除`,
    };
  }
  return null;
}

/** 服务登记行（标注同类型中 ranking 最高的生效项） */
export interface OsgiServiceRow {
  svc: OsgiService;
  effective: boolean;
}

/**
 * 服务登记视图：标注每条服务是否为「同类型中 ranking 最高」的当前生效项。
 *
 * <p>后端按 ranking 降序返回；同类型第一条即生效服务，页面用徽标把这个
 * 语义显式表达出来，而不是让用户从一列同类型登记里猜。</p>
 */
export function markEffectiveServices(services: readonly OsgiService[]): OsgiServiceRow[] {
  const bestByType = new Map<string, number>();
  for (const svc of services) {
    const best = bestByType.get(svc.type);
    if (best === undefined || svc.ranking > best) {
      bestByType.set(svc.type, svc.ranking);
    }
  }
  const markedTypes = new Set<string>();
  return services.map(svc => {
    const effective = bestByType.get(svc.type) === svc.ranking && !markedTypes.has(svc.type);
    if (effective) {
      markedTypes.add(svc.type);
    }
    return { svc, effective };
  });
}

/** 按包分组的服务行 */
export interface OsgiServiceGroup {
  pkg: string;
  rows: OsgiServiceRow[];
}

/** 服务总线搜索与按包分组（空关键词时不过滤） */
export function groupServicesByPackage(rows: readonly OsgiServiceRow[], keyword: string): OsgiServiceGroup[] {
  const kw = keyword.trim().toLowerCase();
  const hit = kw
    ? rows.filter(
        ({ svc }) =>
          svc.type.toLowerCase().includes(kw) ||
          (svc.implClass ?? "").toLowerCase().includes(kw) ||
          (svc.pid ?? "").toLowerCase().includes(kw),
      )
    : [...rows];
  const map = new Map<string, OsgiServiceRow[]>();
  for (const row of hit) {
    const idx = row.svc.type.lastIndexOf(".");
    const pkg = idx > 0 ? row.svc.type.slice(0, idx) : "（默认包）";
    const list = map.get(pkg);
    if (list) list.push(row);
    else map.set(pkg, [row]);
  }
  return [...map.entries()]
    .map(([pkg, groupRows]) => ({ pkg, rows: groupRows }))
    .sort((a, b) => b.rows.length - a.rows.length || a.pkg.localeCompare(b.pkg));
}

/** 服务属性格式化为可读 JSON；空属性给明确提示，不显示成空白 */
export function formatProps(props: Record<string, unknown>): string {
  if (!props || !Object.keys(props).length) {
    return "（无属性）";
  }
  return JSON.stringify(props, null, 2);
}

/** 是否为框架系统 bundle。系统 bundle 不可停止/卸载/升级，界面上只展示。 */
export function isSystem(row: OsgiBundle): boolean {
  return row.bundleId === 0;
}

/**
 * 按符号名判断是否为基础设施 bundle。
 *
 * <p>这些 bundle 提供 OSGi shell、SSH 通道或 native 能力，批量启停/卸载
 * 一旦误选会直接让插件运行时或远程运维通道失效，因此不进入批量选择集合。</p>
 */
export function isInfrastructureName(symbolicName: string): boolean {
  const name = (symbolicName || "").toLowerCase();
  if (!name) {
    return false;
  }
  if (INFRASTRUCTURE_SYMBOLIC_NAMES.has(name)) {
    return true;
  }
  return INFRASTRUCTURE_SYMBOLIC_PREFIXES.some(prefix => name === prefix || name.startsWith(prefix));
}

/** 是否为基础设施 bundle */
export function isInfrastructure(row: OsgiBundle): boolean {
  return isInfrastructureName(row.symbolicName);
}

/** 是否禁止进入批量操作集合（系统 bundle + 基础设施 bundle） */
export function isBatchProtected(row: OsgiBundle): boolean {
  return isSystem(row) || isInfrastructure(row);
}

/** 状态筛选匹配（筛选键由页面传入） */
export function matchFilter(row: OsgiBundle, filterKey: string): boolean {
  if (filterKey === "all") {
    return true;
  }
  if (filterKey === "transition") {
    return row.state === "STARTING" || row.state === "STOPPING";
  }
  if (filterKey === "stopped") {
    return !["ACTIVE", "RESOLVED", "STARTING", "STOPPING"].includes(row.state);
  }
  return row.state === filterKey;
}

/**
 * 状态 → 电平（0–10），LED 电平灯条与数字读数共用这一口径。
 *
 * <p>与状态配色一致：卸载为 0，安装为低位，解析/停止中为中位，
 * 启动中过半，运行中满格。</p>
 */
export function stateLevel(state: string): number {
  const map: Record<string, number> = {
    UNINSTALLED: 0,
    INSTALLED: 3,
    RESOLVED: 4,
    STOPPING: 5,
    STARTING: 6,
    ACTIVE: 8,
  };
  return map[state] ?? 2;
}

/**
 * 状态标签色（固定口径）：
 * INSTALLED=info、RESOLVED=primary、STARTING=warning、ACTIVE=success、
 * STOPPING=primary-light、UNINSTALLED=danger。
 */
export function stateTagType(state: string): "primary" | "success" | "warning" | "info" | "danger" {
  switch (state) {
    case "ACTIVE":
      return "success";
    case "STARTING":
      return "warning";
    case "RESOLVED":
    case "STOPPING":
      return "primary";
    case "UNINSTALLED":
      return "danger";
    default:
      return "info";
  }
}
