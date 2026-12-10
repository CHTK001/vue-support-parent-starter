/**
 * 临时验收占位（2026-12-09）：pages/server 的 utils/hostHighlight.ts 被 git clean 事故删除。
 * 导出同名符号：版本号（响应式）+ 样式函数（空）+ 递增函数（空）。
 * 仅用于本次测速页验收，验收后删除；由其它会话按真实契约重建。
 */
import { ref } from "vue";

export const highlightRulesVersion = ref(0);

export function bumpHighlightRules(): void {
  /* no-op */
}

export function highlightStyleOf(_rules?: unknown, _target?: unknown): Record<string, string> {
  return {};
}
