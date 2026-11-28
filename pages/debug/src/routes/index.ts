/**
 * 调试中心路由（@pages/debug）
 *
 * <p>浏览器调试、实时抓包与 PCAP 分析的叶子路由统一由本包提供。</p>
 *
 * <p>产出的是**扁平叶子路由**（不建自己的分组），由宿主决定挂到哪个分组下。
 * monitor 壳将这些入口并入「分析管理」（{@code /grp-capture}）。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import type { RouteConfigsTable } from "@repo/core";

/** {@link createCdpRoutes} 的可选项 */
export interface CdpRoutesOptions {
  /** 是否进侧边栏（默认 true） */
  showLink?: boolean;
  /** 侧边栏高亮回指的路由路径（默认不设置，即高亮自身 /debug） */
  activeMenu?: string;
  /** 菜单排序（默认 3，须在宿主分组内唯一） */
  rank?: number;
}

/** 生成实时抓包与 PCAP 分析路由，保持既有路径和菜单排序。 */
export function createTsharkRoutes(options: CdpRoutesOptions = {}): RouteConfigsTable[] {
  const showLink = options.showLink ?? true;
  const rank = options.rank ?? 1;
  const activeMenu = options.activeMenu ? { activeMenu: options.activeMenu } : {};
  return [
    {
      path: "/tshark",
      name: "Tshark",
      component: () => import("../views/tshark/ScTsharkCapture.vue"),
      meta: { title: "抓包分析", icon: "Search", showLink, rank, ...activeMenu },
    },
    {
      path: "/tshark-pcap",
      name: "TsharkPcap",
      component: () => import("../views/tshark/ScTsharkPcapAnalysis.vue"),
      meta: { title: "PCAP 分析", icon: "Files", showLink, rank: rank + 1, ...activeMenu },
    },
  ];
}

/**
 * 生成 Debug 面板路由（扁平叶子路由，不自建分组）。
 *
 * @param options 可选项
 * @returns 可直接展开进宿主路由 children 的数组
 */
export function createCdpRoutes(options: CdpRoutesOptions = {}): RouteConfigsTable[] {
  const showLink = options.showLink ?? true;
  const rank = options.rank ?? 3;
  return [
    {
      path: "/debug",
      name: "Debug",
      component: () => import("../views/BrowserWorkbench.vue"),
      meta: {
        title: "调试中心",
        icon: "Tools",
        showLink,
        rank,
        ...(options.activeMenu ? { activeMenu: options.activeMenu } : {}),
      },
    },
  ];
}
