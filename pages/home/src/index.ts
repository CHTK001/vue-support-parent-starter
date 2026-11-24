/**
 * @pages/home —— AI 图像生成工作台包。
 *
 * <p>页面入口 {@link HomeView}：顶部工具栏（搜索 / 模型 / 状态 / 仅收藏 /
 * 排序 / 视图）+ 按任务分行的图片条与信息卡 + 底部生成条（提示词、模型、
 * 尺寸、张数、风格、参考图）。数据全部来自真实接口 {@code /v2/ai/generate/*}，
 * 无 mock 数据。</p>
 *
 * <p>对外导出：页面组件与 API（API 一并导出，避免调用方再拼一遍路径）。
 * 样式 {@code styles/home.css} 自带 {@code hm-} 前缀，颜色一律引用 koi
 * 设计令牌，可单独挂到任意宿主。</p>
 */
import "./styles/home.css";

export { default as HomeView } from "./views/HomeView.vue";

export * from "./api";
