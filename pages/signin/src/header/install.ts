/**
 * 签到模块的顶栏安装器
 *
 * <p>`@pages/signin` 的宿主（如 system 壳）在启动时调用一次
 * `installSigninHeader(registerHeaderItem)`：把顶栏签到入口注册进
 * `@repo/theme` 的顶栏注册表。模块本身不依赖 `@repo/theme`
 * （注册函数由宿主传入），保持 pages → theme 的依赖方向不反转。</p>
 *
 * <p>显隐由 setting 决定：宿主 `app.yaml` 的 `other.toolbar.items` 里列出
 * `signin` 才渲染；`other.toolbar.signin: false` 可强制关闭；
 * 用户偏好（顶栏设置抽屉）在其之上。</p>
 */
import { defineAsyncComponent, type Component } from "vue";

/** 顶栏条目定义（与 `@repo/theme` 的 HeaderItemDef 结构一致，避免包依赖） */
export interface SigninHeaderItemDef {
  key: string;
  component: Component;
  flag?: string;
  collapsible?: boolean;
  priority?: "high" | "normal";
}

/** 宿主注入的注册函数（即 `@repo/theme` 的 registerHeaderItem） */
export type HeaderItemRegister = (def: SigninHeaderItemDef) => void;

/** 顶栏签到条目定义（组件按需加载，避免把签到 API 拖进首屏） */
export function createSigninHeaderItem(): SigninHeaderItemDef {
  return {
    key: "signin",
    component: defineAsyncComponent(() => import("./ReSignInEntry.vue")),
    flag: "signin",
    collapsible: false,
    priority: "high",
  };
}

/**
 * 安装顶栏签到入口。
 *
 * @param register 宿主注入的顶栏条目注册函数
 * @returns 是否注册成功（key 缺失等异常返回 false）
 */
export function installSigninHeader(register: HeaderItemRegister): boolean {
  if (typeof register !== "function") return false;
  const item = createSigninHeaderItem();
  register(item);
  return true;
}
