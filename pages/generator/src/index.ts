/**
 * @pages/generator 包根入口。
 *
 * <p>只做「导出收敛」：把生成器路由工厂与 SSH 核心生成函数暴露给宿主 app，
 * 宿主按需深导入（{@code @pages/generator/src/...}）即可。</p>
 */
export { createGeneratorRoutes, sshGeneratorRoutes } from './routes'
export { generateKeyPair } from './core/ssh'
export type { KeyAlgorithm, KeyGenerationOptions, KeyPair } from './types/keys'
