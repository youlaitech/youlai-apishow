import { parseEnumValues, isEnumFieldName, toEnumValue } from "./enum-description";

/**
 * 数据生成器分类，按 Apifox 的示例值类型组织
 */
export interface MockCategory {
  /** 分类标识，同时作为展开状态的键 */
  name: string;
  nameKey: string;
  type: string;
  items: MockValueItem[];
}

/**
 * 数据生成器的单个生成项
 */
export interface MockValueItem {
  /** 生成项标识，字段名与说明的语义映射按它查找 */
  label: string;
  labelKey: string;
  generate: () => string;
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pick<T>(items: T[]): T {
  return items[randomInt(0, items.length - 1)];
}

function digits(length: number): string {
  return Array.from({ length }, () => randomInt(0, 9)).join("");
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

const firstNames = ["张", "王", "李", "赵", "刘", "陈", "杨", "黄", "周", "吴"];
const lastNames = ["伟", "芳", "娜", "敏", "静", "磊", "洋", "艳", "勇", "军"];
const words = ["hello", "world", "example", "test", "demo", "sample", "value", "data"];
const sentences = [
  "The quick brown fox jumps over the lazy dog.",
  "This is a sample sentence for testing.",
  "Lorem ipsum dolor sit amet consectetur.",
];
const cities = ["北京", "上海", "广州", "深圳", "杭州", "成都", "武汉", "南京"];

function genPhone(): string {
  return `1${pick(["3", "5", "7", "8", "9"])}${digits(9)}`;
}

function genEmail(): string {
  return `${pick(words)}${randomInt(1, 999)}@${pick(["example.com", "test.com", "mail.com"])}`;
}

function genUrl(): string {
  return `https://${pick(words)}.example.com/api/v1`;
}

function genName(): string {
  return `${pick(firstNames)}${pick(lastNames)}`;
}

function genDateTime(): string {
  return `${new Date().getFullYear()}-${pad(randomInt(1, 12))}-${pad(randomInt(1, 28))} ${pad(randomInt(0, 23))}:${pad(randomInt(0, 59))}:${pad(randomInt(0, 59))}`;
}

function genInt(): string {
  return String(randomInt(1, 1000));
}

function genTimestampMs(): string {
  return String(Date.now());
}

/**
 * 数据生成器分类与生成项
 */
export const mockCategories: MockCategory[] = [
  {
    name: "常用",
    nameKey: "mock.cat.common",
    type: "★",
    items: [
      { label: "手机号", labelKey: "mock.item.phone", generate: genPhone },
      { label: "邮箱", labelKey: "mock.item.email", generate: genEmail },
      { label: "整数", labelKey: "mock.item.integer", generate: genInt },
      { label: "姓名", labelKey: "mock.item.name", generate: genName },
      { label: "日期时间", labelKey: "mock.item.datetime", generate: genDateTime },
      { label: "URL", labelKey: "mock.item.url", generate: genUrl },
      { label: "时间戳（毫秒）", labelKey: "mock.item.timestampMs", generate: genTimestampMs },
      { label: "true", labelKey: "mock.item.true", generate: () => "true" },
    ],
  },
  {
    name: "网络",
    nameKey: "mock.cat.internet",
    type: "Internet",
    items: [
      { label: "手机号", labelKey: "mock.item.phone", generate: genPhone },
      { label: "邮箱", labelKey: "mock.item.email", generate: genEmail },
      { label: "用户名", labelKey: "mock.item.username", generate: () => `${pick(words)}_${digits(3)}` },
      { label: "密码", labelKey: "mock.item.password", generate: () => `${pick(words)}@${digits(4)}` },
      {
        label: "IPv4",
        labelKey: "mock.item.ipv4",
        generate: () => `${randomInt(1, 223)}.${randomInt(0, 255)}.${randomInt(0, 255)}.${randomInt(1, 254)}`,
      },
      { label: "URL", labelKey: "mock.item.url", generate: genUrl },
    ],
  },
  {
    name: "数字",
    nameKey: "mock.cat.number",
    type: "Number",
    items: [
      { label: "整数", labelKey: "mock.item.integer", generate: genInt },
      { label: "小数", labelKey: "mock.item.decimal", generate: () => `${randomInt(1, 999)}.${digits(2)}` },
      { label: "负数", labelKey: "mock.item.negative", generate: () => String(-randomInt(1, 1000)) },
      { label: "时间戳（秒）", labelKey: "mock.item.timestamp", generate: () => String(Math.floor(Date.now() / 1000)) },
      { label: "时间戳（毫秒）", labelKey: "mock.item.timestampMs", generate: genTimestampMs },
    ],
  },
  {
    name: "个人资料",
    nameKey: "mock.cat.person",
    type: "Person",
    items: [
      { label: "姓名", labelKey: "mock.item.name", generate: genName },
      { label: "性别", labelKey: "mock.item.gender", generate: () => pick(["男", "女"]) },
      {
        label: "身份证号",
        labelKey: "mock.item.idCard",
        generate: () => `1101011990${pad(randomInt(1, 12))}${pad(randomInt(1, 28))}${digits(4)}`,
      },
      { label: "年龄", labelKey: "mock.item.age", generate: () => String(randomInt(18, 65)) },
    ],
  },
  {
    name: "字符串/UUID等",
    nameKey: "mock.cat.string",
    type: "String",
    items: [
      {
        label: "UUID",
        labelKey: "mock.item.uuid",
        generate: () =>
          "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
            const r = randomInt(0, 15);
            return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
          }),
      },
      {
        label: "随机字符串",
        labelKey: "mock.item.randomString",
        generate: () => Array.from({ length: 10 }, () => pick("abcdefghijklmnopqrstuvwxyz".split(""))).join(""),
      },
      { label: "固定长度字符串", labelKey: "mock.item.fixedString", generate: () => digits(8) },
    ],
  },
  {
    name: "单词/句子/段落等",
    nameKey: "mock.cat.words",
    type: "String",
    items: [
      { label: "单词", labelKey: "mock.item.word", generate: () => pick(words) },
      { label: "句子", labelKey: "mock.item.sentence", generate: () => pick(sentences) },
      {
        label: "段落",
        labelKey: "mock.item.paragraph",
        generate: () => `${pick(sentences)} ${pick(sentences)} ${pick(sentences)}`,
      },
      {
        label: "中文短语",
        labelKey: "mock.item.chinesePhrase",
        generate: () => pick(["测试数据", "示例内容", "接口文档", "在线调试"]),
      },
    ],
  },
  {
    name: "日期时间",
    nameKey: "mock.cat.datetime",
    type: "Date",
    items: [
      {
        label: "日期",
        labelKey: "mock.item.date",
        generate: () => `${randomInt(2020, 2026)}-${pad(randomInt(1, 12))}-${pad(randomInt(1, 28))}`,
      },
      { label: "日期时间", labelKey: "mock.item.datetime", generate: genDateTime },
      { label: "当前时间", labelKey: "mock.item.currentTime", generate: () => new Date().toISOString() },
    ],
  },
  {
    name: "图像相关",
    nameKey: "mock.cat.image",
    type: "Image",
    items: [
      {
        label: "图片地址",
        labelKey: "mock.item.imageUrl",
        generate: () => `https://picsum.photos/${pick([200, 400, 800])}/${pick([200, 400, 600])}`,
      },
      {
        label: "头像地址",
        labelKey: "mock.item.avatarUrl",
        generate: () => `https://api.dicebear.com/7.x/avataaars/svg?seed=${digits(6)}`,
      },
    ],
  },
  {
    name: "地址/经纬度",
    nameKey: "mock.cat.location",
    type: "Location",
    items: [
      { label: "城市", labelKey: "mock.item.city", generate: () => pick(cities) },
      {
        label: "地址",
        labelKey: "mock.item.address",
        generate: () =>
          `${pick(cities)}市${pick(["朝阳", "海淀", "浦东", "天河"])}区${pick(words)}路${randomInt(1, 999)}号`,
      },
      {
        label: "经度",
        labelKey: "mock.item.longitude",
        generate: () => `${(randomInt(7300, 13500) / 100).toFixed(4)}`,
      },
      { label: "纬度", labelKey: "mock.item.latitude", generate: () => `${(randomInt(1800, 5300) / 100).toFixed(4)}` },
    ],
  },
];

