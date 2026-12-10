import type { ExportApi, ExportDocument, ExportField, ExportGroup } from "./export-model";
import { t } from "@/lang";

function cell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n+/g, " ").trim() || "-";
}

function fieldTable(fields: ExportField[], withExample = false): string[] {
  if (!fields.length) return [];
  const showExample = withExample && fields.some((f) => f.example);
  const head = showExample
    ? `| ${t("doc.field")} | ${t("doc.type")} | ${t("common.required")} | ${t("doc.description")} | ${t("common.example")} |`
    : `| ${t("doc.field")} | ${t("doc.type")} | ${t("common.required")} | ${t("doc.description")} |`;
  const split = showExample ? "| --- | --- | --- | --- | --- |" : "| --- | --- | --- | --- |";
  const rows = fields.map((f) => {
    const base = `| \`${cell(f.name)}\` | ${cell(f.type)} | ${f.required ? t("doc.yes") : t("doc.no")} | ${cell(f.description)}`;
    return showExample ? `${base} | ${cell(f.example)} |` : `${base} |`;
  });
  return [head, split, ...rows, ""];
}

function codeBlock(code: string, lang = "json"): string[] {
  if (!code) return [];
  return ["```" + lang, code, "```", ""];
}

function renderApi(api: ExportApi, level: string): string[] {
  const lines: string[] = [];
  const title = api.deprecated ? t("doc.deprecatedTitle", { summary: api.summary }) : api.summary;
  lines.push(`${level} ${title}`, "");
  lines.push(`\`${api.method} ${api.path}\``, "");
  lines.push(t("doc.fullUrl", { url: api.url }), "");
  if (api.description) lines.push(api.description, "");

  for (const group of api.params) {
    lines.push(`**${group.title}**`, "");
    lines.push(...fieldTable(group.fields, true));
    lines.push("");
  }

  if (api.body) {
    lines.push(`**${t("doc.requestBody")}**`, "");
    lines.push(t("doc.contentType", { type: `\`${api.body.contentType}\`` }), "");
    lines.push(...fieldTable(api.body.fields, true));
    if (api.body.example) {
      lines.push(t("ep.requestExample"), "");
      lines.push(...codeBlock(api.body.example));
    }
  }

  if (api.responses.length) {
    lines.push(`**${t("doc.response")}**`, "");
    if (api.responses.length === 1) {
      const resp = api.responses[0];
      lines.push(`\`${resp.code}\` ${cell(resp.description)}`, "");
      lines.push(...fieldTable(resp.fields, true));
      if (resp.example) lines.push(...codeBlock(resp.example));
    } else {
      lines.push(`| ${t("doc.statusCode")} | ${t("doc.description")} |`, "| --- | --- |");
      for (const resp of api.responses) {
        lines.push(`| ${cell(resp.code)} | ${cell(resp.description)} |`);
      }
      lines.push("");
      for (const resp of api.responses) {
        if (!resp.fields.length && !resp.example) continue;
        lines.push(`**${t("doc.codeResponse", { code: resp.code })}**`, "");
        lines.push(...fieldTable(resp.fields, true));
        if (resp.example) lines.push(...codeBlock(resp.example));
      }
    }
  }
  if (api.errors.length) {
    lines.push(t("doc.otherResponses", { codes: api.errors.map((e) => e.code).join(" / ") }), "");
  }
  return lines;
}

function renderGroup(group: ExportGroup): string[] {
  const lines: string[] = [];
  const heading = group.index ? `${group.index} ${group.name}` : group.name;
  lines.push(`## ${heading}`, "");
  if (group.description) lines.push(group.description, "");
  for (const section of group.sections) {
    if (section.title) lines.push(`### ${section.title}`, "");
    const apiLevel = section.title ? "####" : "###";
    for (const api of section.apis) {
      lines.push(...renderApi(api, apiLevel), "");
    }
  }
  return lines;
}

function renderToc(doc: ExportDocument): string[] {
  const lines = [`## ${t("doc.toc")}`, ""];
  for (const group of doc.groups) {
    lines.push(`- ${group.index ? `${group.index} ` : ""}${group.name}`);
    for (const section of group.sections) {
      if (section.title) lines.push(`  - ${section.title}`);
      for (const api of section.apis) {
        lines.push(`    - ${t("doc.tocEntry", { summary: api.summary, method: api.method, path: api.path })}`);
      }
    }
  }
  lines.push("");
  return lines;
}

function renderCommonErrors(doc: ExportDocument): string[] {
  if (!doc.commonErrors.codes.length) return [];
  const lines = [`## ${t("doc.commonErrors")}`, "", t("doc.commonErrorsTip"), ""];
  lines.push(`| ${t("doc.statusCode")} | ${t("doc.description")} |`, "| --- | --- |");
  for (const item of doc.commonErrors.codes) {
    lines.push(`| ${cell(item.code)} | ${cell(item.description)} |`);
  }
  lines.push("");
  lines.push(...fieldTable(doc.commonErrors.fields, true));
  return lines;
}

/**
 * 生成 Markdown 文档
 *
 * @param doc 导出的文档模型
 */
export function renderMarkdown(doc: ExportDocument): string {
  const lines: string[] = [];
  lines.push(`# ${doc.title}`, "");
  const meta: string[] = [];
  if (doc.version) meta.push(t("doc.version", { version: doc.version }));
  if (doc.baseUrl) meta.push(t("doc.baseUrl", { url: doc.baseUrl }));
  meta.push(t("doc.generatedAt", { time: doc.generatedAt }));
  meta.push(t("doc.apiCount", { count: doc.apiCount }));
  lines.push(`> ${meta.join(" · ")}`, "");
  lines.push(...renderToc(doc));
  lines.push(...renderCommonErrors(doc));
  for (const group of doc.groups) {
    lines.push(...renderGroup(group), "");
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}
