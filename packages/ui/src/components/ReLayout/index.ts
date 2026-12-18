/**
 * ReLayout —— VS Code 式控制台工作区（资源管理器 + 分栏 + 页签 + 状态栏）。
 */
import type { App, Plugin } from 'vue';
import ReLayout from './ReLayout.vue';

const plugin: Plugin = {
  install(app: App) {
    app.component('ReLayout', ReLayout);
  },
};

export { plugin as install };
export default ReLayout;
export type { ReLayoutTab } from './types';
export type { ReLayoutMenu, ReLayoutMenuItem } from './types';
