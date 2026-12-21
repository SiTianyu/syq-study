export interface QuotientRemainder {
  quotient: number;
  remainder: number;
}

export type ArithmeticCheck = {
  parsed: true;
  expected: number | QuotientRemainder;
  correct?: boolean;
};

/** "3……2" for a division with remainder, the plain number otherwise. */
export function formatExpected(expected: ArithmeticCheck['expected']): string {
  return typeof expected === 'number' ? String(expected) : `${expected.quotient}……${expected.remainder}`;
}

type Op = '+' | '-' | '*' | '/';
type Node =
  | { kind: 'num'; value: number }
  | { kind: 'blank' }
  | { kind: 'bin'; op: Op; left: Node; right: Node };

type Token = { t: 'num'; v: number } | { t: 'op'; v: Op } | { t: 'lp' } | { t: 'rp' } | { t: 'eq' } | { t: 'blank' };

const MAX_DIGITS = 9;

function normalize(raw: string): string {
  return (
    raw
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      // Empty brackets are a blank; must run before brackets are folded to ASCII.
      .replace(/[(（]\s*[)）]/g, '□')
      .replace(/[□▢☐]/g, '□')
      .replace(/[_＿]+/g, '□')
      .replace(/[＋]/g, '+')
      .replace(/[－−–—]/g, '-')
      .replace(/[×✕xX＊]/g, '*')
      .replace(/[÷／]/g, '/')
      .replace(/＝/g, '=')
      .replace(/（/g, '(')
      .replace(/）/g, ')')
      .replace(/\s+/g, '')
      // Every spelling of "remainder" becomes one marker, 'R'.
      .replace(/…+|⋯+|\.{3,}|。{2,}|余/g, 'R')
  );
}

function tokenize(s: string): Token[] | null {
  const out: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    if (/\d/.test(c)) {
      let j = i;
      while (j < s.length && /\d/.test(s[j]!)) j++;
      if (j - i > MAX_DIGITS) return null;
      // A decimal point is out of scope: refuse rather than misread 1.5 as 1 and 5.
      if (s[j] === '.' || s[j] === '。') return null;
      out.push({ t: 'num', v: Number(s.slice(i, j)) });
      i = j;
      continue;
    }
    if (c === '+' || c === '-' || c === '*' || c === '/') out.push({ t: 'op', v: c });
    else if (c === '(') out.push({ t: 'lp' });
    else if (c === ')') out.push({ t: 'rp' });
    else if (c === '=') out.push({ t: 'eq' });
    else if (c === '□') out.push({ t: 'blank' });
    else return null;
    i++;
  }
  return out;
}

class Parser {
  private pos = 0;
  constructor(private readonly tokens: Token[]) {}

  parseAll(): Node | null {
    const node = this.expr();
    return node && this.pos === this.tokens.length ? node : null;
  }

  private expr(): Node | null {
    let left = this.term();
    while (left) {
      const tok = this.tokens[this.pos];
      if (tok?.t !== 'op' || (tok.v !== '+' && tok.v !== '-')) break;
      this.pos++;
      const right = this.term();
      if (!right) return null;
      left = { kind: 'bin', op: tok.v, left, right };
    }
    return left;
  }

  private term(): Node | null {
    let left = this.atom();
    while (left) {
      const tok = this.tokens[this.pos];
      if (tok?.t !== 'op' || (tok.v !== '*' && tok.v !== '/')) break;
      this.pos++;
      const right = this.atom();
      if (!right) return null;
      left = { kind: 'bin', op: tok.v, left, right };
    }
    return left;
  }

  private atom(): Node | null {
    const tok = this.tokens[this.pos];
    if (!tok) return null;
    if (tok.t === 'num') {
      this.pos++;
      return { kind: 'num', value: tok.v };
    }
    if (tok.t === 'blank') {
      this.pos++;
      return { kind: 'blank' };
    }
    if (tok.t === 'lp') {
      this.pos++;
      const inner = this.expr();
      if (!inner || this.tokens[this.pos]?.t !== 'rp') return null;
      this.pos++;
      return inner;
    }
    return null;
  }
}

function countBlanks(n: Node): number {
  if (n.kind === 'blank') return 1;
  if (n.kind === 'num') return 0;
  return countBlanks(n.left) + countBlanks(n.right);
}

/** Exact integer evaluation of a blank-free tree; null on non-exact division or /0. */
function evaluate(n: Node): number | null {
  if (n.kind === 'num') return n.value;
  if (n.kind === 'blank') return null;
  const l = evaluate(n.left);
  const r = evaluate(n.right);
  if (l === null || r === null) return null;
  return apply(n.op, l, r);
}

function apply(op: Op, l: number, r: number): number | null {
  let v: number;
  switch (op) {
    case '+':
      v = l + r;
      break;
    case '-':
      v = l - r;
      break;
    case '*':
      v = l * r;
      break;
    case '/':
      if (r === 0 || l % r !== 0) return null;
      v = l / r;
      break;
  }
  return Number.isSafeInteger(v) ? v : null;
}

