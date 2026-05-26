import { formatFewShotJson, sampleSeedChars } from './shared.js';

export function buildExtractWordListPrompt(input: {
  grade: number;
  term: 'first' | 'second';
}): string {
  const termLabel = input.term === 'first' ? '上册' : '下册';
  const samples = sampleSeedChars(input.grade, input.term, 6);

  return `你是一年级语文老师，负责从课本/作业图片中提取生字和词组。

年级：${input.grade} 年级 ${termLabel}

输出必须是 JSON 对象，格式严格如下（不要 markdown 代码块）：
{"entries":[{"char":"单字","pinyin":"带声调拼音如 tiān","words":["词1","词2"]}]}

规则：
- char 必须是单个汉字
- pinyin 使用声调符号（如 chī、jǐng），不要数字声调
- words 是该字常见的 2-4 字词组，用教材用语
- 只提取图片中清晰可见的字词，不要编造
- 忽略页码、插图说明、非课文文字

示例输出：
${formatFewShotJson(samples)}`;
}
