(function () {
  "use strict";

  const METHODS = ["get", "post", "put", "patch", "delete", "head", "options", "trace"];
  const STORAGE_THEME = "apishow-npm-theme";
  const STORAGE_COLLAPSED = "apishow-npm-collapsed";
  const config = window.__APISHOW_CONFIG__ || {
    docUrl: "/v3/api-docs",
    title: "API 文档",
    theme: "dark",
  };

  const elements = {
    title: document.getElementById("brand-title"),
    version: document.getElementById("version"),
    search: document.getElementById("search"),
    theme: document.getElementById("theme-toggle"),
    expand: document.getElementById("expand-all"),
    collapse: document.getElementById("collapse-all"),
    groups: document.getElementById("groups"),
    main: document.getElementById("main"),
  };

  const savedCollapsed = storageGet(STORAGE_COLLAPSED, []);
  const state = {
    doc: null,
    groups: [],
    collapsed: new Set(Array.isArray(savedCollapsed) ? savedCollapsed : []),
    selected: "",
    codeLang: "curl",
  };

  init();

  function init() {
    document.title = config.title;
    elements.title.textContent = config.title;
    applyTheme(storageGet(STORAGE_THEME, config.theme));
    elements.search.addEventListener("input", () => {
      state.groups = buildGroups(elements.search.value.trim().toLowerCase());
      renderSidebar();
    });
    elements.theme.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      applyTheme(next);
      storageSet(STORAGE_THEME, next);
    });
    elements.expand.addEventListener("click", () => setAllCollapsed(false));
    elements.collapse.addEventListener("click", () => setAllCollapsed(true));
    elements.groups.addEventListener("click", onGroupClick);
    elements.main.addEventListener("click", onMainClick);
    window.addEventListener("hashchange", renderSelection);
    document.addEventListener("keydown", (event) => {
      if (event.key === "/" && document.activeElement !== elements.search) {
        event.preventDefault();
        elements.search.focus();
      }
    });
    loadDocument();
  }

  function loadDocument() {
    fetch(config.docUrl, { headers: { Accept: "application/json" } })
      .then((response) => {
        if (!response.ok) {
          throw new Error("文档请求失败，状态码 " + response.status);
        }
        return response.json();
      })
      .then((doc) => {
        if (!doc || typeof doc.openapi !== "string" || !doc.openapi.startsWith("3.")) {
          throw new Error("仅支持 OpenAPI 3.x 文档");
        }
        state.doc = doc;
        elements.version.textContent = "OpenAPI " + doc.openapi;
        state.groups = buildGroups(elements.search.value.trim().toLowerCase());
        renderSidebar();
        renderSelection();
      })
      .catch((error) => {
        elements.main.innerHTML =
          '<div class="error">' + escapeHtml(error.message || "文档加载失败") + "</div>";
      });
  }

  function buildGroups(keyword) {
    const groups = new Map();
    const paths = state.doc.paths || {};
    Object.keys(paths).forEach((path) => {
      const pathItem = paths[path] || {};
      METHODS.forEach((method) => {
        const operation = pathItem[method];
        if (!operation) {
          return;
        }
        if (keyword && !matches(operation, path, method, keyword)) {
          return;
        }
        const tags = Array.isArray(operation.tags) && operation.tags.length ? operation.tags : ["默认"];
        const parts = String(tags[0]).split("/").filter(Boolean);
        const parent = parts[0] || "默认";
        const child = parts.slice(1).join(" / ");
        if (!groups.has(parent)) {
          groups.set(parent, new Map());
        }
        if (!groups.get(parent).has(child)) {
          groups.get(parent).set(child, []);
        }
        groups.get(parent).get(child).push({ method, path, operation });
      });
    });

    return Array.from(groups, ([name, children]) => ({
      name,
      key: "g:" + name,
      children: Array.from(children, ([childName, apis]) => ({
        name: childName,
        key: "g:" + name + "/" + childName,
        apis,
      })),
    }));
  }

  function matches(operation, path, method, keyword) {
    const text = [
      method,
      path,
      operation.summary,
      operation.description,
      Array.isArray(operation.tags) ? operation.tags.join(" ") : "",
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return text.includes(keyword);
  }

  function renderSidebar() {
    if (!state.groups.length) {
      elements.groups.innerHTML = '<div class="empty">没有匹配的接口</div>';
      return;
    }
    const html = [];
    state.groups.forEach((group) => {
      html.push(
        `<div class="group"><button class="group-title" data-key="${escapeHtml(group.key)}">` +
          `<span class="caret">${caret(group.key)}</span>${escapeHtml(group.name)}</button>`
      );
      if (state.collapsed.has(group.key)) {
        html.push("</div>");
        return;
      }
      group.children.forEach((child) => {
        if (child.name) {
          html.push(
            `<button class="group-title nested" data-key="${escapeHtml(child.key)}">` +
              `<span class="caret">${caret(child.key)}</span>${escapeHtml(child.name)}</button>`
          );
        }
        if (state.collapsed.has(child.key)) {
          return;
        }
        child.apis.forEach((api) => {
          const id = apiId(api.method, api.path);
          html.push(
            `<button class="api-link${id === state.selected ? " active" : ""}" data-id="${escapeHtml(id)}">` +
              `<span class="method ${api.method}">${api.method.toUpperCase()}</span>` +
              `<span class="api-path">${escapeHtml(api.path)}</span></button>`
          );
        });
      });
      html.push("</div>");
    });
    elements.groups.innerHTML = html.join("");
  }

  function caret(key) {
    return state.collapsed.has(key) ? "▶" : "▼";
  }

  function onGroupClick(event) {
    const target = event.target instanceof Element ? event.target : null;
    const groupButton = target?.closest(".group-title");
    if (groupButton) {
      const key = groupButton.dataset.key;
      if (state.collapsed.has(key)) {
        state.collapsed.delete(key);
      } else {
        state.collapsed.add(key);
      }
      storageSet(STORAGE_COLLAPSED, Array.from(state.collapsed));
      renderSidebar();
      return;
    }
    const apiButton = target?.closest(".api-link");
    if (apiButton) {
      location.hash = "#/api/" + encodeURIComponent(apiButton.dataset.id);
    }
  }

  function onMainClick(event) {
    const target = event.target instanceof Element ? event.target : null;
    const tab = target?.closest(".tab");
    if (tab) {
      const api = findApi(state.selected);
      if (!api) {
        return;
      }
      state.codeLang = tab.dataset.lang;
      document.querySelectorAll(".tab").forEach((node) => {
        node.classList.toggle("active", node === tab);
      });
      const code = document.getElementById("code-sample");
      if (code) {
        code.textContent = generateSample(api);
      }
      return;
    }
    const copy = target?.closest("#copy-code");
    if (copy) {
      const code = document.getElementById("code-sample")?.textContent || "";
      copyText(code, copy);
    }
  }

  function copyText(text, button) {
    const done = () => {
      button.textContent = "已复制";
      setTimeout(() => (button.textContent = "复制"), 1500);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, button, done));
      return;
    }
    fallbackCopy(text, button, done);
  }

  function fallbackCopy(text, button, done) {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand("copy");
      done();
    } catch (_) {
      button.textContent = "复制失败";
    } finally {
      document.body.removeChild(area);
    }
  }

  function setAllCollapsed(collapsed) {
    state.collapsed = new Set();
    if (collapsed) {
      state.groups.forEach((group) => {
        state.collapsed.add(group.key);
        group.children.forEach((child) => state.collapsed.add(child.key));
      });
    }
    storageSet(STORAGE_COLLAPSED, Array.from(state.collapsed));
    renderSidebar();
  }

  function renderSelection() {
    if (!state.doc) {
      return;
    }
    const encoded = location.hash.replace(/^#\/api\//, "");
    let id = "";
    if (encoded) {
      try {
        id = decodeURIComponent(encoded);
      } catch (_) {
        id = "";
      }
    }
    state.selected = id;
    const api = findApi(id);
    if (!api) {
      elements.main.innerHTML =
        '<div class="empty">从左侧选择一个接口查看文档</div>';
      renderSidebar();
      return;
    }
    elements.main.innerHTML = renderEndpoint(api);
    renderSidebar();
  }

  function findApi(id) {
    const separator = id.indexOf(" ");
    if (separator < 0) {
      return null;
    }
    const method = id.slice(0, separator).toLowerCase();
    const path = id.slice(separator + 1);
    const pathItem = (state.doc.paths || {})[path];
    if (!pathItem || !pathItem[method]) {
      return null;
    }
    return { method, path, operation: pathItem[method], pathItem };
  }

  function renderEndpoint(api) {
    const { operation } = api;
    const description = operation.description
      ? `<div class="endpoint-description">${escapeHtml(operation.description)}</div>`
      : "";
    return (
      `<div class="endpoint-header"><div class="endpoint-title">` +
      `<span class="method ${api.method}">${api.method.toUpperCase()}</span>` +
      `<h1>${escapeHtml(operation.summary || api.path)}</h1></div>` +
      `<div class="endpoint-path">${escapeHtml(api.path)}</div>${description}</div>` +
      renderParameters(api) +
      renderBody(api) +
      renderResponses(api) +
      renderCode(api)
    );
  }

  function renderParameters(api) {
    const parameters = mergeParameters(api.pathItem.parameters, api.operation.parameters);
    return renderTable(
      "请求参数",
      ["名称", "位置", "类型", "必填", "说明"],
      parameters.map((parameter) => [
        escapeHtml(parameter.name || ""),
        escapeHtml(parameter.in || ""),
        escapeHtml(schemaType(parameter.schema)),
        parameter.required ? '<span class="required">必填</span>' : "",
        escapeHtml(parameter.description || ""),
      ])
    );
  }

  function renderTable(title, headers, rows) {
    if (!rows.length) {
      return "";
    }
    const head = headers.map((name) => `<th>${name}</th>`).join("");
    const body = rows
      .map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`)
      .join("");
    return `<section class="card"><h2>${title}</h2><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></section>`;
  }

  function renderBody(api) {
    const body = api.operation.requestBody;
    if (!body) {
      return "";
    }
    const content = resolveRef(body.content || {}, state.doc);
    const media = content["application/json"] || content[Object.keys(content)[0]];
    if (!media || !media.schema) {
      return "";
    }
    return (
      '<section class="card"><h2>请求体</h2><div class="schema-tree">' +
      renderSchema(media.schema, state.doc, 0, new Set()) +
      "</div></section>"
    );
  }

  function renderResponses(api) {
    const responses = api.operation.responses || {};
    return renderTable(
      "响应",
      ["状态码", "说明", "类型"],
      Object.keys(responses).map((status) => {
        const response = resolveRef(responses[status], state.doc) || {};
        const content = response.content || {};
        const media = content["application/json"] || content[Object.keys(content)[0]];
        return [
          escapeHtml(status),
          escapeHtml(response.description || ""),
          escapeHtml(media && media.schema ? schemaType(media.schema) : ""),
        ];
      })
    );
  }

  function renderCode(api) {
    const tabs = ["curl", "javascript", "python"]
      .map((language) => `<button class="tab${language === state.codeLang ? " active" : ""}" data-lang="${language}">${language}</button>`)
      .join("");
    return (
      `<section class="card"><h2>请求示例</h2><div class="tabs">${tabs}` +
      '<button id="copy-code" class="link-button copy-button" type="button">复制</button></div>' +
      `<pre class="code-block" id="code-sample">${escapeHtml(generateSample(api))}</pre></section>`
    );
  }

  function requestInfo(api) {
    const server = state.doc.servers?.[0]?.url ?? location.origin;
    const parameters = mergeParameters(api.pathItem.parameters, api.operation.parameters);
    const path = api.path.replace(/\{([^}]+)\}/g, (_, name) => {
      const parameter = parameters.find((item) => item.in === "path" && item.name === name);
      return encodeURIComponent(String(parameter ? sampleValue(parameter) : "example"));
    });
    const url = String(server).replace(/\/$/, "") + path;
    const query = parameters
      .filter((item) => item.in === "query" && item.required)
      .map((item) => `${encodeURIComponent(item.name)}=${encodeURIComponent(String(sampleValue(item)))}`)
      .join("&");
    return {
      method: api.method.toUpperCase(),
      url: query ? `${url}?${query}` : url,
      body: api.operation.requestBody ? "{}" : null,
    };
  }

  function generateSample(api) {
    const { method, url, body } = requestInfo(api);
    if (state.codeLang === "javascript") {
      const headers = ['Accept: "application/json"'];
      if (body) {
        headers.push('"Content-Type": "application/json"');
      }
      const options = [`method: "${method}"`, `headers: { ${headers.join(", ")} }`];
      if (body) {
        options.push(`body: JSON.stringify(${body})`);
      }
      return `fetch("${url}", {\n  ${options.join(",\n  ")}\n})`;
    }
    if (state.codeLang === "python") {
      const lines = ["import requests", "", `requests.request("${method}", "${url}"`];
      if (body) {
        lines.push(`  json=${body}`);
      }
      lines.push(")");
      return lines.join("\n");
    }
    const parts = [`curl -X ${method} "${url}"`, "  -H 'Accept: application/json'"];
    if (body) {
      parts.push("  -H 'Content-Type: application/json'", `  -d '${body}'`);
    }
    return parts.join(" \\\n");
  }

  function mergeParameters(pathParameters, operationParameters) {
    const result = new Map();
    [pathParameters, operationParameters].forEach((list) => {
      if (!Array.isArray(list)) {
        return;
      }
      list.forEach((item) => {
        const parameter = resolveRef(item, state.doc) || {};
        result.set((parameter.in || "") + ":" + (parameter.name || ""), parameter);
      });
    });
    return Array.from(result.values());
  }

  function sampleValue(parameter) {
    if (parameter.example !== undefined) {
      return parameter.example;
    }
    const schema = parameter.schema || {};
    if (schema.example !== undefined) {
      return schema.example;
    }
    const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
    if (type === "integer" || type === "number") {
      return 1;
    }
    if (type === "boolean") {
      return true;
    }
    if (type === "array") {
      return "[]";
    }
    return "example";
  }

  function renderSchema(schema, doc, depth, seen) {
    if (!schema || typeof schema !== "object" || depth > 4) {
      return "";
    }
    const ref = typeof schema.$ref === "string" ? schema.$ref : "";
    if (ref) {
      if (seen.has(ref)) {
        return '<div class="schema-row">循环引用：' + escapeHtml(ref) + "</div>";
      }
      const target = resolveRef(schema, doc);
      if (!target) {
        return '<div class="schema-row">未解析引用：' + escapeHtml(ref) + "</div>";
      }
      seen.add(ref);
      const html = renderSchemaBody(target, doc, depth, seen);
      seen.delete(ref);
      return html;
    }
    return renderSchemaBody(schema, doc, depth, seen);
  }

  function renderSchemaBody(schema, doc, depth, seen) {
    let html = "";
    if (Array.isArray(schema.allOf)) {
      schema.allOf.forEach((part) => {
        html += renderSchema(part, doc, depth + 1, seen);
      });
    }
    const alternatives = schema.oneOf || schema.anyOf;
    if (Array.isArray(alternatives) && alternatives.length) {
      html += renderSchema(alternatives[0], doc, depth + 1, seen);
    }
    if (schema.type === "array" && schema.items) {
      html +=
        '<div class="schema-row"><span class="schema-name">[]</span> ' +
        '<span class="schema-type">' +
        escapeHtml(schemaType(schema.items)) +
        "</span></div>";
      return html + renderSchema(schema.items, doc, depth + 1, seen);
    }
    const properties = schema.properties || {};
    Object.keys(properties).forEach((name) => {
      const property = properties[name] || {};
      const required = Array.isArray(schema.required) && schema.required.includes(name);
      html +=
        '<div class="schema-row"><span class="schema-name">' +
        escapeHtml(name) +
        "</span>" +
        (required ? '<span class="required">*</span>' : "") +
        ' <span class="schema-type">' +
        escapeHtml(schemaType(property)) +
        "</span>" +
        (property.description
          ? ' <span class="schema-desc">' + escapeHtml(property.description) + "</span>"
          : "") +
        "</div>";
      if (property.type === "object" || property.$ref || property.properties) {
        html += renderSchema(property, doc, depth + 1, seen);
      }
    });
    return html;
  }

  function schemaType(schema) {
    if (!schema) {
      return "";
    }
    if (schema.$ref) {
      return decodePointerToken(String(schema.$ref).split("/").pop());
    }
    if (Array.isArray(schema.type)) {
      return schema.type.join(" | ");
    }
    if (schema.type === "array") {
      return "array<" + schemaType(schema.items) + ">";
    }
    return schema.type || "object";
  }

  function resolveRef(value, doc) {
    if (!value || typeof value !== "object" || typeof value.$ref !== "string") {
      return value;
    }
    if (!value.$ref.startsWith("#/")) {
      return value;
    }
    return value.$ref
      .slice(2)
      .split("/")
      .reduce((current, key) => (current == null ? undefined : current[decodePointerToken(key)]), doc);
  }

  function decodePointerToken(token) {
    return String(token).replace(/~1/g, "/").replace(/~0/g, "~");
  }

  function apiId(method, path) {
    return method.toUpperCase() + " " + path;
  }

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme === "light" ? "light" : "dark";
  }

  function storageGet(key, fallback) {
    try {
      const value = localStorage.getItem(key);
      return value === null ? fallback : JSON.parse(value);
    } catch (_) {
      return fallback;
    }
  }

  function storageSet(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {
      // 存储不可用时仅保留本次会话状态
    }
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
})();
