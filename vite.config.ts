import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    {
      name: "safe-custom-elements-for-content-script",
      renderChunk(code) {
        return {
          code: code
            .replaceAll("customElements.get", "__githubDiffsCustomElements.get")
            .replaceAll("customElements.define", "__githubDiffsCustomElements.define"),
          map: null,
        };
      },
    },
  ],
  esbuild: {
    charset: "ascii",
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: "src/content.ts",
      output: {
        format: "iife",
        banner:
          "var __githubDiffsNativeCustomElements = globalThis['customElements']; var __githubDiffsCustomElements = __githubDiffsNativeCustomElements && typeof __githubDiffsNativeCustomElements.get === 'function' && typeof __githubDiffsNativeCustomElements.define === 'function' ? __githubDiffsNativeCustomElements : { get: function () { return null; }, define: function () {} };",
        inlineDynamicImports: true,
        entryFileNames: "assets/[name].js",
        assetFileNames: "assets/[name][extname]",
      },
    },
  },
});
