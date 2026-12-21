// Temporary build-only config: shim missing export from an in-flight module (not part of the product).
import base from "./vite.config";

const cfg: any = base;
const shim = "D:/ch/project/temp/argus-accept/shim-serviceManage.ts";
const extra = { find: "@pages/server/src/api/serviceManage", replacement: shim };
const r = (cfg.resolve ??= {});
const a = r.alias;
if (Array.isArray(a)) {
  r.alias = [extra, ...a];
} else if (a && typeof a === "object") {
  r.alias = [extra, ...Object.entries(a).map(([find, replacement]) => ({ find, replacement }))];
} else {
  r.alias = [extra];
}
export default cfg;
