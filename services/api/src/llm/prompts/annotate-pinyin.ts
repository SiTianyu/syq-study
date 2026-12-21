export interface AnnotatePinyinPromptChar {
  char: string;
  words: string[];
}

/**
 * Build the prompt for filling pinyin onto a batch of 生字 that already have
 * their textbook 组词.
 *
 * The 组词 are the whole point of sending them: 多音字 only have a single correct
 * reading *in context*, so 「乐」paired with 「快乐」must come back `lè`, not the
 * dictionary-first `yuè`. We also ask the model to self-declare 多音字 and their
 * other readings, so build-grade2.ts can print a short human review list rather
 * than pretending the output is authoritative.
 */
export function buildAnnotatePinyinPrompt(input: {
  grade: number;
  term: 'first' | 'second';
  chars: AnnotatePinyinPromptChar[];
}): string {
  const termLabel = input.term === 'first' ? '上册' : '下册';
  const list = input.chars
    .map((c) => `${c.char}\t${c.words.slice(0, 3).join('、')}`)
    .join('\n');

  return `你是小学语文教研老师，正在为人教版（统编版）${input.grade}年级${termLabel}生字表标注拼音。

下面是「生字 + 课本组词」列表（用制表符分隔）：
${list}

输出必须是 JSON 对象（不要 markdown 代码块），格式：
{"entries":[{"char":"乐","pinyin":"lè","polyphonic":true,"alternatives":["yuè"]}]}

规则：
- 必须为列表中**每一个**生字输出一条记录，顺序与输入一致，不要遗漏也不要新增
- pinyin 用**带声调符号**的形式（如 tiān、nǐ、lè），不要用数字声调（tian1），不要加空格
- 轻声不标调号（如 de、le、zi）
- **多音字按所给组词的读音标注**：例如「乐」配「快乐」应为 lè；「都」配「首都」应为 dū
- polyphonic：该字在小学阶段有多个常用读音时为 true，否则可省略或为 false
- alternatives：该字的其他常用读音（带声调），没有则省略该字段
- 只输出拼音，不要解释、不要注释、不要改动生字本身`;
}
