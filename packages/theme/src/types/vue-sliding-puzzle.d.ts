declare module "vue-sliding-puzzle" {
  import type { DefineComponent } from "vue";

  /**
   * `vue-sliding-puzzle` 未随包提供类型声明，这里给出最小可用声明：
   * props 全部按可选 `unknown` 处理，仅保证 `import Vcode from "vue-sliding-puzzle"`
   * 与模板里 `:src` / `:tolerance` / `@success` / `@fail` 等绑定可通过类型检查。
   */
  const Vcode: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>;
  export default Vcode;
}

declare module "vue-sliding-puzzle/css";
