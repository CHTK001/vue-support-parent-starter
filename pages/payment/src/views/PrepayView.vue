<!-- 统一预支付：按目标订单预存、按实际费用消费、剩余低于阈值自动退还结算（真实端点 /api/prepay/*）。 -->
<script setup lang="ts">
import { reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import ReButton from "@repo/ui/re-button";
import ReInput from "@repo/ui/re-input";
import { ReDescriptions, ReDescriptionsItem, ReFormItem } from "@repo/ui/re-kit";
import {
  createPrepayThirdPartyOrder,
  fetchPrepayStatus,
  prepayAdvance,
  prepayConsume,
  type PrepayResultVO,
} from "../api/paymentApi";
import { fmtAmount } from "./payCommon";
import { useDetailColumnCount } from "./useDetailColumnCount";

const detailColumnCount = useDetailColumnCount();
const orderNo = ref("");
const status = ref<PrepayResultVO | null>(null);
const statusError = ref("");
const statusBusy = ref(false);

const advanceForm = reactive({ amount: "", operator: "" });
const consumeForm = reactive({ amount: "", reason: "", operator: "" });
const busy = ref<"advance" | "third" | "consume" | null>(null);

function applyStatus(next: PrepayResultVO | null): void {
  status.value = next;
  if (next) statusError.value = "";
}
async function queryStatus(): Promise<void> {
  const no = orderNo.value.trim();
  if (!no) { ElMessage.warning("请输入目标订单号"); return; }
  statusBusy.value = true;
  try {
    applyStatus(await fetchPrepayStatus(no));
  } catch (error) {
    statusError.value = error instanceof Error ? error.message : "预支付状态查询失败";
    status.value = null;
  } finally { statusBusy.value = false; }
}
function requireOrderNo(): string | null {
  const no = orderNo.value.trim();
  if (!no) { ElMessage.warning("请输入目标订单号"); return null; }
  return no;
}
function validAmount(value: string): boolean {
  const n = Number(value);
  return Number.isFinite(n) && n > 0;
}
async function submitAdvance(): Promise<void> {
  const no = requireOrderNo();
  if (!no || busy.value) return;
  if (!validAmount(advanceForm.amount)) { ElMessage.warning("预付金额须为大于 0 的数字"); return; }
  try {
    await ElMessageBox.confirm(
      `将为订单 ${no} 预存 ¥${advanceForm.amount.trim()}（钱包台账直接入金），确认执行？`,
      "确认预存",
      { type: "warning", confirmButtonText: "确认预存", cancelButtonText: "取消" },
    );
  } catch { return; }
  busy.value = "advance";
  try {
    applyStatus(await prepayAdvance({ orderNo: no, prepayAmount: advanceForm.amount.trim(), operator: advanceForm.operator.trim() || undefined }));
    ElMessage.success("预存已完成，状态已回读");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "预存失败");
  } finally { busy.value = null; }
}
async function submitThirdParty(): Promise<void> {
  const no = requireOrderNo();
  if (!no || busy.value) return;
  if (!validAmount(advanceForm.amount)) { ElMessage.warning("预付金额须为大于 0 的数字"); return; }
  try {
    await ElMessageBox.confirm(
      `将为订单 ${no} 创建第三方预付款订单（¥${advanceForm.amount.trim()}），回调成功后自动入金，确认创建？`,
      "确认创建第三方预付款",
      { type: "warning", confirmButtonText: "确认创建", cancelButtonText: "取消" },
    );
  } catch { return; }
  busy.value = "third";
  try {
    const result = await createPrepayThirdPartyOrder({ orderNo: no, prepayAmount: advanceForm.amount.trim(), operator: advanceForm.operator.trim() || undefined });
    const target = result.payUrl || result.codeUrl || "";
    if (target) window.open(target, "_blank", "noopener");
    ElMessage.success(result.formHtml ? "第三方预付款订单已创建（表单已返回，请按渠道页面完成付款）" : "第三方预付款订单已创建");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "第三方预付款创建失败");
  } finally { busy.value = null; }
}
async function submitConsume(): Promise<void> {
  const no = requireOrderNo();
  if (!no || busy.value) return;
  if (!validAmount(consumeForm.amount)) { ElMessage.warning("消费金额须为大于 0 的数字"); return; }
  try {
    await ElMessageBox.confirm(
      `将按实际费用 ¥${consumeForm.amount.trim()} 消费订单 ${no}，剩余低于阈值时自动结束并退还，确认执行？`,
      "确认按实消费",
      { type: "warning", confirmButtonText: "确认消费", cancelButtonText: "取消" },
    );
  } catch { return; }
  busy.value = "consume";
  try {
    applyStatus(await prepayConsume({
      orderNo: no, amount: consumeForm.amount.trim(),
      reason: consumeForm.reason.trim() || undefined, operator: consumeForm.operator.trim() || undefined,
    }));
    ElMessage.success(status.value?.settled ? "消费已结算，剩余已退还" : "消费已记账，状态已回读");
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "按实消费失败");
  } finally { busy.value = null; }
}
</script>

<template>
  <div class="pay-page pay-page--prepay">
    <div class="pay-card prepay-card">
      <div class="prepay-head">
        <h2>统一预支付</h2>
        <span class="prepay-tip">先按预付金额入金，再按实际费用消费；剩余 ≤ 预付 × 20% 时自动结束并退还剩余。费用不得超过预付额。</span>
      </div>

      <el-form label-width="110px" class="pay-form prepay-form">
        <ReFormItem label="目标订单号" required>
          <div class="prepay-row">
            <ReInput v-model="orderNo" placeholder="支付订单号" aria-label="预支付目标订单号" />
            <ReButton type="primary" icon="Search" tip="查询预支付状态" aria-label="查询预支付状态" :loading="statusBusy" @click="queryStatus">查询状态</ReButton>
          </div>
        </ReFormItem>
      </el-form>

      <p v-if="statusError" class="prepay-error" role="alert">{{ statusError }}</p>
      <ReDescriptions v-if="status" :column="detailColumnCount" border size="small" class="pay-desc pay-desc--bordered">
        <ReDescriptionsItem label="订单号">{{ status.orderNo }}</ReDescriptionsItem>
        <ReDescriptionsItem label="状态">{{ status.status || "—" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="是否结算">{{ status.settled ? "已结算" : "未结算" }}</ReDescriptionsItem>
        <ReDescriptionsItem label="预付金额">¥{{ fmtAmount(status.prepayAmount) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="已消费">¥{{ fmtAmount(status.consumedAmount) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="剩余可用">¥{{ fmtAmount(status.remainingAmount) }}</ReDescriptionsItem>
        <ReDescriptionsItem label="本次退还">¥{{ fmtAmount(status.refundedAmount) }}</ReDescriptionsItem>
      </ReDescriptions>

      <div class="prepay-grid">
        <section class="prepay-panel">
          <h3>预存资金</h3>
          <el-form label-width="96px" class="pay-form">
            <ReFormItem label="预付金额（元）" required>
              <ReInput v-model="advanceForm.amount" placeholder="如 100.00" aria-label="预付金额" />
            </ReFormItem>
            <ReFormItem label="操作人">
              <ReInput v-model="advanceForm.operator" placeholder="留空使用系统默认" aria-label="预存操作人" />
            </ReFormItem>
          </el-form>
          <div class="pay-form-actions">
            <ReButton :disabled="busy !== null" @click="submitAdvance" :loading="busy === 'advance'">钱包预存</ReButton>
            <ReButton type="primary" :disabled="busy !== null" @click="submitThirdParty" :loading="busy === 'third'">创建第三方预付款</ReButton>
          </div>
          <p class="prepay-note">钱包预存为内部台账直接入金；第三方预付款会创建真实支付订单，回调成功后才自动入金，状态以查询回读为准。</p>
        </section>

        <section class="prepay-panel">
          <h3>按实消费</h3>
          <el-form label-width="96px" class="pay-form">
            <ReFormItem label="本次费用（元）" required>
              <ReInput v-model="consumeForm.amount" placeholder="如 81.00" aria-label="本次消费金额" />
            </ReFormItem>
            <ReFormItem label="消费说明">
              <ReInput v-model="consumeForm.reason" placeholder="如 实际服务费用" aria-label="消费说明" />
            </ReFormItem>
            <ReFormItem label="操作人">
              <ReInput v-model="consumeForm.operator" placeholder="留空使用系统默认" aria-label="消费操作人" />
            </ReFormItem>
          </el-form>
          <div class="pay-form-actions">
            <ReButton type="primary" :disabled="busy !== null" @click="submitConsume" :loading="busy === 'consume'">按实消费并结算</ReButton>
          </div>
          <p class="prepay-note">例：预付 100、费用 81 → 剩余 19（≤20%）即结束并退还 19。后端校验费用与剩余额度，前端不自行计算结论。</p>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pay-page--prepay { height: 100%; min-height: 0; }
.prepay-card { display: flex; flex-direction: column; gap: 16px; min-height: 0; overflow: auto; }
.prepay-head { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
.prepay-head h2 { margin: 0; font-size: 16px; }
.prepay-tip { color: var(--text-secondary); font-size: 12px; }
.prepay-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.prepay-error { color: var(--status-danger); margin: 0; font-size: 12px; }
.prepay-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.prepay-panel { border: 1px solid var(--border-default); border-radius: var(--radius-md); padding: 16px; }
.prepay-panel h3 { margin: 0 0 12px; font-size: 14px; }
.prepay-note { color: var(--text-secondary); font-size: 12px; margin: 12px 0 0; }
@media (max-width: 900px) { .prepay-grid { grid-template-columns: 1fr; } }
</style>
