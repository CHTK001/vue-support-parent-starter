/**
 * ReTable —— 表格组件（el-table 封装）
 *
 * 支持两种数据源与列 schema 渲染：
 *   前端分页：<ReTable :columns="cols" :data="rows" />              （组件切片）
 *   后端分页：<ReTable :columns="cols" :loader="fetchUsers" />     （组件只发分页与查询参数）
 */
import { defineAsyncComponent, type App, type Plugin } from "vue";

// ReTable 全家桶很重（vxe-table / vxe-pc-ui / element-plus 表格系）：本入口只注册
// defineAsyncComponent 异步外壳。installUi 预载（monitor preset 含 ReTable）时
// 不再连带加载 ReTable.vue 与 vxe，首次真正渲染表格时才拉取对应 chunk。
const ReTable = defineAsyncComponent(() => import("./ReTable.vue"));

const ReTableToolbar = defineAsyncComponent(() => import("./ReTableToolbar.vue"));

/** 卡片布局使用面窄，异步加载避免打进主包 */
const ReTableCardView = defineAsyncComponent(() => import("./ReTableCardView.vue"));

const plugin: Plugin = {
  install(app: App) {
    app.component("ReTable", ReTable);
    app.component("ReTableCardView", ReTableCardView);
    app.component("ReTableToolbar", ReTableToolbar);
  },
};

export { plugin as install };
export default ReTable;
export * from "./types";
export * from "./columnStorage";
export * from "./composables";