/**
 * 按标签查找生成项
 */
export function findMockValue(label: string): MockValueItem | undefined {
  return mockCategories.flatMap((category) => category.items).find((item) => item.label === label);
}

// 字段名语义到生成项的映射，优先按字段名匹配，否则按 Schema 类型给通用值
const fieldGenerators: Record<string, string> = {
  mobile: "手机号",
  phone: "手机号",
  telephone: "手机号",
  email: "邮箱",
  nickname: "姓名",
  realname: "姓名",
  username: "用户名",
  account: "用户名",
  password: "密码",
  avatar: "图片地址",
  image: "图片地址",
  photo: "图片地址",
  url: "URL",
  link: "URL",
  ip: "IPv4",
  uuid: "UUID",
  idcard: "身份证号",
  age: "年龄",
  city: "城市",
  address: "地址",
  longitude: "经度",
  latitude: "纬度",
  date: "日期",
  time: "日期时间",
  datetime: "日期时间",
  createtime: "日期时间",
  updatetime: "日期时间",
  timestamp: "时间戳（毫秒）",
  total: "整数",
  page: "整数",
  size: "整数",
  pagenum: "整数",
  pagesize: "整数",
};

/**
 * 按字段名推断生成标签，无匹配返回 undefined
 */
export function inferMockLabel(fieldName: string): string | undefined {
  const key = fieldName.toLowerCase().replace(/[-_]/g, "");
  if (fieldGenerators[key]) return fieldGenerators[key];
  if (key.endsWith("id") || key.endsWith("ids")) return "整数";
  return undefined;
}

