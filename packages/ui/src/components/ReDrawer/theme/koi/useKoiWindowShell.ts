import { sharedKoiWindowShellStack } from "../../../shared/koiWindowShell";

export * from "../../../shared/koiWindowShell";

/**
 * 抽屉（ReDrawer）的窗口壳：收起至左下角浮标、最大化、全屏切换。
 *
 * <p>浮标栈与弹窗共用同一条，见 {@code sharedKoiWindowShellStack}：
 * 各建一条时两者都停在 bottom:16px，同时最小化会互相压住。</p>
 */
export const useKoiWindowShell = sharedKoiWindowShellStack();