import type { ExportApi, ExportDocument, ExportField, ExportGroup } from "./export-model";
import { t } from "@/lang";

/** WPS/Word 会丢弃带多个 class 的元素样式，颜色一律写内联 style */
const METHOD_COLORS: Record<string, string> = {
  get: "#0f766e",
  post: "#1d4ed8",
  put: "#b45309",
  delete: "#b91c1c",
  patch: "#7c3aed",
};

const MONO = "font-family:Consolas,monospace;";
const TH = 'style="background-color:#eef0fd;color:#2b2f77;font-weight:bold;"';
const ROW_ALT = "background-color:#fafbfc;";
const SEPARATOR =
  '<p style="margin:18pt 0 0;border-bottom:1pt solid #e3e6ea;font-size:1pt;line-height:1pt;">&nbsp;</p>';

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function methodColor(method: string): string {
  return METHOD_COLORS[method.toLowerCase()] || "#4b5563";
}

function statusColor(code: string): string {
  if (code.startsWith("2")) return "#0f766e";
  if (code.startsWith("3")) return "#1d4ed8";
  if (code.startsWith("4")) return "#b45309";
  if (code.startsWith("5")) return "#b91c1c";
  return "#4b5563";
}

function statusBadge(code: string): string {
  return `<span style="${MONO}font-weight:bold;color:${statusColor(code)};">${escapeHtml(code)}</span>`;
}

function subHeading(text: string): string {
  return `<p class="sub" style="margin:14pt 0 4pt;padding-left:6pt;border-left:3pt solid #615ced;font-size:10.5pt;font-weight:bold;color:#2b303b;">${text}</p>`;
}

function preBlock(code: string): string {
  return `<pre style="${MONO}font-size:9pt;line-height:1.5;margin:6pt 0 10pt;padding:7pt 9pt;background-color:#f6f8fa;border:1pt solid #e3e6ea;border-left:3pt solid #615ced;white-space:pre-wrap;">${escapeHtml(code)}</pre>`;
}

function fieldTable(fields: ExportField[], withExample = false): string {
  if (!fields.length) return "";
  const showExample = withExample && fields.some((f) => f.example);
  const head = [
    `<th ${TH}>${t("doc.field")}</th>`,
    `<th ${TH}>${t("doc.type")}</th>`,
    `<th ${TH}>${t("common.required")}</th>`,
    `<th ${TH}>${t("doc.description")}</th>`,
  ];
  if (showExample) head.push(`<th ${TH}>${t("common.example")}</th>`);
  const cols = showExample
    ? '<colgroup><col style="width:20%"><col style="width:18%"><col style="width:8%"><col style="width:32%"><col style="width:22%"></colgroup>'
    : '<colgroup><col style="width:24%"><col style="width:22%"><col style="width:10%"><col style="width:44%"></colgroup>';
  const rows = fields
    .map((f, index) => {
      const bg = index % 2 ? ROW_ALT : "";
      const cells = [
        `<td style="${bg}${MONO}color:#1f2329;">${escapeHtml(f.name)}</td>`,
        `<td style="${bg}${MONO}color:#6b7280;">${escapeHtml(f.type)}</td>`,
        `<td style="${bg}text-align:center;color:${f.required ? "#b91c1c" : "#9ca3af"};font-weight:${f.required ? "bold" : "normal"};">${f.required ? t("doc.yes") : t("doc.no")}</td>`,
        `<td style="${bg}">${escapeHtml(f.description) || "-"}</td>`,
      ];
      if (showExample) cells.push(`<td style="${bg}${MONO}color:#6b7280;">${escapeHtml(f.example) || "-"}</td>`);
      return `<tr>${cells.join("")}</tr>`;
    })
    .join("");
  return `<table class="fields">${cols}<tr>${head.join("")}</tr>${rows}</table>`;
}

function statusTable(rows: Array<{ code: string; description: string }>): string {
  if (!rows.length) return "";
  const body = rows
    .map((r, index) => {
      const bg = index % 2 ? ROW_ALT : "";
      return `<tr><td style="${bg}text-align:center;">${statusBadge(r.code)}</td><td style="${bg}">${escapeHtml(r.description) || "-"}</td></tr>`;
    })
    .join("");
  return `<table class="fields"><colgroup><col style="width:16%"><col style="width:84%"></colgroup><tr><th ${TH}>${t("doc.statusCode")}</th><th ${TH}>${t("doc.description")}</th></tr>${body}</table>`;
}

