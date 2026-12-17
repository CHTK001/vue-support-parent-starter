/**
 * `@repo/assets/file-icons` 的入口兼容文件。
 *
 * <p>真实实现在 `./file-icons/index.ts`，但各宿主按 `@repo/assets/*` → `packages/assets/src/*`
 * 做 alias/tsconfig paths 映射，目录形态（`src/file-icons/`）在 bundler 解析下不会自动找
 * `index.ts`（TS2307 / Rolldown "failed to resolve import"）。这里放一个同名文件，
 * 让 `@repo/assets/file-icons` 直接命中文件，避免在 30+ 个宿主 tsconfig 里逐条加映射。</p>
 */
export * from "./file-icons/index";
