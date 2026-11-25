/**
 * vue-sliding-puzzle 三方拼图验证码组件的类型垫片（登录滑块验证 puzzle 形态的实现库）。
 *
 * 注意：本文件必须是「全局脚本」形态——不能出现顶层 import/export。
 * 若写成模块（如末尾加 export {}），declare module 会被 TS 当成模块增强而非环境声明，
 * 对已解析到真实 JS 文件的包不生效（实测：全局形态通过 / 模块形态 TS2307）。
 *
 * 包内 typings 指向不存在的 dist/main.d.ts，这里按包真实导出补最小类型面：
 * 默认导出组件（props 见下）+ "./css" 样式入口；组件仅暴露 reset()。
 */
declare module "vue-sliding-puzzle" {
  import type { DefineComponent } from "vue";

  export interface VcodeProps {
    /** 是否显示（type="inside" 原地渲染时必须为 true 才会首绘） */
    show?: boolean;
    /** 形态：inside=原地渲染（不挂 body 遮罩）；缺省为弹层 */
    type?: "inside" | "popup";
    /** 画布宽（px，默认 310） */
    canvasWidth?: number;
    /** 画布高（px，默认 160） */
    canvasHeight?: number;
    /** 拼图块缩放（0.2~2，默认 1） */
    puzzleScale?: number;
    /** 滑块宽（px，默认 50） */
    sliderSize?: number;
    /** 底图候选池（每次重绘随机取一张并自动防重复；缺省用库内置随机渐变图） */
    imgs?: string[];
    /** 判定容差（px，默认 10） */
    range?: number;
    /** 干扰拼图块数量（0=无干扰，默认 0） */
    interferenceDiagramCount?: number;
    /** 滑轨提示文案 */
    sliderText?: string;
    /** 成功文案 */
    successText?: string;
    /** 失败文案 */
    failText?: string;
  }

  const Vcode: DefineComponent<VcodeProps, { reset: () => void }, Record<string, never>>;
  export default Vcode;
}

/** vue-sliding-puzzle 样式入口（包内 dist/main.css） */
declare module "vue-sliding-puzzle/css";
