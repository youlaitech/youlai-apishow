# ApiShow

[![Maven Central](https://img.shields.io/maven-central/v/tech.youlai/apishow-spring-boot-starter)](https://central.sonatype.com/artifact/tech.youlai/apishow-spring-boot-starter)
[![npm](https://img.shields.io/npm/v/@apishow/apishow)](https://www.npmjs.com/package/@apishow/apishow)
[![license](https://img.shields.io/badge/license-Apache--2.0-blue)](./LICENSE)

[English](./README.md) | **简体中文**

现代化 OpenAPI 3 接口文档界面。一套前端，多端运行时——分组导航、Schema 渲染、在线调试与导出开箱即用。

[文档](https://www.youlai.tech/docs/ecosystem/apishow/) · [在线演示](https://api.youlai.tech/doc.html)

## Spring Boot

```xml
<dependency>
    <groupId>tech.youlai</groupId>
    <artifactId>apishow-spring-boot-starter</artifactId>
    <version>0.4.1</version>
</dependency>
```

要求 Java 17+、Spring Boot 4.x、springdoc-openapi 3.x。打开 `http://localhost:8080/doc.html`，无需额外配置。网关聚合使用 `apishow-gateway-spring-boot-starter`。

## Node.js

```bash
npm install @apishow/apishow
```

```js
import { apishow } from "@apishow/apishow";
app.use(apishow({ document: openApiDocument, upstream: "http://127.0.0.1:8080" }));
```

CLI 与完整选项见 [node/README.zh-CN.md](./node/README.zh-CN.md)。

## 仓库结构

```
frontend/   唯一前端源码（Vue 3 + Vite）
java/       Maven 多模块 — tech.youlai:apishow-*
node/       npm 包 @apishow/apishow
```

先构建前端（`cd frontend && pnpm install && pnpm build`），再 `mvn clean verify`。各端独立发布。

## 许可

[Apache-2.0](./LICENSE)
