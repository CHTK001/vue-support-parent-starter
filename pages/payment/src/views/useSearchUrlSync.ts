import { watch, type Ref } from "vue";
import { useRoute, useRouter } from "vue-router";

/**
 * 搜索模型与 URL query 双向同步（字符串键）。
 * 只在值实际变化时回写 query，避免路由循环。
 */
export function useSearchUrlSync(
  model: Ref<Record<string, unknown>>,
  options: { onChange?: () => void } = {},
): void {
  const route = useRoute();
  const router = useRouter();
  let applying = false;

  const applyQuery = () => {
    applying = true;
    for (const [key, value] of Object.entries(route.query)) {
      if (typeof value === "string") model.value[key] = value;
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
      const query: Record<string, string> = {};
      for (const [key, value] of Object.entries(next)) {
        if (value === null || value === undefined || value === "" || Array.isArray(value)) continue;
        query[key] = String(value);
      }
      if (JSON.stringify(query) === JSON.stringify(route.query)) return;
      void router.replace({ query });
    },
    { deep: true },
  );
}
