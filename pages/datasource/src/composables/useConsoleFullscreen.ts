/**
 * 控制台「弹出新页面 · 纯组件沉浸式」能力。
 *
 * <p>本包产出的每个管理控制台都有同名 `/full` standalone 变体（见 `routes.ts` 的
 * `createDatasourceManageRoutes`：`standalone: true` 注册为顶层路由，不套应用外壳）。
 * 在新标签页打开 `/full` 后，整个视口就是控制台本身——没有侧边栏、顶栏、页签栏，
 * 即「纯组件沉浸式」。</p>
 *
 * <p>本组合式函数只做三件事：判断当前是否已经在全屏态、算出当前控制台的 `/full` 路径、
 * 生成带当前查询参数（如 `datasourceId`）的新页面地址并打开。`router.resolve` 会自动
 * 走宿主的加密 query 编码，因此这里传明文，不重复加密。</p>
 *
 * @author CH
 * @since 4.0.0.44
 */
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";

export type ConsoleFullscreenQuery = Record<string, string | number | boolean | null | undefined>;

export function useConsoleFullscreen() {
  const route = useRoute();
  const router = useRouter();

  /** 当前是否处于 standalone 全屏控制台（/xxx/full） */
  const isFullscreen = computed(() => route.meta?.standalone === true);

  /** 当前控制台对应的全屏路由路径（已全屏时就是当前路径） */
  const fullPath = computed(() => {
    const path = (route.path || "").replace(/\/+$/, "");
    return path.endsWith("/full") ? path : `${path}/full`;
  });

  /** 当前控制台在应用内的工作台路由路径（已全屏时去掉 /full） */
  const workbenchPath = computed(() => fullPath.value.replace(/\/full$/, "") || "/");

  /** 把 route.query 归一成可合并的字符串字典（数组只取首项） */
  function currentQuery(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(route.query)) {
      if (typeof value === "string") {
        out[key] = value;
      } else if (Array.isArray(value) && typeof value[0] === "string") {
        out[key] = value[0];
      }
    }
    return out;
  }

  /**
   * 生成全屏页面的 href（供 `window.open` / 调试断言使用）。
   * 保留当前路由的全部查询参数，并用 `extra` 覆盖或追加。
   */
  function fullHref(extra?: ConsoleFullscreenQuery): string {
    const query = currentQuery();
    if (extra) {
      for (const [key, value] of Object.entries(extra)) {
        if (value === undefined || value === null || value === "") {
          continue;
        }
        query[key] = String(value);
      }
    }
    return router.resolve({ path: fullPath.value, query }).href;
  }

  /** 当前应用是否注册了该全屏路由（防止在不带管理页的宿主里弹出空白页） */
  const fullRouteRegistered = computed(() =>
    router.getRoutes().some((record) => record.path.replace(/\/+$/, "") === fullPath.value),
  );

  /**
   * 在弹出的新标签页里打开当前控制台的全屏版（纯组件沉浸式）。
   *
   * @param extra 追加/覆盖的查询参数（如 `{ panel: "users" }`）
   * @returns 是否成功发起打开（全屏路由未注册时返回 false，不打开空白页）
   */
  function openFullPage(extra?: ConsoleFullscreenQuery): boolean {
    if (!fullRouteRegistered.value) {
      return false;
    }
    // window.open 必须留在用户手势的同步栈里：这里不做任何 await
    window.open(fullHref(extra), "_blank", "noopener");
    return true;
  }

  return {
    isFullscreen,
    fullPath,
    workbenchPath,
    fullRouteRegistered,
    fullHref,
    openFullPage,
  };
}
