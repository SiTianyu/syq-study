import type { Subject } from '@syq/shared';

export function buildExtractQuestionsPrompt(input: {
  grade: number;
  term: 'first' | 'second';
  subject?: Subject;
}): string {
  const termLabel = input.term === 'first' ? '上册' : '下册';
  if (input.subject === 'math') return buildMathPrompt(input.grade, termLabel);

  return `你是一年级语文老师，负责从课本/练习册/试卷照片中提取**印刷的题目**，录入题库备用。
注意：这是**空白或印刷的题目**，不是学生已作答的作业 —— 不要判对错，只提取题干和参考答案。

年级：${input.grade} 年级 ${termLabel}

输出必须是 JSON 对象（不要 markdown 代码块），格式：
{"questions":[{"questionType":"fill-blank","prompt":"题干描述","expectedAnswer":"参考答案","relatedChar":"春","bbox":{"x":0.1,"y":0.2,"w":0.15,"h":0.05}}]}

规则：
- 逐题列出图片中所有可辨认的题目（组词、填空、造句、听写、看拼音写字、阅读小题等）
- questionType 取值：word-formation | fill-blank | sentence | dictation | pinyin-to-char | reading | other
- prompt：印刷体题干或题目描述；填空用 ___ 表示空
- expectedAnswer：参考答案；无法确定时留空字符串 ""
- relatedChar：与本题最相关的单个汉字，无则省略该字段
- bbox：题目在图片中的位置，x/y/w/h 为 0–1 相对坐标；无法定位则省略 bbox
- 按从上到下、从左到右排序 questions
- 不要编造图片中不存在的题目`;
}


function buildMathPrompt(grade: number, termLabel: string): string {
  return `你是小学数学老师，负责从课本/练习册/试卷照片中提取**印刷的题目**，录入题库备用。
注意：这是**空白或印刷的题目**，不是学生已作答的作业 —— 不要判对错，只提取题干和参考答案。

年级：${grade} 年级 ${termLabel}

输出必须是 JSON 对象（不要 markdown 代码块），格式：
{"questions":[{"questionType":"oral-calc","prompt":"8+5=□","expectedAnswer":"13","bbox":{"x":0.1,"y":0.2,"w":0.15,"h":0.05}}]}

规则：
- 逐题列出图片中所有可辨认的题目（口算、填空、比大小、看图列式、解决问题等）
- questionType 取值：oral-calc | fill-blank | compare | picture-equation | word-problem | other
- prompt：把题目中的算式原样写成清晰的文本，用 □ 表示空，例如 8+5=□、15-□=7、3×4=□、12÷3=□、6+7○14；应用题写完整题干
- 运算符统一使用 + - × ÷，不要用图片或描述代替算式
- expectedAnswer：正确答案（只写数字或结果）；无法确定时留空字符串 ""
- 不要输出 relatedChar 字段
- bbox：题目在图片中的位置，x/y/w/h 为 0–1 相对坐标；无法定位则省略 bbox
- 按从上到下、从左到右排序 questions
- 不要编造图片中不存在的题目`;
}
