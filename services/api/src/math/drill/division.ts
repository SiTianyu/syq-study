import { operands, type FactSpec, type QuestionBody } from './fact.js';
import { rhyme } from './times-table.js';

export function divisionQuestion(spec: FactSpec): QuestionBody {
  const [dividend, divisor] = operands(spec.factKey);
  const quotient = dividend / divisor;
  const recall = { equation: `${divisor}×${quotient}=${dividend}`, note: `口诀：${rhyme(divisor, quotient)}` };
  const full = { equation: `${dividend}÷${divisor}=${quotient}` };

  switch (spec.form) {
    case 'missing-divisor':
      return {
        prompt: `${dividend}÷□=${quotient}`,
        answer: divisor,
        steps: [recall, full],
        hint: `想乘法：□×${quotient}=${dividend}`,
      };
    case 'missing-dividend':
      return {
        prompt: `□÷${divisor}=${quotient}`,
        answer: dividend,
        steps: [recall, full],
        hint: `反过来用乘法：${divisor}×${quotient}=？`,
      };
    default:
      return {
        prompt: `${dividend}÷${divisor}=□`,
        answer: quotient,
        steps: [recall, full],
        hint: `想乘法：${divisor}×□=${dividend}`,
      };
  }
}
