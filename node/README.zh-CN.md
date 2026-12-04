# @apishow/apishow

[![npm](https://img.shields.io/npm/v/@apishow/apishow)](https://www.npmjs.com/package/@apishow/apishow)
[![license](https://img.shields.io/npm/l/@apishow/apishow)](./LICENSE)

[English](./README.md) | **简体中文**

现代化 OpenAPI 3 接口文档界面。零依赖 Connect 中间件 + CLI，在你自己的服务上提供接口浏览、在线调试与导出。

## 安装

```bash
npm install @apishow/apishow   # Node.js 18+
```

## 使用

```bash
# CLI
npx @apishow/apishow --spec ./openapi.json --upstream http://127.0.0.1:8080
# → http://127.0.0.1:8788/apishow/
```

```js
// Express（NestJS、Fastify、Koa、原生 http 同样适用）
import { apishow } from "@apishow/apishow";
app.use(apishow({
  document: openApiDocument,          // 或 docUrl / docs：远程文档与多分组
  upstream: "http://127.0.0.1:8080",  // 调试请求转发目标
}));
// → 界面在 /apishow/，文档在 /v3/api-docs
```

## 选项

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `document` | — | 内置文档对象或异步工厂 |
| `docUrl` | — | 远程文档地址，服务端拉取 |
| `docs` | — | `[{ name, url }]` 多分组模式 |
| `upstream` | — | 调试请求转发的后端地址 |
| `route` | `/apishow` | 界面挂载路径 |
| `docsPath` | `/v3/api-docs` | 文档端点路径 |

支持 OpenAPI 3.0 / 3.1 / 3.2；所有文档来源均服务端同源代理。

## 发布

`publishConfig` 已固定 `access: public` 与官方 registry，本机 `.npmrc` 指向镜像源也不影响发布：

```bash
npm login --registry=https://registry.npmjs.org
npm pack --dry-run
npm publish
```

版本发布后不可覆盖，发布前更新 `package.json` 版本号。

## 许可

[Apache-2.0](./LICENSE) · [ApiShow](https://github.com/youlaitech/youlai-apishow) 项目的一部分
