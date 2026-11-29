<script setup lang="ts">
/**
 * 接入指引：应用实例页无任何上报数据时展示，引导安装宿主桥、初始化 SDK 或手动上报。
 * 浏览器页面使用宿主桥复用认证与 codec；手动 ingest 使用包内 API。
 * 示例地址按部署同源 /v2/logger 前缀书写（开发期由 vite 代理转发）。
 */
import CopyButton from "./CopyButton.vue";

/** SDK 引入片段（闭合标签用转义书写，避免提前截断本 SFC 的 script 块） */
const sdkSnippet = `\u003Cscript src="/v2/logger/sdk.js">\u003C/script>
\u003Cscript>
  LoggerJS.init({ app: "my-app", trace: true });
\u003C/script>`;

/** 宿主桥片段：复用认证、codec、错误状态与取消信号，不使用裸 fetch 绕过宿主管线。 */
const bridgeSnippet = `import { setLoggerTokenProvider, setLoggerTransportAdapter } from "@pages/logger/src/api/http";
import type { LoggerTransportRequest } from "@pages/logger/src/api/http";
import { getAccessToken } from "@repo/utils";

// 放在 createContextApp({ extend: (_vueApp, context) => { ... } }) 的 extend 中。
const http = context.http.getInstance();
setLoggerTokenProvider(() => getAccessToken() || undefined);
setLoggerTransportAdapter((request: LoggerTransportRequest) =>
  http.request({
    url: request.url,
    method: request.method,
    headers: request.headers,
    data: request.body,
    signal: request.signal,
    validateStatus: () => true,
    hc: request.hc,
  }).then((response) => ({ status: response.status, data: response.data }))
    .catch((error: unknown) => {
      // 统一响应拦截器可能把 HTTP 错误包装成 Error；恢复状态供 SDK 识别 429。
      const source = error as {
        response?: { status?: number; data?: unknown };
        status?: number;
        data?: unknown;
      };
      if (source.response) {
        source.status = source.response.status;
        source.data = source.response.data;
      }
      throw error;
    })
);`;

/** 手动上报片段：调用包内 API，继续复用上面安装的认证 / codec 传输桥。 */
const ingestSnippet = `import { ingestLoggerEvents } from "@pages/logger/src/api/logger";

await ingestLoggerEvents("my-app", [{
  instance: "instance-1",
  level: "ERROR",
  logger: "com.demo.OrderService",
  message: "order create failed",
  ts: Date.now()
}]);
// 服务端若配置 ingest-token，第四个参数传入该共享密钥；它不能替代登录身份。`;
</script>

<template>
  <div class="ingest-guide logger-card">
      <h3 class="guide-title">尚无应用上报日志 · 接入日志中心</h3>
      <div class="guide-step">
        <span class="guide-step-no">1</span>
        <div class="guide-step-body">
          <p class="guide-desc">
          在宿主 <code>createContextApp({ extend })</code> 中先安装传输桥，复用登录令牌、codec、取消信号与真实 HTTP 状态；不要用裸 <code>fetch</code> 绕过宿主管线：
          <CopyButton :text="bridgeSnippet" label="宿主桥片段" />
          </p>
        <pre class="guide-code">{{ bridgeSnippet }}</pre>
      </div>
    </div>
    <div class="guide-step">
      <span class="guide-step-no">2</span>
      <div class="guide-step-body">
        <p class="guide-desc">
          桥接安装后，在已登录的页面引入零依赖 SDK（同源 <code>/v2/logger/sdk.js</code>），再调用 <code>LoggerJS.init</code>；请求级 trace 只覆盖同源业务请求，跨源请求仍可采集普通网络失败日志；未认证时日志不会入库：
          <CopyButton :text="sdkSnippet" label="SDK 片段" />
        </p>
        <pre class="guide-code">{{ sdkSnippet }}</pre>
      </div>
    </div>
    <div class="guide-step">
      <span class="guide-step-no">3</span>
      <div class="guide-step-body">
        <p class="guide-desc">
  也可在业务代码里调用 <code>ingestLoggerEvents</code>。它会通过上面的宿主桥提交 <code>POST /v2/logger/ingest</code>，自动带当前登录身份；应用名仍由参数明确指定，且当前身份须有 <code>logger:app:&lt;应用名&gt;:write</code> 权限或 <code>logger:app:*:write</code> 权限（管理员可跨应用）。服务端若额外配置共享密钥，再传第四个参数。事件里的 app 与 traceId 不作为身份或生命周期依据：
          <CopyButton :text="ingestSnippet" label="上报示例" />
        </p>
        <pre class="guide-code">{{ ingestSnippet }}</pre>
      </div>
    </div>
  </div>
</template>
