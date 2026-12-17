/**
 * 策略页面的数据模型（IP/账号名单、限流、热更新、消息头、灰度、接口管控、命中、策略中心）。
 *
 * <p>与 {@code ./policyApi} 同口径：类型定义仍登记在 {@code @pages/system/src/api/types.ts}，
 * 这里集中再导出，页面只认本模块；后续整体搬迁时只改这一处来源。</p>
 */
export type * from "@pages/system/api/types";
