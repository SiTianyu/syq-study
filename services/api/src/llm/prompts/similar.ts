import type { KnowledgePoint, Subject, WrongRecord } from '@syq/shared';

export interface SimilarPromptInput {
  grade: number;
  term: 'first' | 'second';
  subject: Subject;
  wrongRecord: Pick<WrongRecord, 'questionType' | 'prompt' | 'givenAnswer' | 'expectedAnswer'>;
  knowledgePoint: Pick<KnowledgePoint, 'name' | 'description'> & { id?: string };
  count: number;
}

const OUTPUT_RULES = `输出必须是 JSON 对象（不要 markdown 代码块）：
{"questions":[{"questionType":"...","prompt":"题干","expectedAnswer":"答案","difficulty":2}]}
数学的应用题和思维拓展题还要带上 "equation"（见下方数学规则）。`;

export function buildSimilarPrompt(input: SimilarPromptInput): string {
  const termLabel = input.term === 'first' ? '上册' : '下册';
  const { wrongRecord: w, knowledgePoint: kp } = input;
  const isThinking = w.questionType === 'thinking' || kp.id?.includes('.thinking') === true;
  const subjectBlock = input.subject === 'math' ? mathRules(isThinking) : chineseRules();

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

function mathRules(isThinking: boolean): string {
  const base = `- 题型 questionType 取值：oral-calc | fill-blank | compare | word-problem | thinking
- 算式题的 prompt 写成清晰文本，用 □ 表示空，如 8+5=□、15-□=7；运算符统一使用 + - × ÷
- expectedAnswer 只写数字或结果；有余数写 3……2
- word-problem 和 thinking 题必须给出 equation：能一步写成的列式（可含括号，用 □ 表示所求），如 (20-1)×5=□；有余数写 17÷5=□……□；无法列成算式时省略 equation`;
  if (!isThinking) return base;
  return `${base}
- 这是思维拓展题：变式题只换数字或情境，必须保持与原题同一种数学模型（例如植树问题仍然是两端都种、鸡兔同笼仍然是两种对象的头数和脚数），questionType 用 thinking
- 难度不要升级：difficulty 都取 1 或 2，不要引入新的解法或多一步的条件`;
}

function chineseRules(): string {
  return `- 题型 questionType 取值：word-formation | fill-blank | pinyin-to-char | sentence | other
- 填空用 ___ 表示空；看拼音写字题把拼音写在题干里
- expectedAnswer 写标准答案；有多种合理答案时只写最常见的一种，并选择答案唯一的题`;
}