// 字段说明中的语义关键词，按顺序匹配具体类型，如「关键字(用户名/昵称/手机号)」
const descriptionKeywords: Array<[RegExp, string]> = [
  [/手机号|手机号码|电话/, "手机号"],
  [/邮箱|邮件/, "邮箱"],
  [/身份证/, "身份证号"],
  [/昵称/, "姓名"],
  [/姓名|真实姓名/, "姓名"],
  [/用户名|账号/, "用户名"],
  [/头像|图片/, "图片地址"],
  [/地址/, "地址"],
  [/日期|时间/, "日期时间"],
];

/**
 * 按字段说明中的语义关键词推断生成标签，多个候选时随机选一个
 */
function inferLabelFromDescription(description: string | undefined): string | undefined {
  if (!description) return undefined;
  const labels = [
    ...new Set(descriptionKeywords.filter(([pattern]) => pattern.test(description)).map(([, label]) => label)),
  ];
  return labels.length ? pick(labels) : undefined;
}

/**
 * 按字段名、Schema 类型与字段说明生成带正确 JSON 类型的示例值
 */
export function generateRealisticValue(fieldName: string, type: string, description?: string): unknown {
  const enumValues = parseEnumValues(description);
  if (enumValues.length) return toEnumValue(pick(enumValues));

  // 字段名无明确语义时，从说明关键词推断，如 keywords=关键字(用户名/昵称/手机号)
  let label = inferMockLabel(fieldName);
  if (!label && type.startsWith("string")) label = inferLabelFromDescription(description);
  if (type.startsWith("integer") || type.startsWith("number")) {
    // status/state/gender 等枚举字段给 0/1，兼容 integer(int32) 这类带格式的类型
    if (isEnumFieldName(fieldName)) return randomInt(0, 1);
    const numeric = ["整数", "时间戳（秒）", "时间戳（毫秒）", "年龄"];
    if (label && numeric.includes(label)) {
      const item = findMockValue(label);
      if (item) return Number(item.generate());
    }
    return randomInt(1, 1000);
  }
  if (type.startsWith("boolean")) return true;
  const item = label ? findMockValue(label) : undefined;
  return item ? item.generate() : pick(words);
}
