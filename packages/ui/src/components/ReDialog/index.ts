/**
 * ReDialog —— 弹窗组件（按主题加载）
 *
 * 产品默认外观统一为 koi：
 *  - default：也加载 koi 实现（旧 el/modern 实现保留在 ReDialog.vue，仅供直接导入的样式对照页）
 *  - koi：KoiDialog 移植（窗口壳 / 最小化浮标 / 全屏）
 */
import { defineThemeComponent } from "../../theme";

/** Koi 窗口壳实现；default / koi 两个 themeId 共用，弹窗形态不再由宿主主题配置决定。 */
const koi = () => import("./theme/koi/ReDialog.vue");

const themed = defineThemeComponent("ReDialog", {
  default: koi,
  koi,
});

/** 按当前主题异步解析组件实例 */
export const component = themed.component;

export { themed as install };
export default component;
