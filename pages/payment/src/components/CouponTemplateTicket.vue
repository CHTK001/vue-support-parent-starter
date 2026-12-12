<script setup lang="ts">
import { computed } from "vue";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import { COUPON_TEMPLATE_STATUSES, COUPON_TYPES, type CouponTemplateVO } from "../api/paymentApi";
import { ENABLED_STATUS_TAG, enumLabel, fmtAmount, fmtTime } from "../views/payCommon";

const props = defineProps<{
  template: CouponTemplateVO;
  /** 正在删除的模板 id；父页删除在途时禁用整组行操作。 */
  deleteBusyId?: number | null;
}>();
defineEmits<{
  edit: [template: CouponTemplateVO];
  issue: [template: CouponTemplateVO];
  delete: [template: CouponTemplateVO];
}>();

const limited = computed(() => (props.template.totalCount ?? 0) > 0);
const remaining = computed(() => Math.max((props.template.totalCount ?? 0) - (props.template.issuedCount ?? 0), 0));
const progress = computed(() => {
  const total = props.template.totalCount ?? 0;
  return total > 0 ? Math.min(100, Math.max(0, (props.template.issuedCount ?? 0) / total * 100)) : null;
});
const issueDisabled = computed(() => props.template.status !== "ENABLED"
  || props.template.merchantId == null || (limited.value && remaining.value === 0));
</script>

<template>
  <article class="pay-coupon-ticket" :class="{ 'pay-coupon-ticket--disabled': template.status !== 'ENABLED' }" :aria-label="template.name">
    <div class="pay-coupon-ticket__amount">
      <strong class="pay-amount"><small>¥</small>{{ fmtAmount(template.amount) }}</strong>
      <span>{{ template.typeDesc ?? enumLabel(COUPON_TYPES, template.type) }}</span>
    </div>
    <div class="pay-coupon-ticket__identity">
      <h3>{{ template.name }}</h3>
      <p>
        <span v-if="Number(template.minOrderAmount) > 0">满 {{ fmtAmount(template.minOrderAmount) }} 元可用</span>
        <span v-else>无门槛使用</span>
        <span>每人限领 {{ Number(template.perUserLimit ?? 0) > 0 ? template.perUserLimit : 1 }} 张</span>
      </p>
      <p class="pay-coupon-ticket__meta">
        <span>商户 {{ template.merchantName || '商户信息不可用' }}</span>
        <span>创建 {{ fmtTime(template.createdAt) }}</span>
      </p>
      <p v-if="template.remark" class="pay-coupon-ticket__remark">{{ template.remark }}</p>
    </div>
    <div class="pay-coupon-ticket__quota">
      <span class="pay-coupon-ticket__label">发放 / 总量</span>
      <p class="pay-amount">{{ template.issuedCount ?? 0 }} <span>/ {{ limited ? template.totalCount : '不限' }}</span></p>
      <div v-if="progress !== null" class="pay-coupon-ticket__progress" :class="{ 'is-exhausted': remaining === 0 }" role="meter" aria-label="发放额度使用比例" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="progress" :aria-valuetext="`已发放${template.issuedCount ?? 0}张，总量${template.totalCount}张`">
        <span :style="{ width: `${progress}%` }" />
      </div>
      <span v-else class="pay-coupon-ticket__label">总量不限</span>
    </div>
    <div class="pay-coupon-ticket__validity">
      <p v-if="template.validStartAt && template.validEndAt">
        <time>{{ fmtTime(template.validStartAt) }}</time><span>至 {{ fmtTime(template.validEndAt) }}</span>
      </p>
      <p v-else-if="template.validDays">领取后 {{ template.validDays }} 天有效</p>
      <p v-else>有效期 —</p>
      <span class="pay-coupon-ticket__label">{{ limited ? (remaining === 0 ? '配额已用尽' : `剩余 ${remaining} 张`) : '发放数量不限' }}</span>
    </div>
    <div class="pay-coupon-ticket__actions">
      <ReTag :type="ENABLED_STATUS_TAG[template.status] ?? 'info'" size="small">{{ enumLabel(COUPON_TEMPLATE_STATUSES, template.status) }}</ReTag>
      <div>
        <ReButton layout="square" icon="Edit" :tip="`编辑模板${template.name}`" :aria-label="`编辑模板${template.name}`" :loading="deleteBusyId === template.id" :disabled="deleteBusyId != null" @click="$emit('edit', template)" />
        <ReButton layout="square" type="primary" icon="Promotion" :disabled="issueDisabled || deleteBusyId != null" :tip="issueDisabled ? '当前模板不可发放' : '向用户发放优惠券'" :aria-label="`向用户发放${template.name}`" @click="$emit('issue', template)" />
        <ReButton layout="square" type="danger" icon="Delete" :tip="Number(template.issuedCount ?? 0) > 0 ? '已发放，请编辑为停用' : '删除'" :aria-label="`删除模板${template.name}`" :loading="deleteBusyId === template.id" :disabled="Number(template.issuedCount ?? 0) > 0 || deleteBusyId != null" @click="$emit('delete', template)" />
      </div>
    </div>
  </article>
</template>
