/**
 * ReDrawer 主题注册表
 */
import type { Component } from "vue";

export const ReDrawerThemes: Record<string, () => Promise<{ default: Component }>> = {
  // 公共入口的 default 主题也加载 koi（见 ../index.ts）；
  // 标准抽屉只保留给直接导入的样式对照页。
  default: () => import("./koi/ReDrawer.vue"),
  koi: () => import("./koi/ReDrawer.vue"),
};
