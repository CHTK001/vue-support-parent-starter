<!--
  BlockKpi —— 指标卡区块：单值 + 单位。

  取值优先级：记录首行的 valueKey → 记录首行的 valuePath → 原始载荷的 valuePath。
  取不到有限数值就显示「--」，不伪造数据。
-->
<script setup lang="ts">
import { computed } from "vue";
import { useBlockData } from "../useBlockData";
import { formatNumber, numberKeys, pickValue, recordNumber } from "../blockData";
import type { BigscreenBlock } from "../types";

const props = defineProps<{ block: BigscreenBlock }>();
const { records, raw, error, loading } = useBlockData(() => props.block);

const display = computed(() => {
  const fromRecord = records.value.length ? recordNumber(records.value[0], numberKeys(props.block)) : null;
  if (fromRecord !== null) {
    return formatNumber(fromRecord);
  }
  const path = props.block.options?.valuePath;
  if (path) {
    const nested = pickValue(raw.value, path);
    const num = typeof nested === "number" ? nested : typeof nested === "string" ? Number(nested) : NaN;
    if (Number.isFinite(num)) {
      return formatNumber(num);
    }
  }
  return null;
});
</script>

<template>
  <div class="bs-kpi">
    <span v-if="error" class="bs-status__error">{{ error }}</span>
    <span v-else-if="loading" class="bs-status__hint">加载中…</span>
    <template v-else>
      <span class="bs-kpi__value">{{ display ?? "--" }}</span>
      <span v-if="block.options?.unit" class="bs-kpi__unit">{{ block.options.unit }}</span>
    </template>
  </div>
</template>

<style scoped>
.bs-kpi {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
}

.bs-kpi__value {
  font-size: 34px;
  line-height: 1.1;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: #e8f4ff;
  text-shadow: 0 0 18px rgba(56, 189, 248, 0.45);
}

.bs-kpi__unit {
  font-size: 13px;
  color: #7dd3fc;
  margin-left: 6px;
}
</style>
