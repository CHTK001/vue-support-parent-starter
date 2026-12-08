/**
 * ReDrawer —— 抽屉组件（按主题加载）
 *
 * 产品默认外观统一为 koi：default / koi 都加载 Koi 抽屉；
 * 标准抽屉实现保留在 theme/default/ReDrawer.vue，仅供直接导入的样式对照页。
 */
import { defineThemeComponent } from "../../theme";

/** Koi 抽屉实现；default / koi 两个 themeId 共用。 */
const koi = () => import("./theme/koi/ReDrawer.vue");

const themed = defineThemeComponent("ReDrawer", {
  default: koi,
  koi,
});

export const component = themed.component;
export { themed as install };
export default component;
