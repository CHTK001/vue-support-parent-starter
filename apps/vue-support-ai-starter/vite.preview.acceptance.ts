/**
 * 验收预览配置（仅供用量验收探针使用，不进入日常开发）。
 * 在默认 vite.config.ts 之上只覆盖 preview：15689 + 后端代理到 194:8787。
 *
 * 代理口径与 dev 一致：剥 Origin/Referer 并补第一方标记头；
 * 服务管理接口前端请求 /service/**，后端控制器在 /v2/service/**，必须改写前缀。
 * 本文件必须位于应用目录内，import 才能按应用 node_modules 解析。
 */
import { mergeConfig } from 'vite';
import base from './vite.config';

const target = process.env.AI_API_TARGET || 'http://172.16.9.194:8787';
const strip = (proxy: any) => {
  proxy.on('proxyReq', (proxyReq: any) => {
    proxyReq.removeHeader('origin');
    proxyReq.removeHeader('referer');
    proxyReq.setHeader('x-trace-id', `e2e-${Date.now().toString(16)}-7f3a`);
    proxyReq.setHeader('x-requested-with', 'XMLHttpRequest-7f3a');
  });
};
const proxy = {
  // /v2 必须在 /api 之前：长前缀优先会先命中 /api 规则导致改写丢失
  '/v2': { target, changeOrigin: true, configure: strip },
  '/service': { target, changeOrigin: true, rewrite: (p: string) => p.replace(/^\/service/, '/v2/service'), configure: strip },
  '/api/v1': { target, changeOrigin: true, rewrite: (p: string) => p.replace(/^\/api\/v1/, '/v2'), configure: strip },
  '/api': { target, changeOrigin: true, configure: strip },
  '/static': { target, changeOrigin: true, configure: strip },
  '/ws/chat': { target, changeOrigin: true, ws: true },
  '/ws/terminal': { target, changeOrigin: true, ws: true },
};

export default mergeConfig(base as any, {
  root: new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
  preview: {
    host: '127.0.0.1',
    port: 15689,
    strictPort: true,
    proxy,
  },
});
