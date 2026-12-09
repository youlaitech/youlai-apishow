# ApiShow for Spring Boot

[English](./README.md) | **简体中文**

Spring Boot MVC 与 Spring Cloud Gateway 的文档界面 starter，属于 [ApiShow](../README.zh-CN.md)。

## 界面截图

| 亮色 | 暗色 |
| --- | --- |
| ![亮色主题](https://raw.githubusercontent.com/youlaitech/youlai-apishow/master/docs/screenshots/apishow-light.png) | ![暗色主题](https://raw.githubusercontent.com/youlaitech/youlai-apishow/master/docs/screenshots/apishow-dark.png) |

## 环境要求

Java 17+、Spring Boot 4.x（基于 4.0.5 构建）、springdoc-openapi 3.x（基于 3.1.1 构建）。

## 模块

| Artifact | 用途 |
| --- | --- |
| `apishow-spring-boot-starter` | 单个 Spring Boot MVC 应用的文档界面 |
| `apishow-gateway-spring-boot-starter` | 聚合 Spring Cloud Gateway 后各服务文档的界面 |
| `apishow-core` | 两个 starter 共用的界面资源与配置 |
| `apishow-dependencies` | 管理上述模块版本的 BOM |

## 安装

### Maven

```xml
<dependency>
    <groupId>tech.youlai</groupId>
    <artifactId>apishow-spring-boot-starter</artifactId>
    <version>0.4.1</version>
</dependency>
```

### Gradle

```kotlin
implementation("tech.youlai:apishow-spring-boot-starter:0.4.1")
```

### 使用 BOM

```xml
<dependencyManagement>
    <dependencies>
        <dependency>
            <groupId>tech.youlai</groupId>
            <artifactId>apishow-dependencies</artifactId>
            <version>0.4.1</version>
            <type>pom</type>
            <scope>import</scope>
        </dependency>
    </dependencies>
</dependencyManagement>
```

引入 BOM 后，ApiShow 依赖可省略 `<version>`。

## 单体应用

starter 中 springdoc 为 `optional` 依赖，不随依赖传递。应用尚未使用 springdoc 时需自行引入 `springdoc-openapi-starter-webmvc-ui`，`/v3/api-docs` 由它提供。

```yaml
# application.yml — 以下均为默认值
apishow:
  enabled: true
  path: /doc.html
```

访问 `http://localhost:8080/doc.html`。页面资源固定在 `/apishow/**`，与 `apishow.path` 无关；应用配置了 context path 时资源路径随之带上前缀。

## 网关聚合

在网关应用中引入 `apishow-gateway-spring-boot-starter`。其中 springdoc 依赖为 `optional`，网关不通过 springdoc 提供文档。

```yaml
apishow:
  gateway:
    services:
      - system-service
      - order-service
    api-docs-path: /v3/api-docs
```

- 自动配置仅在 classpath 存在 Spring Cloud Gateway（`RouteLocator`）的响应式应用中生效
- 服务名必须能通过 Spring Cloud LoadBalancer 解析，文档按 `lb://<服务名>` + `api-docs-path` 并行拉取
- `spring.webflux.base-path` 会应用到页面资源路径

## 配置参考

### `apishow` —— 两个 starter 通用

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `apishow.enabled` | `boolean` | `true` | 设为 `false` 关闭界面：不注册入口控制器，不注册静态资源 |
| `apishow.path` | `String` | `/doc.html` | 文档入口路径，资源仍在 `/apishow/**` |

### `apishow.gateway` —— 仅网关 starter

| 配置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `apishow.gateway.services` | `List<String>` | `[]` | 需要聚合的服务列表，服务名对应 Gateway 路由的 `serviceId` |
| `apishow.gateway.api-docs-path` | `String` | `/v3/api-docs` | 各服务的 OpenAPI 端点路径 |

## 端点

### 单体应用

| 路径 | 说明 |
| --- | --- |
| `/doc.html` | 文档入口（`apishow.path`） |
| `/apishow/**` | 打包的界面资源 |
| `/v3/api-docs` | OpenAPI 文档，由 springdoc 提供 |

### 网关

| 路径 | 说明 |
| --- | --- |
| `/doc.html` | 文档入口 |
| `/apishow/**` | 打包的界面资源 |
| `/v3/api-docs/swagger-config` | 界面服务切换器使用的服务列表，结构与 springdoc 兼容 |
| `/v3/api-docs/{serviceName}` | 指定服务的原始文档 |
| `/v3/api-docs/aggregate` | 所有服务合并后的文档 |

`aggregate` 的合并策略：paths 加 `/<服务名>` 前缀，tags 按 name 去重，`components.schemas` 合并且同名后者覆盖，`openapi` 与 `info` 取第一个文档。

入口控制器标注了 `@Hidden`，不会在 OpenAPI 文档里生成多余的分组。

## OpenAPI 版本支持

见 [OpenAPI 版本支持](../README.zh-CN.md#openapi-版本支持)。

## 构建与发布

需要 JDK 17+、Maven 3.9+ 与 `frontend/dist`；前端产物缺失时构建直接失败。

```bash
cd java
mvn clean verify -Dgpg.skip=true
```

Maven Central：

1. 升版本。`mvn versions:set -DnewVersion=<x.y.z> -DgenerateBackupPoms=false` 只更新继承父 POM 的模块；`apishow-dependencies` 不继承父 POM，需手动改其 `<version>`
2. `mvn clean verify` —— 单测、编译、sources、javadoc 与 GPG 签名
3. `mvn clean deploy` —— 上传到 Central Portal
4. 在 [Central Portal](https://central.sonatype.com/publishing/deployments) 确认 **Publish**，未发布前依赖方解析不到

已发布版本不可覆盖。

## 许可

[Apache-2.0](../LICENSE) · 内置第三方组件见 [NOTICE](../NOTICE) 与 [THIRD-PARTY-NOTICES](../THIRD-PARTY-NOTICES)
