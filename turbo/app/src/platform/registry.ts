/**
 * @repo/app/platform —— 平台注册表（分发点）
 *
 * <p>统一入口 {@code createContextApp} 只在这里查表：一行分发，
 * 没有 {@code if (platform === ...)} 的散落分支。新增平台 = 新增一个实现文件 +
 * 在 {@link FACTORIES} 里加一行。</p>
 *
 * <p><b>引用边界：</b>本文件只静态引用 web 实现。<b>小程序适配器不再从包根引入</b>
 * ——之前静态引入会把小程序运行时（uni storage / uni.request 等）拖进所有
 * Web 应用的模块图。小程序工程经 vite alias 把 {@code @repo/app} 整体解析到
 * {@code @repo/app/wechat-miniapp} 专用入口（与 React 移到 {@code @repo/app/react}
 * 子路径同一先例），包根的小程序分支只在「Web 侧误传
 * {@code platform: "wechat-miniapp"}」时可达，运行时给出指路报错。</p>
 */
import { webAdapter } from "./web.adapter";
import type { AppPlatform } from "./types";
import type { MpAppBuilder } from "../wechat-miniapp/createMpApp";
import type { VueAppBuilder } from "../createVueApp";
import type { CreateAppOptions } from "../types";

/** 平台 → 装配工厂（查表分发，缺省 web） */
const FACTORIES: Record<AppPlatform, (options: CreateAppOptions) => VueAppBuilder | MpAppBuilder> = {
  web: (options) => webAdapter.create(options),
  // 小程序不由包根装配（避免 Web 端拉入小程序运行时代码）：小程序工程经 vite
  // alias 把 @repo/app 解析到 @repo/app/wechat-miniapp 专用入口，本分支正常构建不可达。
  "wechat-miniapp": () => {
    throw new Error(
      '[@repo/app] platform: "wechat-miniapp" 不由包根装配：' +
        "请使用小程序专用入口 @repo/app/wechat-miniapp" +
        "（小程序工程已由 vite alias 自动解析，见 apps/vue-support-ai-miniapp-starter/vite.config.ts）。",
    );
  },
};

/**
 * 按平台装配应用构建器。
 *
 * @param options 启动选项；{@code platform} 缺省为 "web"
 * @returns Web → {@link VueAppBuilder}；小程序 → {@link MpAppBuilder}（仅经专用入口 / alias 命中）
 */
export function createByPlatform(options: CreateAppOptions = {}): VueAppBuilder | MpAppBuilder {
  return FACTORIES[options.platform ?? "web"](options);
}

export { webAdapter };
