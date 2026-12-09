import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { fileURLToPath, URL } from "node:url";

// monorepo 唯一前端：产物输出到 frontend/dist，
// Java 侧由 maven-resources-plugin 拷贝进 apishow-core 的 META-INF/resources/apishow，
// Node 侧由 node/scripts/sync-ui.mjs 取用，均不再各自持有源码。
const outputDir = fileURLToPath(new URL("./dist", import.meta.url));

export default defineConfig({
  plugins: [vue()],
  // 静态资源前缀，与后端 META-INF/resources/apishow/ 对应
  base: "/apishow/",
  // swagger-parser 引用了 Node 的 global 与 buffer
  define: {
    global: "globalThis",
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      buffer: "buffer/",
    },
  },
  build: {
    outDir: outputDir,
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // 文件名带 hash：内容变更即换名，避免浏览器用缓存的旧 index.html 引到已清空的固定名资源
        entryFileNames: "assets/app.[hash].js",
        chunkFileNames: "assets/[name].[hash].js",
        assetFileNames: "assets/[name].[hash][extname]",
      },
    },
  },
  server: {
    port: 3100,
    proxy: {
      // 开发时代理到后端 SpringDoc 端点
      "/v3/api-docs": "http://localhost:8000",
      // 在线调试的业务接口也走代理，带斜杠避免匹配到 /apishow/
      "/api/": "http://localhost:8000",
    },
  },
});
