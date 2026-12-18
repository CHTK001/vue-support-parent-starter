/**
 * ReTextarea — 多行文本输入（el / modern 两种 layout）
 *
 * <p>支持 el-input textarea 的全部常用能力，并叠加 @变量、草稿落盘与 Ctrl+Enter 快捷提交。</p>
 */
import type { App, Plugin } from "vue";
import ReTextarea from "./ReTextarea.vue";

const plugin: Plugin = {
  install(app: App) {
    app.component("ReTextarea", ReTextarea);
  }
};

export { useMentions, useDraft } from "./useReTextarea";
export type { ReTextareaVariable, MentionState } from "./useReTextarea";
export { plugin as install };
export default ReTextarea;
