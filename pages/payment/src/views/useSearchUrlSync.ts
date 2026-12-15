import { watch, type Ref } from "vue";
import { useRoute, useRouter } from "vue-router";

/**
 * 搜索模型与 URL query 双向同步（字符串键）。
 * 只在值实际变化时回写 query，避免路由循环。
 */
export function useSearchUrlSync(
  model: Ref<Record<string, unknown>> | Record<string, unknown>,
  options: { onChange?: () => void; prefix?: string } = {},
): void {
  // reactive 对象与 ref 统一成取值函数（分账页用 reactive 筛选模型）
  const getModel = (): Record<string, unknown> =>
    (model as Ref<Record<string, unknown>>).value ?? (model as Record<string, unknown>);
  const route = useRoute();
  const router = useRouter();
  const prefix = options.prefix ?? "";
  // 同页多表用 prefix 隔离键名（如券页 tpl_/cpn_、对账页 stmt_/diff_），无前缀页行为不变
  const own = (key: string) => !prefix || key.startsWith(prefix);
  let applying = false;

  const applyQuery = () => {
    applying = true;
    for (const [key, value] of Object.entries(route.query)) {
      if (!own(key) || typeof value !== "string") continue;
      getModel()[prefix ? key.slice(prefix.length) : key] = value;
    }
    applying = false;
  };
  applyQuery();

  watch(
    () => route.query,
    () => {
      applyQuery();
      options.onChange?.();
    },
  );

  watch(
    model,
    (next) => {
      if (applying) return;
      const query: Record<string, string> = { ...(route.query as Record<string, string>) };
      let changed = false;
      for (const key of Object.keys(query)) if (!own(key)) delete query[key];
      for (const [key, value] of Object.entries(next)) {
        const qk = prefix + key;
        if (value === null || value === undefined || value === "" || Array.isArray(value)) {
          if (qk in query) { delete query[qk]; changed = true; }
          continue;
        }
        if (query[qk] !== String(value)) { query[qk] = String(value); changed = true; }
      }
      if (!changed && JSON.stringify(query) === JSON.stringify(route.query)) return;
      void router.replace({ query });
    },
    { deep: true },
  );
}
