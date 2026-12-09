# @apishow/apishow

[![npm](https://img.shields.io/npm/v/@apishow/apishow)](https://www.npmjs.com/package/@apishow/apishow)
[![license](https://img.shields.io/npm/l/@apishow/apishow)](./LICENSE)

[English](./README.md) | **简体中文**

零依赖的 Node.js OpenAPI 3 接口文档界面：Connect 中间件、原生处理器与 CLI，支持在线调试。属于 [ApiShow](../README.zh-CN.md)。

## 界面截图

| 亮色 | 暗色 |
| --- | --- |
| ![亮色主题](https://raw.githubusercontent.com/youlaitech/youlai-apishow/master/docs/screenshots/apishow-light.png) | ![暗色主题](https://raw.githubusercontent.com/youlaitech/youlai-apishow/master/docs/screenshots/apishow-dark.png) |

## 环境要求

Node.js 22+。

## 安装

```bash
npm install @apishow/apishow
```

## CLI

```bash
npx @apishow/apishow --spec ./openapi.json --upstream http://127.0.0.1:8080
# 文档服务由 CLI 监听 8788，调试请求转发到 8080 上的后端
# → http://127.0.0.1:8788/apishow/
```

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `--spec <路径\|URL>` | — | OpenAPI 3 文档：JSON 文件或 http(s) 地址 |
| `--docs <文件>` | — | 多分组模式：`{ name, url }` 的 JSON 数组 |
| `--upstream <URL>` | — | 在线调试请求的转发目标 |
| `--port <数字>` | `8788` | 监听端口 |
| `--host <地址>` | `127.0.0.1` | 监听地址 |
| `--route <路径>` | `/apishow` | 界面挂载路径 |
| `-v`、`--version` | — | 显示版本 |
| `-h`、`--help` | — | 显示用法 |

`--spec` 与 `--docs` 必选其一，文档在启动服务前完成校验。

## 中间件

挂在根路径，使端点布局与 springdoc 一致：界面在 `/apishow/`，文档在 `/v3/api-docs`。

```js
import express from "express";
import { apishow } from "@apishow/apishow";

const app = express();

app.use(apishow({
  document: openApiDocument,
  upstream: "http://127.0.0.1:8080",
}));

app.listen(3000);
```

`docUrl` 与 `docs` 的文档由服务端拉取后同源提供，浏览器不会发起跨域请求。

### NestJS

```ts
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { apishow, type OpenApiDocument } from "@apishow/apishow";

const document = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle("My API").build());

app.getHttpAdapter().getInstance().use(
  apishow({ document: document as unknown as OpenApiDocument, entry: "/doc.html" })
);
```

放在 `SwaggerModule.createDocument` 之后、`app.listen` 之前。中间件挂在 Express 实例上，`setGlobalPrefix()` 不影响这些路径。

### Fastify

```ts
import { createApishowHandler } from "@apishow/apishow";

const handler = createApishowHandler({ docUrl: "/v3/api-docs" });

fastify.route({
  method: ["GET", "HEAD"],
  url: "/*",
  handler: (request, reply) => {
    reply.hijack();
    handler(request.raw, reply.raw);
  },
});
```

### 原生 `http`

```js
import http from "node:http";
import { createApishowHandler } from "@apishow/apishow";

const handler = createApishowHandler({ docUrl: "http://127.0.0.1:8080/v3/api-docs" });

http.createServer((req, res) => handler(req, res)).listen(3000);
```

### 独立服务

```js
import { startApishowServer } from "@apishow/apishow";

const { url } = await startApishowServer(
  { docUrl: "http://127.0.0.1:8080/v3/api-docs", upstream: "http://127.0.0.1:8080" },
  { port: 8788 }
);
console.log(url); // http://127.0.0.1:8788/apishow/
```

### 多分组

```js
app.use(apishow({
  docs: [
    { name: "User Service", url: "http://user-service:8080/v3/api-docs" },
    { name: "Order Service", url: "http://order-service:8080/v3/api-docs" },
  ],
  upstream: "http://127.0.0.1:8080",
}));
```

此时生成 `swagger-config` 端点，界面出现服务切换器。

## 选项

| 选项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `document` | `OpenApiDocument \| () => OpenApiDocument \| Promise<OpenApiDocument>` | — | 内置文档或工厂函数，优先于 `docUrl` |
| `docUrl` | `string` | — | 远程文档地址，由服务端拉取 |
| `docs` | `ApishowDocEntry[]` | — | 多分组模式，启用 `swagger-config` 与服务切换器 |
| `upstream` | `string` | — | 在线调试请求的转发目标；未配置时未知路径交给 `next()` |
| `entry` | `string` | — | 界面入口路径，如 `/doc.html`；`/doc.html`、`route` 及其目录都跳转到该地址 |
| `route` | `string` | `/apishow` | 界面静态资源路径 |
| `docsPath` | `string` | `/v3/api-docs` | 文档端点路径 |

文档来源三选一：`document`、`docUrl` 或 `docs`。`ApishowDocEntry` 为 `{ name: string; url: string }`，`url` 可以是绝对地址，配置 `upstream` 后也可以是以 `/` 开头的相对路径。

## 端点

| 路径 | 说明 |
| --- | --- |
| `entry` 或 `route/` | 界面页面 |
| `route/**` | 界面资源 |
| `docsPath` | 文档 |
| `docsPath/swagger-config` | 分组列表；未配置 `docs` 时返回 404 |
| `docsPath/<name>` | 指定分组的文档 |

界面路径只接受 GET 与 HEAD，其余方法返回 405。其它路径在配置 `upstream` 时转发，未配置时交给 `next()`；`createApishowHandler` 返回 404。

## API

```ts
// Connect 风格中间件 —— Express、NestJS
function apishow(options?: ApishowOptions): ApishowMiddleware;

// 原生 (req, res) 处理器 —— Fastify、原生 http
function createApishowHandler(options?: ApishowOptions): (req: IncomingMessage, res: ServerResponse) => void;

// 独立服务
function createApishowServer(options?: ApishowOptions): http.Server;
function startApishowServer(options?: ApishowOptions, listen?: ApishowListenOptions): Promise<ApishowServer>;

// 路径归一化

// 文档不是 OpenAPI 3 时抛出
class InvalidDocumentError extends Error {}
```

导出类型：`ApishowOptions`、`ApishowDocEntry`、`ApishowMiddleware`、`ApishowListenOptions`、`ApishowServer`、`OpenApiDocument`、`NextFunction`。`ApishowListenOptions` 接受 `port`（默认 `8788`）与 `host`（默认 `127.0.0.1`）。

## OpenAPI 版本支持

仅支持 OpenAPI 3.x；Swagger 2 与缺失 `openapi` 字段的文档抛出 `InvalidDocumentError`。见 [OpenAPI 版本支持](../README.zh-CN.md#openapi-版本支持)。

## 发布

```bash
npm login --registry=https://registry.npmjs.org
npm publish
```

`prepublishOnly` 先从 `frontend/dist` 同步 `ui/` 并校验产物，再构建并运行测试。`publishConfig` 固定 `access: public` 与官方 registry。已发布版本不可覆盖。

`ui/` 由 `npm run sync-ui` 从 `frontend/dist` 复制，脚本先清空目标目录，默认重新构建前端，`APISHOW_SKIP_BUILD=1` 时只复制现有产物。

## 许可

[Apache-2.0](./LICENSE) · 内置第三方组件见 [NOTICE](./NOTICE) 与 [THIRD-PARTY-NOTICES](./THIRD-PARTY-NOTICES)
