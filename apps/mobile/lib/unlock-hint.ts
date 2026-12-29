import { DRILL_ROUND_SIZE } from '@syq/shared';

export const unlockHint = (correct: number): string =>
  correct >= DRILL_ROUND_SIZE ? '不用提示全部答对，就开下一关' : `不用提示答对 ${correct} 题，就开下一关`;
