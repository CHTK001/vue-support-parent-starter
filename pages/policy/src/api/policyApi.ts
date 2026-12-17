/**
 * 策略页面（监控 → 策略任务）的数据访问入口。
 *
 * <p>页面只依赖本模块，不直接摸 {@code @pages/system} 的 api 目录：
 * 现阶段 {@code /v2/policy/**} 与 {@code /v2/policy-center/**} 的请求实现仍登记在
 * {@code @pages/system/src/api/systemApi.ts}（它与 system 的其它接口共用同一份
 * {@code http()} 实例与响应解包口径），这里集中再导出。后续把实现整体搬进本包时，
 * 只需替换本文件的来源，页面无需改动。</p>
 */
export * from "@pages/system/api/systemApi";
