// 用 Vite 的 createServer 在进程内验证 docs 插件 load（不监听端口）
// 经 loadConfigFromFile 以 Vite 自身的方式加载插件，避开裸跑时无扩展名导入的限制。
import { createServer, loadConfigFromFile } from 'vite';

const root = 'D:/ch/project/vue-support-parent-starter/apps/vue-support-template-starter';
const loaded = await loadConfigFromFile({ command: 'serve', mode: 'development' }, root + '/vite.config.ts', root);
const plugin = loaded.config.plugins.find((p) => p && p.name === 'template-component-docs');
console.log('plugin found=', !!plugin, 'keys=', plugin ? Object.keys(plugin) : []);
if (!plugin) process.exit(2);
const ctx = { addWatchFile() {}, warn(msg) { console.log('[warn]', String(msg).slice(0, 300)); } };
const id = '\0virtual:re-component-docs';
console.log('resolveId ->', plugin.resolveId('virtual:re-component-docs'));
const t0 = Date.now();
const timer = setTimeout(() => { console.log('TIMEOUT 25s: load still pending (sync hang suspected)'); process.exit(3); }, 25000);
try {
  const code = await Promise.resolve(plugin.load.call(ctx, id));
  clearTimeout(timer);
  console.log('load done ms=', Date.now() - t0, 'len=', code ? String(code).length : code);
  const metaId = '\0virtual:re-component-meta:ReInputNumber';
  const t1 = Date.now();
  const meta = await Promise.resolve(plugin.load.call(ctx, metaId));
  console.log('meta done ms=', Date.now() - t1, 'len=', meta ? String(meta).length : meta);
} catch (e) {
  clearTimeout(timer);
  console.log('load ERR', String(e.stack || e).slice(0, 1500));
}
