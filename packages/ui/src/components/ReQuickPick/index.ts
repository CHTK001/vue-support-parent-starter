/**
 * ReQuickPick —— 快速选择浮层（搜索 + 分组候选 + 键盘导航 + 底部操作行）。
 *
 * <p>对应 VS Code / Winc 的 Quick Pick：顶部搜索输入，中间按分组渲染候选条目，
 * 底部一排操作行（如「配置 SSH 主机…」）。↑/↓ 移动、Enter 选中、Esc 关闭；
 * 鼠标悬停跟随；禁用项跳过键盘导航。</p>
 *
 * <p>典型用法：传 {@code anchor} 挂在按钮下方作为浮层，ref 调 {@code open()} 打开：</p>
 * <pre>
 *   const picker = ref();
 *   picker.value.open(btnEl);
 * </pre>
 *
 * <p>或用 v-model:visible 受控显隐：</p>
 * <pre>
 *   &lt;ReQuickPick v-model:visible="show" :items="items" @select="onPick" /&gt;
 * </pre>
 */
import type { App, Plugin } from "vue";
import ReQuickPick from "./ReQuickPick.vue";
import type { ReQuickPickAction, ReQuickPickGroup, ReQuickPickItem } from "./types";

export type { ReQuickPickAction, ReQuickPickGroup, ReQuickPickItem };

const plugin: Plugin = {
  install(app: App) {
    app.component("ReQuickPick", ReQuickPick);
  },
};

export { plugin as install };
export default ReQuickPick;
