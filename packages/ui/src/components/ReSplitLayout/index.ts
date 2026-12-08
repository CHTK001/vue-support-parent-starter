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
/**
 * ReSplitLayout 的 `handler` 属性取值（分隔条形态）：
 * - `ghost`：无中间小棍（透明缝隙仍可拖拽，悬停 / 拖拽显 1px 品牌色发丝线）——ReSplitLayout 默认；
 * - `bar`：现状实条小棍（`--border-subtle` 底色 5px 条，悬停 / 拖拽变品牌色）——直用 `ResizeHandle` 时的默认。
 */
export type SplitLayoutHandler = 'bar' | 'ghost';
