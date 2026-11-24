/**
 * DDL 执行/预览结果表（顶部汇总 + 预览/已执行徽标）。
 *
 * <p>原样自 DsHubView 内联组件抽取。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { computed, defineComponent, h, type PropType, type VNode } from "vue";
import { ElTable, ElTableColumn, ElTag } from "element-plus";
import type { DdlStepResult } from "../api/dsHubApi";

export default defineComponent({
  name: "DsDdlResultTable",
  props: {
    rows: { type: Array as PropType<DdlStepResult[]>, default: () => [] },
    mode: { type: String as PropType<"preview" | "applied">, default: "applied" },
  },
  setup(props) {
    const stat = computed(() => ({
      success: props.rows.filter((r) => !r.skipped && r.success === true).length,
      failed: props.rows.filter((r) => r.success === false).length,
      skipped: props.rows.filter((r) => r.skipped).length,
      pending: props.rows.filter((r) => !r.skipped && r.success !== true && r.success !== false).length,
    }));
    return () => {
      if (!props.rows.length) return null as unknown as VNode;
      const s = stat.value;
      const summary = h("div", { class: "ddl-summary" }, [
        h(ElTag, { size: "small", type: props.mode === "preview" ? "info" : "success" },
          () => (props.mode === "preview" ? "预览（未执行）" : "已执行")),
        h("span", `共 ${props.rows.length} 项`),
        h("span", { class: "ddl-stat ddl-ok" }, `成功 ${s.success}`),
        h("span", { class: "ddl-stat ddl-bad" }, `失败 ${s.failed}`),
        h("span", { class: "ddl-stat ddl-warn" }, `跳过 ${s.skipped}`),
        s.pending > 0 ? h("span", { class: "ddl-stat ddl-mute" }, `待执行 ${s.pending}`) : null,
      ]);
      const table = h(ElTable, { data: props.rows, border: true, size: "small", class: "ddl-result" }, {
        default: () => [
          h(ElTableColumn, { prop: "db", label: "分库", minWidth: 160 }),
          h(ElTableColumn, { prop: "table", label: "物理表", minWidth: 160 }),
          h(ElTableColumn, { label: "结果", width: 110 }, {
            default: ({ row }: { row: DdlStepResult }) => {
              if (row.skipped) return h(ElTag, { size: "small", type: "warning" }, () => "跳过");
              if (row.success === true) return h(ElTag, { size: "small", type: "success" }, () => "成功");
              if (row.success === false) return h(ElTag, { size: "small", type: "danger" }, () => "失败");
              return h(ElTag, { size: "small", type: "info" }, () => "待执行");
            },
          }),
          h(ElTableColumn, { prop: "message", label: "说明", minWidth: 160, showOverflowTooltip: true }),
          h(ElTableColumn, { prop: "sql", label: "SQL", minWidth: 260, showOverflowTooltip: true }),
        ],
      });
      return h("div", [summary, table]);
    };
  },
});
