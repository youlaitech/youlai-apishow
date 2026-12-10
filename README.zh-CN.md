# ApiShow

[![Maven Central](https://img.shields.io/maven-central/v/tech.youlai/apishow-spring-boot-starter)](https://central.sonatype.com/artifact/tech.youlai/apishow-spring-boot-starter)
[![npm](https://img.shields.io/npm/v/@apishow/apishow)](https://www.npmjs.com/package/@apishow/apishow)
[![license](https://img.shields.io/badge/license-Apache--2.0-blue)](./LICENSE)

[English](./README.md) | **简体中文**

面向 Spring Boot 与 Node.js 的 OpenAPI 3 接口文档界面。它只渲染应用已经产出的 OpenAPI 文档，不生成文档，也不定义协议。

[文档](https://www.youlai.tech/docs/ecosystem/apishow/) · [在线演示](https://api.youlai.tech/doc.html) · [问题反馈](https://github.com/youlaitech/youlai-apishow/issues)

## 运行时

| 运行时 | 包坐标 | 仓库 | 文档 |
| --- | --- | --- | --- |
| Spring Boot（WebMvc） | `tech.youlai:apishow-spring-boot-starter` | Maven Central | [java/README.zh-CN.md](./java/README.zh-CN.md) |
| Spring Cloud Gateway（WebFlux） | `tech.youlai:apishow-gateway-spring-boot-starter` | Maven Central | [java/README.zh-CN.md](./java/README.zh-CN.md#网关聚合) |
| Node.js（Express、NestJS、Fastify、原生 `http`） | `@apishow/apishow` | npm | [node/README.zh-CN.md](./node/README.zh-CN.md) |

## 快速开始

Spring Boot —— 引入 starter 后打开 `http://localhost:8080/doc.html`：

```xml
<dependency>
    <groupId>tech.youlai</groupId>
    <artifactId>apishow-spring-boot-starter</artifactId>
    <version>0.4.1</version>
</dependency>
```

Node.js —— 挂载中间件，或用 CLI 直接打开一份文档：

```bash
npm install @apishow/apishow
npx @apishow/apishow --spec ./openapi.json
```

## 界面截图

| 授权已保存 | Authorization 自动填充 |
| --- | --- |
| ![授权已保存](docs/screenshots/apishow-auth-saved.png) | ![自动填充 Authorization 请求头](docs/screenshots/apishow-auth-header.png) |

| 响应字段注释 | 导出文档 |
| --- | --- |
| ![调试响应中的字段注释](docs/screenshots/apishow-response-comments.png) | ![导出 Word 或 Markdown](docs/screenshots/apishow-export.png) |

## 功能

- 分组导航 —— 标签与 `x-group` 二级分组，关键词搜索（`/` 聚焦搜索框）
- Schema 查看 —— 参数表、请求体与响应结构；解析本地 `$ref`、`allOf`、`oneOf` / `anyOf`，并提示循环引用
- 在线调试 —— 请求由页面同源发出；鉴权值、全局请求头、Base URL 与请求历史保存在浏览器
- 授权 —— 通过登录接口获取令牌或直接粘贴令牌，保存后自动填充 `Authorization` 请求头
- 请求代码 —— cURL、PowerShell、JavaScript、TypeScript、Java、Python、Go、PHP、HTTP
- 导出 —— 选择标签或接口导出 Word 或 Markdown；OpenAPI JSON 全文查看、复制与下载
- 主题 —— 明暗主题，与分组折叠状态一起持久化
- 语言 —— 中文与英文界面，含 Element Plus 组件文案；选择保存在浏览器

## OpenAPI 版本支持

| 版本 | 行为 |
| --- | --- |
| `3.0.x` / `3.1.x` | 解析并内联 `$ref`，循环引用保留为 `$ref` |
| `3.2.x` | 按 3.1 语义渲染，3.2 新增字段不解析 |
| `2.0`（Swagger） | 拒绝 |

为兼容生态习惯读取两个 `x-` 扩展：`x-order`（显示顺序，值小的在前）与 `x-group`（二级分组，用于三级导航）。`tagsSorter`、`operationsSorter` 这类 Swagger UI 参数不读取。

## 仓库结构

```
frontend/   Vue 3 + Vite 源码；各端打包同一份 frontend/dist
java/       Maven 多模块 — tech.youlai:apishow-*
node/       npm 包 — @apishow/apishow
```

## 从源码构建

需要 Node.js 22+、pnpm、JDK 17+ 与 Maven 3.9+。

```bash
cd frontend && pnpm install && pnpm test && pnpm build
cd ../java && mvn clean verify
cd ../node && npm install && npm run build && npm test
```

`frontend/dist` 缺失时 Java 构建直接失败。各端发布流程见 [Maven Central](./java/README.zh-CN.md#构建与发布) 与 [npm](./node/README.zh-CN.md#发布)。

## 许可

[Apache-2.0](./LICENSE) · 内置第三方组件见 [NOTICE](./NOTICE) 与 [THIRD-PARTY-NOTICES](./THIRD-PARTY-NOTICES)
