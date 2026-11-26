/**
 * vue-support-update-starter 应用入口
 *
 * 共享 koi 壳（mode=router）：
 *   - 业务路由树由 router.ts 提供（分组导航）；
 *   - Re* 组件清单由 @repo/ui 的 preset（core）维护，Element Plus 组件由
 *     createVite 的 unplugin-vue-components + ElementPlusResolver 编译期按需解析；
 *   - 默认布局「分组导航」并隐藏顶部 header：本应用各页面自带操作区，
 *     顶栏（搜索 / 主题配置等）对控制台是多余一层。
 */
import { createContextApp } from "@repo/app";
import { useAppConfig } from "@repo/config";
import { useGlobalStore } from "@repo/pinia";
// 路由级加载态兜底：切页时收掉「路由级」加载遮罩（与 monitor 壳同款）
import { attachRouterLoader } from "@repo/ui/re-loader";
import "./styles/common.css";
import updateRoutes from "./router";
import { restoreDownloadJobs } from "./utils/downloads";

const app = await createContextApp({
  appName: "vue-support-update-starter",
  title: "UpdateProvider",
  mode: "router",
})
  .ui({ preset: "core" })
  .routes(updateRoutes)
  .mount("#app");

// 默认导航布局改为「分组导航」；顶栏 / 页签显隐走 app.yaml 的 other.layout 开关。
//
// 为什么放在这里而不是改 @repo/pinia 的 global.ts：默认值是全仓共享的，
// 直接改会影响所有没有显式覆盖布局的应用；这里只对 update 这一壳设置，
// 用户在主题设置里主动选过布局（layoutChosen 已持久化）时以用户选择为准。
// 设值放在 mount 之后，保证 pinia 实例已就绪，避免与布局组件读取同一 store 产生时序竞争。
const updateGlobalStore = useGlobalStore(app.pinia);
if (!updateGlobalStore.layoutChosen) {
  updateGlobalStore.setGlobalState("layout", "group");
}
// 本应用各页面自带操作区，顶栏与页签默认都不显示；部署侧可在 app.yaml
// other.layout.headerShown / tabsShown 里按需打开。
const updateLayout = useAppConfig().other?.layout;
updateGlobalStore.setGlobalState("isHeaderShown", updateLayout?.headerShown ?? false);
updateGlobalStore.setGlobalState("isTabsShown", updateLayout?.tabsShown ?? false);

// 把 ReLoader 挂到路由上：切页时收掉路由级加载遮罩（全局单例，不收会盖住新页面）
attachRouterLoader(app.context.router);

// 页面重载后从真实任务参数恢复下载状态；读取失败不阻塞应用挂载。
void restoreDownloadJobs().catch(() => {});
