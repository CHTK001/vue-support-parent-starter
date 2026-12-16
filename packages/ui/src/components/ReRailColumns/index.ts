/**
 * ReRailColumns — 多栏主从布局容器（复用 ReRailSplit 手柄）。
 *
 * <p>用法：</p>
 * <pre>
 *   &lt;ReRailColumns :columns="columns" storage-key="x.columns.v1"&gt;
 *     &lt;template #col-rail&gt;…&lt;/template&gt;
 *     &lt;template #col-main&gt;…&lt;/template&gt;
 *     &lt;template #col-detail&gt;…&lt;/template&gt;
 *   &lt;/ReRailColumns&gt;
 * </pre>
 */
import type { App, Plugin } from 'vue';
import ReRailColumns from './ReRailColumns.vue';

const plugin: Plugin = {
  install(app: App) {
    app.component('ReRailColumns', ReRailColumns);
  },
};

export { plugin as install };
export default ReRailColumns;
export type { ReRailColumn } from './types';
