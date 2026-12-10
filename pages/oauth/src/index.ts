/**
 * OAuth 凭据中心页面包（{@code @pages/oauth}）入口。
 *
 * <p>宿主只挂路由 {@code /oauth-center} 到本包 {@code views/OAuthCenter.vue}，
 * 页面内部不自带页头。业务全部来自 {@code spring-api-support-common-account-starter}
 * 的真实端点，不新增后端字段。</p>
 *
 * @author CH
 * @since 4.0.0.52
 */

export { default as OAuthCenter } from "./views/OAuthCenter.vue";
export * from "./api/oauthApi";
export * from "./utils/credential";
export { useCredentials } from "./composables/useCredentials";
