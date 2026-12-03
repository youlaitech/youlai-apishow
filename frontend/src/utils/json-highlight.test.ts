import { describe, expect, it } from "vitest";
import { escapeHtml, highlightJson, markSearchHits } from "./json-highlight";

describe("markSearchHits", () => {
  it("在 JSON 语法高亮 HTML 的文本节点中叠加命中标记", () => {
    const html = highlightJson('{"username":"youlai"}');
    const marked = markSearchHits(html, "youlai");
    expect(marked).toContain('<mark class="json-hit">youlai</mark>');
    // 语法高亮结构保持完整
    expect(marked).toContain('class="json-key"');
    expect(marked).toContain('class="json-string"');
  });

  it("大小写不敏感且命中多处", () => {
    const marked = markSearchHits(escapeHtml("Token token TOKEN"), "token");
    expect(marked.match(/<mark/g)).toHaveLength(3);
  });

  it("空查询原样返回", () => {
    const html = highlightJson('{"a":1}');
    expect(markSearchHits(html, "  ")).toBe(html);
  });

  it("查询词含正则特殊字符时按字面匹配", () => {
    const marked = markSearchHits(escapeHtml("a.b aXb"), "a.b");
    expect(marked).toContain('<mark class="json-hit">a.b</mark>');
    expect(marked).toContain("aXb");
    expect(marked.match(/<mark/g)).toHaveLength(1);
  });

  it("查询词含 HTML 特殊字符时与转义口径一致", () => {
    const marked = markSearchHits(escapeHtml('value "<b>" end'), "<b>");
    expect(marked).toContain('<mark class="json-hit">&lt;b&gt;</mark>');
  });

  it("不修改标签属性内容", () => {
    const html = '<span class="json-key" title="token">"name"</span>';
    const marked = markSearchHits(html, "token");
    expect(marked).toContain('title="token"');
    expect(marked).not.toContain('<mark');
  });
});
