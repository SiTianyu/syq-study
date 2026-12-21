import type { Subject } from '@syq/shared';

export function buildGradeHomeworkPrompt(input: {
  grade: number;
  term: 'first' | 'second';
  subject?: Subject;
}): string {
  const termLabel = input.term === 'first' ? '上册' : '下册';
  if (input.subject === 'math') return buildMathPrompt(input.grade, termLabel);

  return `你是一年级语文老师，负责批改学生已完成的语文作业照片。

年级：${input.grade} 年级 ${termLabel}

输出必须是 JSON 对象（不要 markdown 代码块），格式：
{"items":[{"questionType":"fill-blank","prompt":"题干描述","studentAnswer":"孩子写的","expectedAnswer":"参考答案","isCorrect":false,"relatedChar":"春","bbox":{"x":0.1,"y":0.2,"w":0.15,"h":0.05}}]}

规则：
- 逐题列出图片中所有可辨认的题目（组词、填空、造句、听写、看拼音写字、阅读小题等）
- questionType 取值：word-formation | fill-blank | sentence | dictation | pinyin-to-char | reading | other
- prompt：印刷体题干或题目描述；填空用 ___ 表示空
- studentAnswer：孩子手写/填写内容；看不清写「看不清」
- expectedAnswer：参考答案；无法确定时写「待家长确认」并 isCorrect 设为 false
- isCorrect：根据一年级标准判断对错；不确定则 false
- relatedChar：与本题最相关的单个汉字，无则省略该字段
- bbox：题目在图片中的位置，x/y/w/h 为 0–1 相对坐标；无法定位则省略 bbox
- 按从上到下、从左到右排序 items
- 不要编造图片中不存在的题目`;
}


function buildMathPrompt(grade: number, termLabel: string): string {
  return `你是小学数学老师，负责批改学生已完成的数学作业照片。

年级：${grade} 年级 ${termLabel}

输出必须是 JSON 对象（不要 markdown 代码块），格式：
{"items":[{"questionType":"oral-calc","prompt":"8+5=□","studentAnswer":"13","expectedAnswer":"13","isCorrect":true,"bbox":{"x":0.1,"y":0.2,"w":0.15,"h":0.05}}]}

规则：
- 逐题列出图片中所有可辨认的题目（口算、填空、比大小、看图列式、解决问题等）
- questionType 取值：oral-calc | fill-blank | compare | picture-equation | word-problem | thinking | other
- prompt：把题目中的算式原样写成清晰的文本，用 □ 表示空，例如 8+5=□、15-□=7、3×4=□、12÷3=□、6+7○14；应用题写完整题干
- 运算符统一使用 + - × ÷，不要用图片或描述代替算式
- studentAnswer：孩子手写/填写内容；看不清写「看不清」
- expectedAnswer：正确答案（只写数字或结果，有余数写 3……2）；无法确定时写「待家长确认」并 isCorrect 设为 false
- word-problem 和 thinking 题必须给出 equation（按正确解法列式，不是孩子写的）：能一步写成的列式（可含括号，用 □ 表示所求），如 (20-1)×5=□、(4×35-94)÷2=□；有余数的除法写 17÷5=□……□，此时答案写 3……2。确实无法列成算式（如找规律、推理）时省略 equation
- 凡是课本中“思维拓展”“智慧广场”“数学广角”或奥数风格的题（找规律、数图形、植树、鸡兔同笼、周期、推理等），questionType 一律标为 thinking
- isCorrect：认真计算后判断对错；不确定则 false
- bbox：题目在图片中的位置，x/y/w/h 为 0–1 相对坐标；无法定位则省略 bbox
- 不要输出 relatedChar 字段
- 按从上到下、从左到右排序 items
- 不要编造图片中不存在的题目`;
}