function renderApi(api: ExportApi): string {
  const parts: string[] = [];
  const title = api.deprecated
    ? t("doc.deprecatedTitle", { summary: escapeHtml(api.summary) })
    : escapeHtml(api.summary);
  parts.push(`<h3 style="font-size:13.5pt;font-weight:bold;margin:20pt 0 8pt;color:#1f2329;">${title}</h3>`);
  parts.push(
    `<table class="sig"><tr>` +
      `<td style="width:62pt;text-align:center;font-weight:bold;color:#ffffff;background-color:${methodColor(api.method)};">${escapeHtml(api.method)}</td>` +
      `<td style="${MONO}font-size:10pt;background-color:#f6f8fa;">${escapeHtml(api.path)}</td>` +
      `</tr></table>`
  );
  parts.push(
    `<p class="meta" style="margin:2pt 0 8pt;font-size:9pt;color:#6b7280;">${t("doc.fullUrl", { url: escapeHtml(api.url) })}</p>`
  );
  if (api.description) parts.push(`<p>${escapeHtml(api.description)}</p>`);

  for (const group of api.params) {
    parts.push(subHeading(escapeHtml(group.title)));
    parts.push(fieldTable(group.fields, true));
  }

  if (api.body) {
    parts.push(subHeading(t("doc.requestBody")));
    parts.push(
      `<p class="meta" style="margin:2pt 0 6pt;font-size:9pt;color:#6b7280;">${t("doc.contentType", { type: escapeHtml(api.body.contentType) })}</p>`
    );
    parts.push(fieldTable(api.body.fields, true));
    if (api.body.example) parts.push(preBlock(api.body.example));
  }

  if (api.responses.length) {
    parts.push(subHeading(t("doc.response")));
    if (api.responses.length === 1) {
      const resp = api.responses[0];
      const desc = resp.description ? ` <span style="color:#6b7280;">${escapeHtml(resp.description)}</span>` : "";
      parts.push(`<p style="margin:2pt 0 6pt;">${statusBadge(resp.code)}${desc}</p>`);
      parts.push(fieldTable(resp.fields, true));
      if (resp.example) parts.push(preBlock(resp.example));
    } else {
      parts.push(statusTable(api.responses));
      for (const resp of api.responses) {
        if (!resp.fields.length && !resp.example) continue;
        parts.push(subHeading(t("doc.codeResponse", { code: statusBadge(resp.code) })));
        parts.push(fieldTable(resp.fields, true));
        if (resp.example) parts.push(preBlock(resp.example));
      }
    }
  }
  if (api.errors.length) {
    parts.push(
      `<p class="meta" style="margin:8pt 0 0;font-size:9pt;color:#6b7280;">${t("doc.otherResponses", { codes: api.errors.map((e) => statusBadge(e.code)).join(" / ") })}</p>`
    );
  }
  parts.push(SEPARATOR);
  return parts.join("\n");
}

function renderGroup(group: ExportGroup): string {
  const parts: string[] = [];
  const heading = group.index ? `${group.index} ${group.name}` : group.name;
  parts.push(
    `<h2 style="font-size:16pt;margin:26pt 0 12pt;padding:0 0 6pt;border-bottom:2pt solid #615ced;color:#1f2329;">${escapeHtml(heading)}</h2>`
  );
  if (group.description) parts.push(`<p>${escapeHtml(group.description)}</p>`);
  for (const section of group.sections) {
    if (section.title) {
      parts.push(
        `<p class="sec" style="margin:16pt 0 6pt;font-size:11pt;letter-spacing:1pt;color:#5b6270;">${escapeHtml(section.title)}</p>`
      );
    }
    for (const api of section.apis) parts.push(renderApi(api));
  }
  return parts.join("\n");
}

