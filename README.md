# @youlai/apishow

OpenAPI 3 接口文档界面，参考 `youlai-apishow` 的交互设计，以框架无关的 Node 中间件形式提供。Express、Nest、Fastify 以及原生 `http` 服务都可以挂载。

## 安装

```bash
pnpm add @youlai/apishow
```

## 使用

### Express

```typescript
import express from "express";
import { apishow } from "@youlai/apishow";

const app = express();
app.use("/apishow", apishow({ docUrl: "/api-docs-json" }));
```

### Nest

```typescript
import { apishow } from "@youlai/apishow";

app.getHttpAdapter().getInstance().use(
  "/apishow",
  apishow({ docUrl: "/api-docs-json" })
);
```

`SwaggerModule.setup("api-docs", ...)` 默认同时提供 `/api-docs-json`，可直接作为 `docUrl`。若 TypeScript 提示 `getInstance()` 返回类型没有 `use`，将 app 声明为 `NestExpressApplication`。

### Fastify

```typescript
import { createApishowHandler } from "@youlai/apishow";

const handler = createApishowHandler({ docUrl: "/api-docs-json" });
fastify.route({
  method: ["GET", "HEAD"],
  url: "/apishow/*",
  handler: (request, reply) => {
    reply.hijack();
    handler(request.raw, reply.raw);
  },
});
```

### 已有 OpenAPI 文档对象

```typescript
app.use("/apishow", apishow({ document: openApiDocument }));
```

包会在 `/apishow/openapi.json` 同源提供文档，前端无需跨域请求。

### 原生 http

```typescript
import { createApishowHandler } from "@youlai/apishow";

const handler = createApishowHandler({ docUrl: "/api-docs-json" });
http.createServer((req, res) => {
  if (req.url === "/apishow" || req.url?.startsWith("/apishow/")) {
    handler(req, res);
    return;
  }
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not Found");
});
```

## 选项

| 选项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `route` | `string` | `/apishow` | 界面挂载路径 |
| `docUrl` | `string` | `/v3/api-docs` | OpenAPI 文档地址，与 `document` 二选一 |
| `document` | `OpenApiDocument \| () => OpenApiDocument \| Promise<OpenApiDocument>` | — | 直接提供文档对象，优先于 `docUrl` |
| `title` | `string` | `API 文档` | 顶栏标题 |
| `theme` | `light \| dark` | `dark` | 默认主题，用户切换后写入 localStorage |

`route` 是完整挂载路径：若宿主把中间件挂在 `/api` 下，应传 `route: "/api/apishow"`。

## 界面功能

- 分组与多级标签、关键词搜索（`/` 聚焦搜索框）、接口路径与摘要高亮
- 参数表、请求体与响应 Schema（支持 `$ref`、`allOf`、`oneOf/anyOf` 与循环引用提示）
- cURL / JavaScript / Python 请求示例，按参数 schema 生成示例值
- 明暗主题、分组折叠状态持久化

## 兼容性

仅支持 OpenAPI 3.x；Swagger 2 文档会在界面中提示错误。前端不做 `$ref` 远程拉取，跨文件引用需要先合并为单一文档。

## 本地开发

```bash
pnpm install
pnpm run build
pnpm test
```

## 发布

发布前确认 npm 登录状态与版本号，按语义化版本更新 `package.json`：

```bash
npm pack --dry-run
npm publish --access public
```

`@youlai/apishow` 是 scope 包，公开发布必须带 `--access public`；版本发布后不可覆盖。
