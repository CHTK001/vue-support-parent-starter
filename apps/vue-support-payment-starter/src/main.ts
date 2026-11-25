/**
 * vue-support-payment-starter 壳入口。
 *
 * <p><b>业务归 @pages/payment，本应用只做 Vite 启动壳</b>（与 ai-starter 深导入
 * {@code @pages/ai/main.js} 同款）：8 个管理页（订单 / 流水 / 退款 / 提现 / 钱包 /
 * 商户渠道 / 全局配置 / 对账）的路由、视图、API、样式全部住在页面包内，本文件只按
 * Vite 约定触发挂载。刻意不经过包根出口（index.ts），避免「应用启动入口」变成
 * 共享包的公共 API 被其他宿主误用时拖入整壳与全局样式。</p>
 *
 * <p>appName 由 createVite 注入的 VITE_APP_NAME 提供（页面包 main.ts 不写死），
 * 应用配置读取 /apps/vue-support-payment-starter/app.yaml（本目录）。</p>
 */
import "@pages/payment/main.ts";
