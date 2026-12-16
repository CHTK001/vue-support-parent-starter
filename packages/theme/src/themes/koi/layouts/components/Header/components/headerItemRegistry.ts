/**
 * 顶栏条目动态注册表（koi Header）
 *
 * <p>内置/扩展条目写在 headerItems.ts 的静态表里；业务模块（如 `@pages/signin`）
 * 不应为了往顶栏加一个入口就去改主题包的静态表。这里提供与
 * `registerHeaderBigscreen` 同款的安装期注册点：模块在自己的 install 阶段
 * 调用一次 {@link registerHeaderItem}，宿主顶栏即可渲染该条目。</p>
 *
 * <p><b>显隐仍由 setting 决定</b>：</p>
 * <ul>
 *   <li>配了 `other.toolbar.items` 的应用：必须在 items 里列出该 key 才渲染
 *       （与 envBadge 等扩展条目同口径，装上不等于出现）；</li>
 *   <li>未配 items 的应用：注册即出现在固有顺序末尾；</li>
 *   <li>`other.toolbar.&lt;flag&gt;: false` 或用户偏好关闭时一律隐藏
 *       （见 toolbarPrefs 的部署/偏好双开关）。</li>
 * </ul>
 */
import type { HeaderItemDef } from "./headerItems";

const registered = new Map<string, HeaderItemDef>();

/**
 * 注册一个顶栏条目（安装期调用；同 key 后注册覆盖先注册）。
 *
 * @param def 条目定义，`key` 必填且非空，否则忽略
 */
export function registerHeaderItem(def: HeaderItemDef): void {
  const key = String(def?.key ?? "").trim();
  if (!key) return;
  registered.set(key, { ...def, key });
}

/** 已注册的条目（按注册顺序；供 ReToolbar 与 headerItems 合并解析） */
export function registeredHeaderItems(): HeaderItemDef[] {
  return [...registered.values()];
}

/** 按 key 查已注册条目 */
export function findRegisteredHeaderItem(key: string): HeaderItemDef | undefined {
  return registered.get(String(key ?? "").trim());
}

/** 清空注册（仅测试/热重载复位用） */
export function resetHeaderItems(): void {
  registered.clear();
}
