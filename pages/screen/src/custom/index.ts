/**
 * 自定义大屏注册 —— 本模块被 import 时即完成自注册（与 builtin.ts / scifi.ts 同模式）。
 *
 * <p>渲染入口走 {@link BigScreenRegistration.component}（Vue 组件工厂）：
 * CustomScreen 内部按需懒加载区块实现与 echarts，不使用大屏的应用不会
 * 加载这些重依赖。画廊在 BigScreenGallery 内先 import "../builtin"、
 * 再 import "../scifi"、最后 import "../custom"，本屏排在最后，不抢默认屏。</p>
 *
 * @since 4.0.0.53
 */
import { registerBigScreens } from "../registry";
import previewUrl from "../assets/previews/custom.svg?url";
import type { BigScreenRegistration } from "../types";

const customScreens: BigScreenRegistration[] = [
  {
    id: "custom",
    title: "自定义大屏",
    description: "自由拖拽拼装的自定义大屏：区块目录 + SQL / 接口数据源 + 预览 / 配置双形态。",
    category: "operations",
    label: "CUSTOM",
    width: 1920,
    height: 1080,
    preview: previewUrl,
    tags: ["自定义", "拖拽布局", "SQL / 接口"],
    source: "custom",
    component: () => import("../screens/CustomScreen.vue").then((m) => m.default),
  },
];

registerBigScreens(customScreens);
