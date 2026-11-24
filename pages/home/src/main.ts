/**
 * AI 图像生成工作台（@pages/home）入口。
 *
 * <p>与 monitor 壳同款装配（createContextApp + mode:"router"，koi 主题默认安装），
 * 只挂一条工作台路由；业务全在 {@link ./views/HomeView.vue}，本文件不写第二份。</p>
 *
 * <p>登录守卫开启（app.yaml openAuth: true）：任务列表与生成接口都要求登录态，
 * 未登录会被守卫送到 /login。ElMessage / ElMessageBox 是命令式 API，样式不经
 * 模板编译注入，这里与 koi install 同口径显式引入。</p>
 */
import { createContextApp } from "@repo/app";
import "element-plus/es/components/message/style/css";
import "element-plus/es/components/message-box/style/css";
import { homeRoutes } from "./router";
import "./styles/home.css";

await createContextApp({
  appName: "vue-support-home",
  title: "AI 图像工作台",
  mode: "router",
})
  .routes(homeRoutes)
  .mount("#app");
