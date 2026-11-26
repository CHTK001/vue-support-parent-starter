<script setup lang="ts">
/** 根据真实端点或当前草稿展示 SSH 转发方向，不推测连接是否可达。 */
withDefaults(defineProps<{ reverse: boolean; from?: string; via?: string; to?: string; draft?: boolean }>(), { from: '', via: '', to: '', draft: false });
</script>
<template>
  <div class="tunnel-route" :class="{'is-reverse':reverse}">
    <div class="tunnel-route__node"><span><ReIcon :name="reverse?'Cloudy':'Monitor'" :size="21" /></span><div><small>{{ reverse?'远端监听入口':'本机监听入口' }}</small><strong>{{ from || (draft?'填写监听地址与端口':'未返回监听端点') }}</strong></div></div>
    <div class="tunnel-route__link"><i></i><span>{{ reverse?'ssh -R':'ssh -L' }}<ReIcon name="Bottom" :size="13" /></span></div>
    <div class="tunnel-route__node is-relay"><span><ReIcon name="Lock" :size="21" /></span><div><small>SSH 中转主机</small><strong>{{ via || (draft?'当前主机凭据':'未返回中转信息') }}</strong></div></div>
    <div class="tunnel-route__link"><i></i><span>转发<ReIcon name="Bottom" :size="13" /></span></div>
    <div class="tunnel-route__node"><span><ReIcon :name="reverse?'Monitor':'Connection'" :size="21" /></span><div><small>{{ reverse?'本机回流服务':'目标服务' }}</small><strong>{{ to || (draft?'填写服务地址与端口':'未返回目标端点') }}</strong></div></div>
    <p><ReIcon name="InfoFilled" :size="14" />{{ draft?'此处预览当前参数，建立后以主机返回的路径为准':'转发路径来自已保存配置，可达性以实际连接结果为准' }}</p>
  </div>
</template>
<style scoped>
.tunnel-route { display:flex; flex-direction:column; color:var(--text-primary); }.tunnel-route__node { display:flex; align-items:center; gap:var(--space-3); min-height:76px; padding:var(--space-3); border:1px solid var(--border-default); border-radius:var(--radius-lg); background:var(--bg-container); }.tunnel-route__node > span { display:grid; place-items:center; width:40px; height:42px; flex:none; border-radius:var(--radius-md); color:var(--brand-600); background:var(--brand-50); }.tunnel-route__node > div { min-width:0; flex:1; }.tunnel-route small { display:block; margin-bottom:var(--space-2); font-size:var(--font-size-caption); color:var(--text-tertiary); }.tunnel-route strong { font-family:var(--font-family-mono); font-size:var(--font-size-small); line-height:1.7; font-weight:500; overflow-wrap:anywhere; }.tunnel-route__node.is-relay { border-color:var(--brand-300); background:linear-gradient(105deg,var(--brand-100),var(--brand-50) 38%,var(--bg-container)); box-shadow:var(--shadow-sm); }.is-relay > span { border:1px solid var(--brand-100); background:var(--bg-container); }.tunnel-route__link { position:relative; display:flex; align-items:center; min-height:38px; margin-left:33px; color:var(--brand-600); }.tunnel-route__link i { align-self:stretch; border-left:1px dashed var(--brand-300); }.tunnel-route__link > span { display:inline-flex; align-items:center; gap:var(--space-2); margin-left:var(--space-3); font-family:var(--font-family-mono); font-size:var(--font-size-caption); }.tunnel-route p { display:flex; align-items:flex-start; gap:var(--space-2); margin:var(--space-4) 0 0; font-size:var(--font-size-caption); line-height:1.8; color:var(--text-tertiary); }.tunnel-route p > :first-child { flex:none; margin-top:3px; }
</style>
