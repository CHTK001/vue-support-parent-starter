/**
 * `vue-sliding-puzzle` 未随包提供类型声明。
 *
 * 该声明只在本目录的 `ReSliderVerify.vue` 里通过
 * `/// <reference path="./vue-sliding-puzzle.d.ts" />` 引入，
 * 避免污染全局类型（其它宿主不加载本文件就不会看到它）。
 */
declare module "vue-sliding-puzzle" {
  import type { DefineComponent } from "vue";
  const Vcode: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>;
  export default Vcode;
}

declare module "vue-sliding-puzzle/css";
