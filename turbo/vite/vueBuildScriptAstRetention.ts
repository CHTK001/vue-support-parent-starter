import type { Api as VuePluginApi } from "@vitejs/plugin-vue";
import type { Plugin } from "vite";

type VueCompiler = VuePluginApi["options"]["compiler"];

/**
 * Proposed shared-Vite helper. The caller passes its actual vue(options) instance.
 * No runtime compiler import: root resolution and an existing custom compiler survive.
 */
export function vueBuildScriptAstRetention(vuePlugin: Plugin<VuePluginApi>): Plugin {
  return {
    name: "vue-production-script-ast-retention",
    apply: "build",
    configResolved: {
      order: "post",
      handler(config) {
        if (config.command !== "build" || !config.isProduction || config.build.watch) return;
        const api = vuePlugin.api;
        if (!api) throw new Error("The Vue plugin did not expose its public API.");
        const originalOptions = api.options;
        const compiler: VueCompiler = originalOptions.compiler;
        if (!compiler || typeof compiler.compileScript !== "function") {
          throw new Error("The Vue plugin did not resolve a compiler before the production retention hook.");
        }
        const facade: VueCompiler = {
          ...compiler,
          compileScript(descriptor, options) {
            const compiled = compiler.compileScript(descriptor, options);
            const { scriptAst: _scriptAst, scriptSetupAst: _scriptSetupAst, ...result } = compiled;
            return result;
          },
        };
        api.options = { ...originalOptions, compiler: facade };
      },
    },
  };
}
