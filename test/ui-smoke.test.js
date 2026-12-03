const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

class StubElement {
  constructor(id = "") {
    this.id = id;
    this.dataset = {};
    this.style = {};
    this.value = "";
    this.textContent = "";
    this.innerHTML = "";
    this.listeners = {};
    this.classList = {
      toggle: () => {},
    };
  }

  addEventListener(type, listener) {
    (this.listeners[type] ||= []).push(listener);
  }

  appendChild(child) {
    child.parentElement = this;
  }

  removeChild() {}

  select() {}

  focus() {}

  closest() {
    return null;
  }

  querySelectorAll() {
    return [];
  }
}

function createDocument() {
  const document = new StubElement("document");
  document.documentElement = new StubElement("html");
  document.body = new StubElement("body");
  document.byId = new Map();
  document.getElementById = (id) => {
    if (!document.byId.has(id)) {
      document.byId.set(id, new StubElement(id));
    }
    return document.byId.get(id);
  };
  document.createElement = () => new StubElement();
  document.querySelectorAll = () => [];
  document.execCommand = () => true;
  return document;
}

const sampleDocument = {
  openapi: "3.1.0",
  servers: [{ url: "https://api.example.com" }],
  paths: {
    "/users/{userId}": {
      parameters: [
        { name: "userId", in: "path", required: true, schema: { type: "integer", example: 42 } },
      ],
      get: {
        tags: ["用户/查询"],
        summary: "获取用户",
        parameters: [
          { name: "verbose", in: "query", required: true, schema: { type: "boolean" } },
        ],
        requestBody: {
          content: {
            "application/json": { schema: { $ref: "#/components/schemas/User" } },
          },
        },
        responses: {
          200: {
            description: "OK",
            content: {
              "application/json": { schema: { $ref: "#/components/schemas/User" } },
            },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      User: {
        type: "object",
        required: ["id"],
        properties: {
          id: { type: "integer" },
          name: { type: "string" },
          manager: { $ref: "#/components/schemas/User" },
        },
      },
    },
  },
};

function createContext(doc) {
  const document = createDocument();
  const window = new StubElement("window");
  window.__APISHOW_CONFIG__ = {
    docUrl: "/api-docs-json",
    title: "测试文档",
    theme: "light",
  };
  const storage = new Map();
  const context = {
    window,
    document,
    location: { hash: "#/api/GET%20/users/%7BuserId%7D", origin: "https://example.com" },
    navigator: {},
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    fetch: async () => ({ ok: true, json: async () => doc }),
    Element: StubElement,
    setTimeout,
    clearTimeout,
  };
  context.__storage = storage;
  return vm.createContext(context);
}

test("界面加载 OpenAPI 3 文档并渲染接口详情", async () => {
  const code = fs.readFileSync(path.join(__dirname, "..", "ui", "app.js"), "utf8");
  const context = createContext(sampleDocument);
  vm.runInContext(code, context);

  await new Promise((resolve) => setTimeout(resolve, 20));

  const document = context.document;
  assert.equal(document.title, "测试文档");
  assert.equal(document.getElementById("version").textContent, "OpenAPI 3.1.0");

  const main = document.getElementById("main").innerHTML;
  assert.match(main, /获取用户/);
  assert.match(main, /请求参数/);
  assert.match(main, /请求体/);
  assert.match(main, /循环引用/);
  assert.match(main, /https:\/\/api\.example\.com\/users\/42\?verbose=true/);
});

test("非法 hash 不会中断界面", async () => {
  const code = fs.readFileSync(path.join(__dirname, "..", "ui", "app.js"), "utf8");
  const context = createContext(sampleDocument);
  vm.runInContext(code, context);
  await new Promise((resolve) => setTimeout(resolve, 20));

  context.location.hash = "#/api/%E0%A4%A";
  const listeners = context.window.listeners.hashchange || [];
  assert.equal(listeners.length, 1);
  assert.doesNotThrow(() => listeners[0]());
  assert.match(context.document.getElementById("main").innerHTML, /从左侧选择一个接口/);
});

test("主题与折叠状态使用包专属存储键", async () => {
  const code = fs.readFileSync(path.join(__dirname, "..", "ui", "app.js"), "utf8");
  const context = createContext(sampleDocument);
  vm.runInContext(code, context);
  await new Promise((resolve) => setTimeout(resolve, 20));

  const themeButton = context.document.getElementById("theme-toggle");
  assert.equal(themeButton.listeners.click.length, 1);
  themeButton.listeners.click[0]();

  assert.ok(context.__storage.has("apishow-npm-theme"));
  assert.ok(!context.__storage.has("apishow-theme"));
});
