<script setup lang="ts">
/**
 * 接入指引：应用实例页无任何上报数据时展示，引导两步接入。
 * ① 引入零依赖 SDK（GET /v2/logger/sdk.js，自动采集浏览器侧错误并上报）；
 * ② 或直接 POST /v2/logger/ingest 推送日志事件（字段对齐后端 LoggerEvent）。
 * 示例地址按部署同源 /v2/logger 前缀书写（开发期由 vite 代理转发）。
 */
import CopyButton from "./CopyButton.vue";

/** SDK 引入片段（闭合标签用转义书写，避免提前截断本 SFC 的 script 块） */
const sdkSnippet = `\u003Cscript src="/v2/logger/sdk.js">\u003C/script>`;

/** 手动上报片段：fetch POST /v2/logger/ingest */
const ingestSnippet = `fetch("/v2/logger/ingest", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    app: "my-app",
    instance: "instance-1",
    level: "ERROR",
    logger: "com.demo.OrderService",
    message: "order create failed",
    ts: Date.now()
  })
});`;
</script>

<template>
  <div class="ingest-guide logger-card">
    <h3 class="guide-title">尚无应用上报日志 · 两步接入日志中心</h3>
    <div class="guide-step">
      <span class="guide-step-no">1</span>
      <div class="guide-step-body">
        <p class="guide-desc">
          在页面引入零依赖采集 SDK（同源 <code>/v2/logger/sdk.js</code>，引入后自动采集浏览器侧错误并上报）。复制到你的 HTML：
          <CopyButton :text="sdkSnippet" label="SDK 片段" />
        </p>
        <pre class="guide-code">{{ sdkSnippet }}</pre>
      </div>
    </div>
    <div class="guide-step">
      <span class="guide-step-no">2</span>
      <div class="guide-step-body">
        <p class="guide-desc">
          也可在业务代码里直接调用上报端点 <code>POST /v2/logger/ingest</code> 推送日志事件（字段与后端事件结构对齐，ts 为毫秒时间戳）：
          <CopyButton :text="ingestSnippet" label="上报示例" />
        </p>
        <pre class="guide-code">{{ ingestSnippet }}</pre>
      </div>
    </div>
  </div>
</template>
