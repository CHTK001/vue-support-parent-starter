<script setup lang="ts">
/**
 * 防火墙过滤器配置面板（firewall / ip 共用）。
 *
 * <p>和其它专用面板一样只做「参数编辑」：真正的名单与限流语义在后端
 * {@code FirewallServerFilter} / {@code IpServerFilter} 里，前端不重复实现判定。</p>
 *
 * <p>布局按「先决定拦谁、再决定多快」排：名单模式与 IP 列表在上，限流在下。</p>
 */
import { computed } from 'vue';
import ReInput from '@repo/ui/re-input';
import ReInputNumber from '@repo/ui/re-input-number';
import ReSelect from '@repo/ui/re-select';
import type { FilterTypeMeta } from '../../api/serviceManage';
import { normalizeFilterType } from './index';
import ScFilterSectionCard from './ScFilterSectionCard.vue';

const props = defineProps<{
  /** 插件元数据 */
  meta: FilterTypeMeta | null;
  /** 该实例的过滤器类型 */
  filterType: string;
  /** 当前参数（v-model） */
  modelValue: Record<string, string>;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: Record<string, string>): void;
}>();

/** 名单模式选项 */
const MODE_OPTIONS = [
  { label: '黑名单（拒绝列表内 IP）', value: 'blacklist' },
  { label: '白名单（只允许列表内 IP）', value: 'whitelist' },
];

/** 当前是否白名单模式 */
const isWhitelist = computed(() => (props.modelValue.mode || 'blacklist') === 'whitelist');

/** 是否支持限流（ip 类型只管名单；后端 SPI 大写下发，先归一） */
const supportsRateLimit = computed(() => normalizeFilterType(props.filterType) !== 'ip');

/** IP 条数：给一行「已填 N 个」的即时反馈 */
const ipCount = computed(() =>
  String(props.modelValue.ips || '')
    .split(/[,;\s]+/)
    .filter(Boolean).length,
);

/**
 * 写回单个参数。
 *
 * @param key   参数名
 * @param value 参数值
 */
function patch(key: string, value: string): void {
  emit('update:modelValue', { ...props.modelValue, [key]: value });
}
</script>

<template>
  <div class="fwp">
    <ScFilterSectionCard
      title="名单模式"
      :desc="isWhitelist ? '只有列表内的 IP 能访问' : '列表内的 IP 会被拒绝'"
      :no="1"
    >
      <ReSelect
        :model-value="props.modelValue.mode || 'blacklist'"
        :data="MODE_OPTIONS"
        aria-label="名单模式"
        class="fwp-control"
        @update:model-value="(v: any) => patch('mode', String(v))"
      />
    </ScFilterSectionCard>

    <ScFilterSectionCard
      title="IP 列表"
      :desc="`已填 ${ipCount} 个 · 逗号或换行分隔`"
      :no="2"
    >
      <ReInput
        :model-value="props.modelValue.ips || ''"
        aria-label="IP 列表"
        type="textarea"
        :rows="4"
        placeholder="10.0.0.1, 10.0.0.2&#10;192.168.1.0/24 不支持网段，请写具体 IP"
        class="fwp-control"
        @update:model-value="(v: any) => patch('ips', String(v))"
      />
    </ScFilterSectionCard>

    <ScFilterSectionCard
      v-if="supportsRateLimit"
      title="限流"
      desc="按客户端 IP 令牌桶；0 表示不限"
      :no="3"
    >
      <div class="fwp-row">
        <label>
          <span>每秒请求数</span>
          <ReInputNumber
            class="fwp-number"
            :model-value="Number(props.modelValue.qps || 0)"
            aria-label="每秒请求数"
            :min="0"
            :step="1"
            @update:model-value="(v: any) => patch('qps', String(v ?? 0))"
          />
        </label>
        <label>
          <span>突发容量</span>
          <ReInputNumber
            class="fwp-number"
            :model-value="Number(props.modelValue.burst || 0)"
            aria-label="突发容量"
            :min="0"
            :step="1"
            @update:model-value="(v: any) => patch('burst', String(v ?? 0))"
          />
        </label>
      </div>
      <p class="fwp-note">
        命中名单返回 403；超过配额返回 429。tcp-proxy 没有状态码，直接断开连接。
      </p>
    </ScFilterSectionCard>
  </div>
</template>

<style scoped lang="scss">
.fwp {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.fwp-control {
  grid-column: 1 / -1;
  width: 100%;
}

.fwp-row {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
  gap: 10px 16px;
}

.fwp-row label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}
.fwp-number {
  width: 100%;
}

.fwp-note {
  grid-column: 1 / -1;
  margin: 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--el-text-color-placeholder);
}
</style>
