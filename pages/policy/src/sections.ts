import type { Component } from "vue";

/**
 * 策略控制台分区注册表：内置九个分区之外，允许其它模块（{@code @pages/x}）注册自定义分区。
 *
 * <p>集成点：其它页面包在模块加载期调用
 * {@code registerPolicySection({ name, label, caption, icon, component })}，
 * 就能往策略控制台左侧导航追加一个分区并在内容区渲染自己的组件，
 * 无需改动 {@code PolicyTask.vue}。模块导入顺序即展示顺序的先序；内置九区固定在最前，
 * 外部分区缺省排其后，需要插队时给 {@code order}（数值越小越靠前）。</p>
 *
 * <p>{@code component} 传懒加载 loader（{@code () => import('./X.vue')}）或组件本身，
 * 与 {@code registerMenuViewModules} 的懒加载口径一致。</p>
 */
export interface PolicySectionDefinition {
  /** 分区键（全局唯一，不要与内置 overview/hotreload/ratelimit/blackwhite/gray/header/route/center/logs 冲突） */
  name: string;
  /** 左侧导航标题 */
  label: string;
  /** 左侧导航副标题 */
  caption: string;
  /** 导航图标（ReIcon name，缺省 Grid） */
  icon?: string;
  /** 内容区组件（懒加载 loader 或组件本身） */
  component: Component | (() => Promise<unknown>);
  /** 相对内置九区之后的插入位；数字越小越靠前（缺省排最后） */
  order?: number;
}

const EXTERNAL_SECTIONS: PolicySectionDefinition[] = [];

/**
 * 注册一个策略控制台外部分区（重复 name 静默忽略，先注册先生效）。
 */
export function registerPolicySection(def: PolicySectionDefinition): void {
  if (EXTERNAL_SECTIONS.some((s) => s.name === def.name)) {
    return;
  }
  EXTERNAL_SECTIONS.push(def);
}

/**
 * 读取全部外部分区（按 order 升序）。
 */
export function getPolicySections(): PolicySectionDefinition[] {
  return [...EXTERNAL_SECTIONS].sort(
    (a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER),
  );
}
