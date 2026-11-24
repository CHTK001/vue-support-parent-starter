/**
 * SQL 试跑结果表（数据源运行时管理）。
 *
 * <p>rows 是数组的数组，按列下标转成行对象渲染；EXPLAIN 语句以「执行计划」
 * 徽标呈现，与普通结果集区分。原样自 DsHubView 内联组件抽取。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { computed, defineComponent, h, type PropType, type VNode } from "vue";
import { ElTable, ElTableColumn, ElTag } from "element-plus";
import type { DsQueryResult } from "../api/dsHubApi";

export default defineComponent({
  name: "DsQueryResultTable",
  props: {
    result: { type: Object as PropType<DsQueryResult | null>, default: null },
    /** EXPLAIN 试跑结果按执行计划样式呈现 */
    explain: { type: Boolean, default: false },
  },
  setup(props) {
    const rows = computed(() =>
      (props.result?.rows ?? []).map((r) =>
        Object.fromEntries(r.map((v, i) => [String(i), v] as [string, unknown])),
      ),
    );
    const fmt = (v: unknown): string => (v === null || v === undefined ? "NULL" : String(v));
    return () => {
      if (!props.result) return null as unknown as VNode;
      const head = props.explain
        ? [
            h("div", { class: "qr-explain-head" }, [
              h(ElTag, { size: "small", type: "warning" }, () => "EXPLAIN 执行计划"),
              h("span", { class: "qr-explain-note" }, "返回的是查询执行计划，不是数据行"),
            ]),
          ]
        : [];
      return h("div", { class: props.explain ? "qr qr--explain" : "qr" }, [
        ...head,
        h(ElTable, { data: rows.value, border: true, size: "small", maxHeight: 360 }, {
          default: () => props.result!.columns.map((c, i) =>
            h(ElTableColumn, { key: i, label: c, prop: String(i), minWidth: props.explain ? 220 : 120 }, {
              default: ({ row }: { row: Record<string, unknown> }) => fmt(row[String(i)]),
            }),
          ),
        }),
        h("div", { class: "sql-meta" },
          `${props.result.rowCount} 行${props.result.truncated ? "（已截断，仅显示前 200 行）" : ""} · ${props.result.elapsedMs}ms`),
      ]);
    };
  },
});
