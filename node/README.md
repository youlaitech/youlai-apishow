# @apishow/apishow

[ApiShow](https://github.com/youlaitech/youlai-apishow) 接口文档界面的 Node 适配：零依赖 Connect 中间件 + CLI，面向 OpenAPI 3。可挂载到 Express、Nest、Fastify 等任何 Node 服务，端点布局与 SpringDoc 一致。

## 特性

- 界面与 [youlai-apishow](https://github.com/youlaitech/youlai-apishow)（Spring 版）完全一致：分组标签、参数表、Schema、请求示例、在线调试、认证配置
- `document` / `docUrl` / `docs` 三种文档来源，均由服务端代理为同源请求，浏览器无跨域问题
- `docs` 多分组模式提供 `swagger-config`，界面出现服务切换器（网关模式）
- `upstream` 在线调试代理：界面发出的调试请求转发到目标服务
- 仅支持 OpenAPI 3.x；Swagger 2 会在界面中提示错误

## 安装

```bash
pnpm add @apishow/apishow
```

## CLI 快速开始

```bash
# 本地文档文件
npx @apishow/apishow --spec ./openapi.json --upstream http://127.0.0.1:8080

# 远程文档地址
npx @apishow/apishow --spec https://api.example.com/v3/api-docs --port 8788

# 多分组模式（docs.json 为 [{ "name": "用户服务", "url": "http://.../v3/api-docs" }]）
npx @apishow/apishow --docs ./docs.json
```

启动后访问 `http://127.0.0.1:8788/apishow/`（根路径与 `/doc.html` 自动重定向）。

## 中间件用法

推荐挂载在根路径，端点布局与 SpringDoc 相同：界面 `/apishow`、文档 `/v3/api-docs`。

### Express

```typescript
import express from "express";
import { apishow } from "@apishow/apishow";

const app = express();
app.use(
  apishow({
    document: openApiDocument, // 或 docUrl / docs，见下方选项表
    upstream: "http://127.0.0.1:8080", // 在线调试转发目标
  })
);
```

### Nest

```typescript
import { apishow } from "@apishow/apishow";

app.getHttpAdapter().getInstance().use(apishow({ docUrl: "/api-docs-json" }));
```

若 TypeScript 提示 `getInstance()` 返回类型没有 `use`，将 app 声明为 `NestExpressApplication`。

### Fastify

```typescript
import { createApishowHandler } from "@apishow/apishow";

const handler = createApishowHandler({ document: openApiDocument });
fastify.route({
  method: ["GET", "HEAD"],
  url: "/apishow/*",
  handler: (request, reply) => {
    reply.hijack();
    handler(request.raw, reply.raw);
  },
});
```

### 原生 http / 独立服务

```typescript
import { startApishowServer } from "@apishow/apishow";

const { server, url } = await startApishowServer({ document: openApiDocument }, { port: 8788 });
```

## 选项

| 选项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `route` | `string` | `/apishow` | 界面挂载路径 |
| `docsPath` | `string` | `/v3/api-docs` | 文档端点路径 |
| `document` | `OpenApiDocument \| () => OpenApiDocument \| Promise<OpenApiDocument>` | — | 内置文档对象或异步工厂，优先于 `docUrl` |
| `docUrl` | `string` | — | 远程文档地址，服务端拉取后同源提供 |
| `docs` | `Array<{ name: string; url: string }>` | — | 多分组模式：配置后提供 `swagger-config`，各组文档由服务端代理 |
| `upstream` | `string` | — | 在线调试请求转发目标；未配置时未知路径交给 `next()` |

## 端点布局

| 路径 | 说明 |
| --- | --- |
| `/apishow/` | 文档界面（静态资源在 `/apishow/assets/`，hash 命名可长期缓存） |
| `/v3/api-docs` | OpenAPI 文档（单体模式） |
| `/v3/api-docs/swagger-config` | 分组配置（仅 `docs` 模式；404 时界面自动降级单体模式） |
| `/v3/api-docs/{分组名}` | 各分组文档（服务端代理，浏览器同源请求） |
| `/doc.html` | 重定向到 `/apishow/` |
| 其余路径 | 转发到 `upstream`（未配置则 `next()`） |

## 界面产物同步

`ui/` 内置 Vue 构建产物，随包一起发布。**发布时只校验产物存在，不重新构建外部仓库**；界面有更新时手动从 monorepo 的 frontend/ 同步：

```bash
# 构建 monorepo 前端并复制到 node/ui/（同仓库 ../frontend，无需外部仓库）
npm run sync-ui

# 跳过构建，直接复制现有构建产物
APISHOW_SKIP_BUILD=1 npm run sync-ui
```

## 本地开发

```bash
pnpm install
npm run build   # tsc 编译到 dist/
npm test        # node --test，要求 ui/ 与 dist/ 已就绪
```

## 发布

`@apishow/apishow` 是 scope 包，需要 npm 上的 `apishow` 组织权限。`publishConfig` 已固定 `access: public` 与官方 registry，本机 `.npmrc` 指向镜像源也不影响发布：

```bash
npm login --registry=https://registry.npmjs.org
npm pack --dry-run
npm publish
```

版本发布后不可覆盖，按语义化版本更新 `package.json`。