/** Find the value the single blank in `n` must take for `n` to equal `target`. */
function solveBlank(n: Node, target: number): number | null {
  if (n.kind === 'blank') return target;
  if (n.kind === 'num') return null;
  const blankLeft = countBlanks(n.left) === 1;
  const other = evaluate(blankLeft ? n.right : n.left);
  if (other === null) return null;
  let sub: number | null;
  switch (n.op) {
    case '+':
      sub = target - other;
      break;
    case '*':
      sub = other === 0 || target % other !== 0 ? null : target / other;
      break;
    case '-':
      sub = blankLeft ? target + other : other - target;
      break;
    case '/':
      if (blankLeft) sub = target * other;
      else sub = target === 0 || other % target !== 0 ? null : other / target;
      break;
  }
  if (sub === null || !Number.isSafeInteger(sub)) return null;
  return solveBlank(blankLeft ? n.left : n.right, sub);
}

function parseAnswer(raw: string): number | null {
  const s = normalize(raw);
  return /^\d{1,9}$/.test(s) ? Number(s) : null;
}

const REMAINDER_EQUATION = /^(\d{1,9})\/(\d{1,9})=(\d{1,9}|□)R(\d{1,9}|□)$/;
const REMAINDER_ANSWER = /^(\d{1,9})(?:R|,|，)(\d{1,9})$/;

/** `a÷b=□……□` — a is divided by b with a remainder; the one two-blank form we accept. */
function checkRemainder(normalized: string, answer: string | undefined): ArithmeticCheck | null {
  const m = REMAINDER_EQUATION.exec(normalized);
  if (!m) return null;
  const dividend = Number(m[1]);
  const divisor = Number(m[2]);
  if (divisor === 0) return null;
  const expected = { quotient: Math.floor(dividend / divisor), remainder: dividend % divisor };

  const matches = (q: number, r: number): boolean => q === expected.quotient && r === expected.remainder;

  if (answer !== undefined) {
    const a = REMAINDER_ANSWER.exec(normalize(answer).replace(/[,，]/g, ','));
    return { parsed: true, expected, ...(a ? { correct: matches(Number(a[1]), Number(a[2])) } : {}) };
  }
  // Written out in the prompt: the statement itself is what gets judged.
  if (m[3] === '□' || m[4] === '□') return { parsed: true, expected };
  return { parsed: true, expected, correct: matches(Number(m[3]), Number(m[4])) };
}

/**
 * Deterministic check for one-blank integer equations ("8+5=□", "15-□=7",
 * "3×4=12"). Returns null whenever the text is not fully understood — the
 * caller must then keep the LLM's verdict; this never guesses.
 *
 * `correct` is only set when `answer` is a plain non-negative integer.
 */
export function checkArithmetic(promptOrEquation: string, answer?: string): ArithmeticCheck | null {
  const normalized = normalize(promptOrEquation);
  if (normalized.includes('R')) return checkRemainder(normalized, answer);
  const tokens = tokenize(normalized);
  if (!tokens) return null;
  const eqAt = tokens.findIndex((t) => t.t === 'eq');
  if (eqAt === -1 || tokens.some((t, i) => t.t === 'eq' && i !== eqAt)) return null;

  // "8+5=" / "=13": an empty side is the implicit blank.
  const leftTokens = eqAt === 0 ? [{ t: 'blank' } as const] : tokens.slice(0, eqAt);
  const rightTokens =
    eqAt === tokens.length - 1 ? [{ t: 'blank' } as const] : tokens.slice(eqAt + 1);
  const left = new Parser(leftTokens).parseAll();
  const right = new Parser(rightTokens).parseAll();
  if (!left || !right) return null;

  const blanks = countBlanks(left) + countBlanks(right);
  if (blanks > 1) return null;

  const given = answer === undefined ? null : parseAnswer(answer);
  const withVerdict = (expected: number, correct: boolean | undefined): ArithmeticCheck => ({
    parsed: true,
    expected,
    ...(correct !== undefined ? { correct } : {}),
  });

  if (blanks === 0) {
    // Complete statement: expected is the left side; the right side is what was written.
    const l = evaluate(left);
    const r = evaluate(right);
    if (l === null || r === null || l < 0) return null;
    if (answer === undefined) return withVerdict(l, l === r);
    return withVerdict(l, given === null ? undefined : given === l);
  }

  const blankSide = countBlanks(left) === 1 ? left : right;
  const otherSide = blankSide === left ? right : left;
  const target = evaluate(otherSide);
  if (target === null) return null;
  const expected = solveBlank(blankSide, target);
  if (expected === null || expected < 0) return null;
  return withVerdict(expected, given === null ? undefined : given === expected);
}

export type EquationVerdict = 'match' | 'mismatch' | 'unknown';

// "95棵" → "95": models like to append the unit; remainder answers keep their digits on both sides.
const TRAILING_UNIT = /^\s*(\d+)\s*[\u4e00-\u9fa5A-Za-z]{1,4}\s*$/;

/**
 * Does the equation a word problem was set up with produce the stated answer?
 * 'unknown' whenever either side is not fully understood — never a guess.
 */
export function verifyEquation(equation: string, expectedAnswer: string): EquationVerdict {
  const answer = TRAILING_UNIT.exec(expectedAnswer)?.[1] ?? expectedAnswer;
  const check = checkArithmetic(equation, answer);
  if (!check || check.correct === undefined) return 'unknown';
  return check.correct ? 'match' : 'mismatch';
}
