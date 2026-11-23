/**
 * ReSplitLayout —— 基于 reactive-layout 的可拖拽分栏布局组件。
 */
import type { App, Plugin } from 'vue';
import ReSplitLayout from './ReSplitLayout.vue';

const plugin: Plugin = {
  install(app: App) {
    app.component('ReSplitLayout', ReSplitLayout);
  },
};

export { plugin as install };
export default ReSplitLayout;
/** 拖拽分隔条原语：供页面级双栏（如插件市场托盘 | 市场）直接承接拖拽调宽 */
export { ResizeHandle } from './vendor';
export type { PanelNode, PanelTab, SplitNode, LayoutNode } from './vendor';
