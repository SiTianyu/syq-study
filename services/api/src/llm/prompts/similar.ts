import type { KnowledgePoint, Subject, WrongRecord } from '@syq/shared';

export interface SimilarPromptInput {
  grade: number;
  term: 'first' | 'second';
  subject: Subject;
  wrongRecord: Pick<WrongRecord, 'questionType' | 'prompt' | 'givenAnswer' | 'expectedAnswer'>;
  knowledgePoint: Pick<KnowledgePoint, 'name' | 'description'>;
  count: number;
}

const OUTPUT_RULES = `输出必须是 JSON 对象（不要 markdown 代码块）：
{"questions":[{"questionType":"...","prompt":"题干","expectedAnswer":"答案","difficulty":2}]}`;

export function buildSimilarPrompt(input: SimilarPromptInput): string {
  const termLabel = input.term === 'first' ? '上册' : '下册';
  const { wrongRecord: w, knowledgePoint: kp } = input;
  const subjectBlock = input.subject === 'math' ? mathRules() : chineseRules();

  return `你是${input.subject === 'math' ? '小学数学' : '小学语文'}老师，要为一道错题出 ${input.count} 道变式题，用来检验孩子是否真正掌握了同一个知识点。

年级：${input.grade} 年级 ${termLabel}
知识点：${kp.name}${kp.description ? `（${kp.description}）` : ''}

原题：
- 题型：${w.questionType}
- 题干：${w.prompt}
- 孩子的答案：${w.givenAnswer || '（未记录）'}
- 参考答案：${w.expectedAnswer || '（未记录）'}

${OUTPUT_RULES}

规则：
- 恰好 ${input.count} 道，彼此不重复，也不要与原题相同
- 考查同一个知识点，换数字/换字词/换情境，不要只改一个数字
- difficulty：1=比原题简单，2=与原题相当，3=比原题略难；至少一道为 1 或 2
- expectedAnswer 必须是唯一确定的正确答案，不要写解析
- 不要超出${input.grade}年级${termLabel}的学习范围
${subjectBlock}`;
}

function mathRules(): string {
  return `- 题型 questionType 取值：oral-calc | fill-blank | compare | word-problem
- 算式题的 prompt 写成清晰文本，用 □ 表示空，如 8+5=□、15-□=7；运算符统一使用 + - × ÷
- expectedAnswer 只写数字或结果`;
}

function chineseRules(): string {
  return `- 题型 questionType 取值：word-formation | fill-blank | pinyin-to-char | sentence | other
- 填空用 ___ 表示空；看拼音写字题把拼音写在题干里
- expectedAnswer 写标准答案；有多种合理答案时只写最常见的一种，并选择答案唯一的题`;
}
