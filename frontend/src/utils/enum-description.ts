/**
 * 从字段说明解析枚举候选值，如「用户状态(1:正常;0:禁用)」得到 ["1", "0"]
 */

// 仅用冒号/等号作分隔符，避免日期 2024-01-01 被误判为枚举
const ENUM_PART = /(^|[;,；，(\s])(-?\d+(?:\.\d+)?|true|false)\s*[:：=＝]\s*(?!\d)[^,;；，、)]+/gi;
// 按完整字段名匹配枚举语义，避免 typeId、statusCode 等被误判
const STATUS_NAMES = /^(status|state|gender|sex|flag|mode|level)$/i;

/**
 * 从 description 中提取枚举值列表
 */
export function parseEnumValues(description: string | undefined): string[] {
  if (!description) return [];
  const values: string[] = [];
  for (const match of description.matchAll(ENUM_PART)) {
    const value = match[2];
    if (!values.includes(value)) values.push(value);
  }
  return values;
}

/**
 * 判断字段名是否表达枚举语义
 */
export function isEnumFieldName(fieldName: string): boolean {
  return STATUS_NAMES.test(fieldName);
}

/**
 * 将枚举文本转为对应 JSON 类型的值
 */
export function toEnumValue(text: string): unknown {
  if (/^true$/i.test(text)) return true;
  if (/^false$/i.test(text)) return false;
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  return text;
}
