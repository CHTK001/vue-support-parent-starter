/**
 * TechUI SciFi 示例屏注册 —— 本模块被 import 时即完成自注册（与 builtin.ts 同模式）。
 *
 * <p>与内置七屏的差异在渲染入口：这里走 {@link BigScreenRegistration.component}
 * （Vue 组件工厂），演示 {@code @techui/scifi} 免费组件在画廊舞台上的用法。
 * SFC 懒加载：切到本屏才拉取 scifi 运行时（wasm 核心 + 全量组件与样式）。</p>
 *
 * <p>注册顺序：画廊在本组件内先 {@code import "../builtin"} 再 {@code import "../scifi"}，
 * 因此本屏排在七屏之后，不抢默认激活屏。</p>
 *
 * @since 4.0.0.52
 */
import { registerBigScreens } from "./registry";
import previewUrl from "./assets/previews/scifi-demo.svg?url";
import type { BigScreenRegistration } from "./types";

const scifiScreens: BigScreenRegistration[] = [
  {
    id: "scifi-demo",
    title: "TechUI SciFi 示例屏",
    description: "以 @techui/scifi 免费 SVG 组件拼装的科技风示例大屏。",
    category: "operations",
    label: "SCIFI DEMO",
    width: 1920,
    height: 1080,
    preview: previewUrl,
    tags: ["TechUI SciFi", "SVG 组件", "组件工厂"],
    source: "scifi",
    component: () => import("./screens/ScifiDemoScreen.vue").then((m) => m.default),
  },
];

registerBigScreens(scifiScreens);
