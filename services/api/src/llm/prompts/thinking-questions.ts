import type { ThinkingQuestionsInput } from '../types.js';

// Spelled out only when asked for: every line here is paid for on every call.
const QUANTITY_TOPICS = /和差|和倍|差倍/;
const QUANTITY_LEVELS = `
和差、和倍、差倍按下面分级：
1：直接给出和、差、倍数中的两项，问两个数各是多少。
2：和或差是藏着的，要先求出来，如“甲给乙a个后两人一样多”（差是2a）、“大数减a等于小数加b”（差是a+b）、长方形周长（长宽之和是周长一半）。
3：给了之后仍多或仍少、两个量同时变化，或三个量。`;

export function buildThinkingQuestionsPrompt(input: ThinkingQuestionsInput): { system: string; user: string } {
  const { grade, requests } = input;
  const maxNumber = Math.min(...requests.map((r) => r.maxNumber));
  const quantity = requests.some((r) => QUANTITY_TOPICS.test(r.topic.name)) ? QUANTITY_LEVELS : '';

  const system = `你是小学数学思维题老师，给${grade}年级出题，打印后孩子在纸上做。
只输出 JSON 对象：{"questions":[{"request":1,"prompt":"题干","solution":"思路→列式→验算","equation":"(80+20)÷2=□","expectedAnswer":"50张"}]}
request 填题目对应的需求编号。
级别按题目结构区分，不能只把数字变大：
1基础：条件直接给出，套一次基本关系。
2提高：关键条件是藏着的，要先推出它，再套基本关系。
3挑战：再多一层，如前后两次变化、三个对象或倒推。${quantity}
要求：
- 只靠文字就能解，不用图表；条件完整，答案唯一
- 题干数字不超过${maxNumber}（需求里另有说明的除外），用词适合${grade}年级
- 各题情境和解法不重复
- solution 简短：思路→列式→验算（代回题目条件）
- 答案含数字时必须给 equation：只用整数和 + - × ÷ ( )，以 =□ 结尾，计算结果就是答案里的数
- 问两个数时 expectedAnswer 写成“大数50，小数30”，equation 算出其中一个
- 答案不含数字时省略 equation`;

  const lines = requests.map((r, i) => {
    const notes = [
      r.maxNumber > maxNumber ? `数字可到${r.maxNumber}` : '',
      r.avoid ? `不要和这道雷同：${r.avoid}` : '',
      r.rejected?.length ? `上次被退回：${r.rejected.join('；')}` : '',
    ].filter(Boolean);
    const tail = notes.length > 0 ? `｜${notes.join('｜')}` : '';
    return `${i + 1}. ${r.topic.name}（${r.topic.description}）｜级别${r.difficulty}｜${r.count}道${tail}`;
  });
  return { system, user: `按需求出题，返回 JSON：\n${lines.join('\n')}` };
}

/** A guard against runaway output, set well above what the requested questions need. */
export function thinkingMaxTokens(input: ThinkingQuestionsInput): number {
  return 500 + 500 * input.requests.reduce((sum, r) => sum + r.count, 0);
}
