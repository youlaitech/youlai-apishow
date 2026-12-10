import { afterEach, describe, expect, it } from "vitest";
import type { OpenAPIDocument } from "@/types/openapi";
import type { ApiGroup, ApiItem } from "./api-grouping";
import { buildExportDocument } from "./export-model";
import { renderMarkdown } from "./export-markdown";
import { renderWordHtml } from "./export-word";
import i18n from "@/lang";

const doc: OpenAPIDocument = {
  openapi: "3.1.0",
  info: { title: "订单接口", version: "1.0.0" },
};

const list: ApiItem = {
  method: "GET",
  path: "/orders",
  operation: {
    summary: "订单列表",
    parameters: [{ name: "page", in: "query", required: true, description: "页码", schema: { type: "integer" } }],
    responses: {
      "200": {
        description: "成功",
        content: {
          "application/json": {
            schema: { type: "object", properties: { id: { type: "integer", description: "订单号" } } },
          },
        },
      },
    },
  },
};

const detail: ApiItem = {
  method: "GET",
  path: "/orders/{id}",
  operation: {
    summary: "订单详情",
    parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
    responses: {},
  },
};

const groups: ApiGroup[] = [
  {
    tag: "订单",
    index: "01",
    name: "订单",
    apis: [list, detail],
    entries: [{ kind: "subgroup", name: "查询", apis: [list, detail] }],
  },
];

describe("导出文档模型", () => {
  it("全部导出时保留分组、参数与完整地址", () => {
    const model = buildExportDocument(doc, groups, "https://api.example.com/");
    expect(model.apiCount).toBe(2);
    expect(model.groups[0].sections[0].title).toBe("查询");
    const api = model.groups[0].sections[0].apis[0];
    expect(api.url).toBe("https://api.example.com/orders");
    expect(api.params[0].fields[0].name).toBe("page");
  });

  it("按分组筛选时排除其它分组", () => {
    const model = buildExportDocument(doc, groups, "", { tags: ["其它"] });
    expect(model.apiCount).toBe(0);
    expect(model.groups).toHaveLength(0);
  });

  it("按接口 key 筛选时只保留匹配的接口", () => {
    const model = buildExportDocument(doc, groups, "", { apiKeys: ["GET /orders/{id}"] });
    expect(model.apiCount).toBe(1);
    expect(model.groups[0].sections[0].apis[0].summary).toBe("订单详情");
  });

  it("响应媒体类型写成 */* 时仍导出响应字段", () => {
    const wildcard: ApiItem = {
      method: "GET",
      path: "/orders/wildcard",
      operation: {
        summary: "通配响应",
        responses: {
          "200": {
            description: "成功",
            content: {
              "*/*": {
                schema: { type: "object", properties: { total: { type: "integer", description: "总数" } } },
              },
            },
          },
        },
      },
    };
    const model = buildExportDocument(
      doc,
      [
        {
          tag: "订单",
          index: "01",
          name: "订单",
          apis: [wildcard],
          entries: [{ kind: "subgroup", name: "查询", apis: [wildcard] }],
        },
      ],
      ""
    );
    expect(model.groups[0].sections[0].apis[0].responses[0].fields[0].name).toBe("total");
  });

  it("非 2xx 响应只保留状态码，字段结构汇总到文档级", () => {
    const failing: ApiItem = {
      method: "POST",
      path: "/orders",
      operation: {
        summary: "新增订单",
        responses: {
          "200": { description: "成功", content: { "application/json": { schema: { type: "object" } } } },
          "400": {
            description: "Bad Request",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { code: { type: "string" }, msg: { type: "string" }, data: { type: "object" } },
                },
              },
            },
          },
          "500": {
            description: "Internal Server Error",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { code: { type: "string" }, msg: { type: "string" }, data: { type: "object" } },
                },
              },
            },
          },
        },
      },
    };
    const model = buildExportDocument(
      doc,
      [
        {
          tag: "订单",
          index: "01",
          name: "订单",
          apis: [failing],
          entries: [{ kind: "subgroup", name: "写入", apis: [failing] }],
        },
      ],
      ""
    );
    const api = model.groups[0].sections[0].apis[0];
    expect(api.responses.map((r) => r.code)).toEqual(["200"]);
    expect(api.errors.map((e) => e.code)).toEqual(["400", "500"]);
    expect(model.commonErrors.codes.map((c) => c.code)).toEqual(["400", "500"]);
    expect(model.commonErrors.fields.map((f) => f.name)).toEqual(["code", "msg", "data"]);
  });
});

describe("导出渲染", () => {
  afterEach(() => {
    i18n.global.locale.value = "zh-CN";
  });

  it("Markdown 包含目录、字段表与接口地址", () => {
    const text = renderMarkdown(buildExportDocument(doc, groups, "https://api.example.com"));
    expect(text).toContain("# 订单接口");
    expect(text).toContain("## 目录");
    expect(text).toContain("| `page` | integer | 是 | 页码 |");
    expect(text).toContain("https://api.example.com/orders");
  });

  it("英文界面导出英文标签", () => {
    i18n.global.locale.value = "en";
    const model = buildExportDocument(doc, groups, "https://api.example.com");
    const text = renderMarkdown(model);
    expect(text).toContain("## Table of contents");
    expect(text).toContain("| `page` | integer | Yes | 页码 |");
    const html = renderWordHtml(model);
    expect(html).toContain(">Endpoints</th>");
    expect(html).toContain(">2</td>");
  });

  it("Word HTML 包含封面、分页与表格", () => {
    const html = renderWordHtml(buildExportDocument(doc, groups, "https://api.example.com"));
    expect(html).toContain('<div class="cover"');
    expect(html).toContain("@page");
    expect(html).toContain("page-break-before: always");
    expect(html).toContain('<table class="fields">');
    expect(html).toContain(">GET</td>");
    expect(html).toContain(">/orders</td>");
  });

  it("Word HTML 的方法与状态码颜色写成内联样式", () => {
    const html = renderWordHtml(buildExportDocument(doc, groups, "https://api.example.com"));
    expect(html).toContain("background-color:#0f766e");
    expect(html).toContain("color:#0f766e");
  });
});