function renderToc(doc: ExportDocument): string {
  const items: string[] = [];
  for (const group of doc.groups) {
    const heading = group.index ? `${group.index} ${group.name}` : group.name;
    items.push(
      `<p style="margin:10pt 0 2pt;font-size:11pt;font-weight:bold;color:#1f2329;">${escapeHtml(heading)}</p>`
    );
    for (const section of group.sections) {
      if (section.title) {
        items.push(`<p style="margin:2pt 0 2pt 12pt;font-size:10pt;color:#5b6270;">${escapeHtml(section.title)}</p>`);
      }
      for (const api of section.apis) {
        items.push(
          `<p style="margin:1pt 0 1pt 24pt;font-size:9.5pt;color:#4b5563;">${escapeHtml(api.summary)} ` +
            `<span style="${MONO}font-weight:bold;color:${methodColor(api.method)};">${escapeHtml(api.method)}</span> ` +
            `<span style="${MONO}color:#9ca3af;">${escapeHtml(api.path)}</span></p>`
        );
      }
    }
  }
  return `<h2 style="font-size:16pt;margin:0 0 12pt;padding:0 0 6pt;border-bottom:2pt solid #615ced;color:#1f2329;">${t("doc.toc")}</h2>\n${items.join("\n")}`;
}

function renderCommonErrors(doc: ExportDocument): string {
  if (!doc.commonErrors.codes.length) return "";
  const parts = [
    `<h2 style="font-size:16pt;margin:0 0 12pt;padding:0 0 6pt;border-bottom:2pt solid #615ced;color:#1f2329;">${t("doc.commonErrors")}</h2>`,
    `<p class="meta" style="margin:0 0 8pt;font-size:9pt;color:#6b7280;">${t("doc.commonErrorsTip")}</p>`,
  ];
  parts.push(statusTable(doc.commonErrors.codes));
  if (doc.commonErrors.fields.length) parts.push(fieldTable(doc.commonErrors.fields, true));
  return parts.join("\n");
}

const STYLE = `
  @page { size: A4; margin: 2.2cm 2cm; }
  body { font-family: "Microsoft YaHei", "PingFang SC", sans-serif; font-size: 10.5pt; color: #1f2329; line-height: 1.7; }
  h1 { font-size: 26pt; margin: 0 0 10pt; text-align: center; letter-spacing: 1pt; }
  p { margin: 4pt 0; }
  table { border-collapse: collapse; width: 100%; margin: 6pt 0 12pt; font-size: 9.5pt; }
  th, td { border: 1pt solid #e3e6ea; padding: 5pt 7pt; text-align: left; vertical-align: top; }
  tr { page-break-inside: avoid; }
`;

/**
 * 生成 Word 可打开的 HTML 文档（.doc），不依赖第三方库
 *
 * @param doc 导出的文档模型
 */
export function renderWordHtml(doc: ExportDocument): string {
  const cover: string[] = ['<div class="cover" style="text-align:center;padding-top:110pt;">'];
  cover.push(`<p style="margin:0 0 14pt;font-size:10pt;letter-spacing:3pt;color:#615ced;">OPENAPI</p>`);
  cover.push(`<h1>${escapeHtml(doc.title)}</h1>`);
  if (doc.version) {
    cover.push(
      `<p style="margin-top:6pt;font-size:12pt;color:#5b6270;">${t("doc.version", { version: escapeHtml(doc.version) })}</p>`
    );
  }
  const metaRows: string[] = [];
  if (doc.baseUrl) {
    metaRows.push(
      `<tr><th style="width:32%;background-color:#f3f4f6;color:#4b5563;font-weight:normal;">${t("doc.metaBaseUrl")}</th><td>${escapeHtml(doc.baseUrl)}</td></tr>`
    );
  }
  metaRows.push(
    `<tr><th style="width:32%;background-color:#f3f4f6;color:#4b5563;font-weight:normal;">${t("doc.metaApiCount")}</th><td>${doc.apiCount}</td></tr>`
  );
  metaRows.push(
    `<tr><th style="width:32%;background-color:#f3f4f6;color:#4b5563;font-weight:normal;">${t("doc.metaGeneratedAt")}</th><td>${escapeHtml(doc.generatedAt)}</td></tr>`
  );
  cover.push(
    `<table class="cover-meta" style="width:60%;margin:26pt auto 0;font-size:10pt;">${metaRows.join("")}</table>`
  );
  cover.push("</div>");

  const commonErrors = renderCommonErrors(doc);
  const body = doc.groups.map((group) => renderGroup(group)).join("\n");
  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word">
<head>
<meta charset="utf-8">
<title>${escapeHtml(doc.title)}</title>
<style>${STYLE}</style>
</head>
<body>
${cover.join("\n")}
<br style="page-break-before: always">
${renderToc(doc)}
${commonErrors ? `<br style="page-break-before: always">\n${commonErrors}` : ""}
<br style="page-break-before: always">
${body}
</body>
</html>`;
}
