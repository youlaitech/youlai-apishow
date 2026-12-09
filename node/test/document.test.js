const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { createApishowHandler } = require("../dist/index.js");
const { withServer, startStub, closeStub, jsonStub } = require("./helpers.js");

test("document option is served same-origin at /v3/api-docs", async () => {
  const document = { openapi: "3.1.0", info: { title: "demo" }, paths: {} };
  await withServer(createApishowHandler({ document }), async (base) => {
    const response = await fetch(base + "/v3/api-docs");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), document);
  });
});

test("Swagger 2 document returns 400", async () => {
  const handler = createApishowHandler({ document: { swagger: "2.0", paths: {} } });
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/v3/api-docs");
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /OpenAPI 3/);
  });
});

test("document factory takes precedence over docUrl", async () => {
  const document = { openapi: "3.0.3", paths: {} };
  const handler = createApishowHandler({ document: async () => document, docUrl: "/unused" });
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/v3/api-docs");
    assert.deepEqual(await response.json(), document);
  });
});

test("docUrl is fetched server-side and served same-origin", async () => {
  const stub = await startStub(jsonStub({ openapi: "3.0.3", info: { title: "remote" }, paths: {} }));
  try {
    const handler = createApishowHandler({ docUrl: stub.origin + "/v3/api-docs" });
    await withServer(handler, async (base) => {
      const response = await fetch(base + "/v3/api-docs");
      assert.equal(response.status, 200);
      assert.equal((await response.json()).info.title, "remote");
    });
  } finally {
    await closeStub(stub);
  }
});

test("docs groups provide swagger-config and proxied group documents", async () => {
  const stub = await startStub((req, res) => {
    const name = decodeURIComponent((req.url ?? "").split("?")[0].split("/").pop() || "");
    jsonStub({ openapi: "3.1.0", info: { title: name }, paths: {} })(req, res);
  });
  try {
    const handler = createApishowHandler({
      docs: [{ name: "user service", url: stub.origin + "/groups/" + encodeURIComponent("user service") }],
    });
    await withServer(handler, async (base) => {
      const config = await fetch(base + "/v3/api-docs/swagger-config");
      assert.equal(config.status, 200);
      const body = await config.json();
      assert.equal(body.urls.length, 1);
      assert.equal(body.urls[0].name, "user service");
      assert.equal(body.urls[0].url, "/v3/api-docs/" + encodeURIComponent("user service"));
      const group = await fetch(base + body.urls[0].url);
      assert.equal((await group.json()).info.title, "user service");
    });
  } finally {
    await closeStub(stub);
  }
});

test("swagger-config returns 404 without docs", async () => {
  const handler = createApishowHandler({ document: { openapi: "3.1.0", paths: {} } });
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/v3/api-docs/swagger-config");
    assert.equal(response.status, 404);
  });
});

test("group name containing % is decoded once", async () => {
  const stub = await startStub(jsonStub({ openapi: "3.1.0", info: { title: "percent group" }, paths: {} }));
  try {
    const handler = createApishowHandler({
      docs: [{ name: "progress100%", url: stub.origin + "/doc" }],
    });
    await withServer(handler, async (base) => {
      const group = await fetch(base + "/v3/api-docs/" + encodeURIComponent("progress100%"));
      assert.equal(group.status, 200);
      assert.equal((await group.json()).info.title, "percent group");
    });
  } finally {
    await closeStub(stub);
  }
});

test("malformed URL encoding does not return 500", async () => {
  const handler = createApishowHandler({ document: { openapi: "3.1.0", paths: {} } });
  await withServer(handler, async (base) => {
    const response = await new Promise((resolve, reject) => {
      http
        .get(base + "/apishow/%E0%A4%A", (res) => {
          res.resume();
          res.on("end", () => resolve(res));
        })
        .on("error", reject);
    });
    assert.notEqual(response.statusCode, 500);
  });
});
