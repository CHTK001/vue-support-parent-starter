/** 顶栏大屏入口注册表占位：当前应用未注册大屏页面。 */
export type HeaderBigscreenLoader = () => Promise<unknown>;

let loader: HeaderBigscreenLoader | null = null;

export function registerHeaderBigscreen(next: HeaderBigscreenLoader): void { loader = next; }
export function readHeaderBigscreenLoader(): HeaderBigscreenLoader | null { return loader; }
