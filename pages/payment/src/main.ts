/**
 * 支付管理控制台（@pages/payment）入口。
 *
 * <p>与 pages/home 同款装配（createContextApp + mode:"router"，koi 主题默认安装），
 * 8 条管理路由见 {@link ./router}，菜单由 buildMenuFromRoutes 自动推导。鉴权由
 * 19127 宿主承担（本地管理员包装），本应用不开登录守卫。ElMessage / ElMessageBox
 * 是命令式 API，样式不经模板编译注入，这里与 koi install 同口径显式引入。</p>
 */
import { createContextApp } from "@repo/app";
import "element-plus/es/components/message/style/css";
import "element-plus/es/components/message-box/style/css";
import "element-plus/es/components/notification/style/css";
import { paymentRoutes } from "./router";
import "./styles/payment.css";

await createContextApp({
  // appName 不写死：缺省读 createVite 注入的 VITE_APP_NAME。宿主壳
  // （apps/vue-support-payment-starter）与本包独立 dev 各自传入 appName，
  // /apps/{appName}/app.yaml 才能各自命中正确的应用配置。
  title: "支付管理控制台",
  mode: "router",
})
  .routes(paymentRoutes)
  .mount("#app");
