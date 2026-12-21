/** Kubai Icons 的 ReIcon 命名空间：`kubai:<kebab-case-name>`。 */
export const KUBAI_ICON_PREFIX = "kubai:";

/**
 * 选择器默认展示的常用 Kubai 图标。
 *
 * ReIcon 接受完整的 Kubai 名称；这里仅保留常用入口，避免把整套目录元数据
 * 放进公共首屏。业务仍可通过 ReIconSelect 的 icons/tabs 注入更多名称。
 */
export const KUBAI_ICON_NAMES: readonly string[] = [
  "kubai:folder",
  "kubai:folder-open",
  "kubai:file",
  "kubai:files",
  "kubai:archive",
  "kubai:clipboard",
  "kubai:search",
  "kubai:settings",
  "kubai:menu",
  "kubai:plus-square",
  "kubai:trash",
  "kubai:filter",
  "kubai:eye",
  "kubai:link",
  "kubai:loader",
  "kubai:maximize",
  "kubai:minimize",
  "kubai:more-horizontal",
  "kubai:more-vertical",
  "kubai:pin",
  "kubai:pointer",
  "kubai:sort",
  "kubai:star",
  "kubai:download",
  "kubai:upload",
  "kubai:arrow-left",
  "kubai:arrow-right",
  "kubai:chevron-down",
  "kubai:chevron-right",
  "kubai:circle-check",
  "kubai:circle-x",
  "kubai:triangle-alert",
  "kubai:bell",
  "kubai:bell-ring",
  "kubai:mail",
  "kubai:message-circle",
  "kubai:user",
  "kubai:user-group",
  "kubai:grid",
  "kubai:list-view",
  "kubai:table",
];

/** 是否是 Kubai 图标名。名称本体交给 Kubai DynamicIcon 做按需加载。 */
export function isKubaiIconName(name: unknown): name is string {
  return typeof name === "string" && name.startsWith(KUBAI_ICON_PREFIX) && name.length > KUBAI_ICON_PREFIX.length;
}

/** 去掉 ReIcon 命名空间，得到 Kubai Icons 的 kebab-case 名称。 */
export function kubaiIconName(name: string): string {
  return name.slice(KUBAI_ICON_PREFIX.length);
}
