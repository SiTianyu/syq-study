import { pick, pickTwoNames, randInt, type Rng } from './random.js';
import { fromScenarios, type GeneratedQuestion, type Scenario, type TopicTemplate } from './types.js';

const PARENTS = ['妈妈', '爸爸'] as const;

function family(rng: Rng) {
  const [child, other] = pickTwoNames(rng);
  const age = randInt(rng, 5, 10);
  const gap = randInt(rng, 24, 32);
  return { child, other, age, parent: pick(rng, PARENTS), parentAge: age + gap, gap };
}

function solved(prompt: string, answer: number, solution: string, equation: string): GeneratedQuestion {
  return { prompt, expectedAnswer: String(answer), solution, equation: `${equation}=□` };
}

const gapStays: Scenario = (rng) => {
  const { child, age, parent, parentAge, gap } = family(rng);
  const years = randInt(rng, 3, 15);
  return solved(
    `今年${child}${age}岁，${parent}${parentAge}岁。${years}年后，${parent}比${child}大多少岁？`,
    gap,
    `两个人每年都长1岁，年龄差永远不变：${parentAge}-${age}=${gap}（岁）。`,
    `${parentAge}-${age}`,
  );
};

const siblingLater: Scenario = (rng) => {
  const { child, age } = family(rng);
  const gap = randInt(rng, 2, 5);
  const years = randInt(rng, 2, 9);
  const answer = age + gap + years;
  return solved(
    `今年${child}${age}岁，${child}的哥哥比${child}大${gap}岁。${years}年后，哥哥多少岁？`,
    answer,
    `哥哥今年 ${age}+${gap}=${age + gap}（岁），${years}年后是 ${age + gap}+${years}=${answer}（岁）。`,
    `${age}+${gap}+${years}`,
  );
};

const whenParentIs: Scenario = (rng) => {
  const { child, age, parent, parentAge, gap } = family(rng);
  const later = parentAge + randInt(rng, 2, 10);
  return solved(
    `今年${child}${age}岁，${parent}${parentAge}岁。当${parent}${later}岁时，${child}多少岁？`,
    later - gap,
    `年龄差不变：${parentAge}-${age}=${gap}（岁）。那时${child}是 ${later}-${gap}=${later - gap}（岁）。`,
    `${later}-(${parentAge}-${age})`,
  );
};

const sumLater: Scenario = (rng) => {
  const [a, b] = pickTwoNames(rng);
  const sum = randInt(rng, 11, 20);
  const years = randInt(rng, 2, 9);
  const answer = sum + years * 2;
  return solved(
    `今年${a}和${b}的年龄和是${sum}岁。${years}年后，他们俩的年龄和是多少岁？`,
    answer,
    `两个人每人长 ${years} 岁，年龄和一共增加 ${years}×2=${years * 2}（岁）：${sum}+${years * 2}=${answer}（岁）。`,
    `${sum}+${years}×2`,
  );
};

const sumBefore: Scenario = (rng) => {
  const [a, b] = pickTwoNames(rng);
  const sum = randInt(rng, 15, 24);
  const years = randInt(rng, 2, 4);
  const answer = sum - years * 2;
  return solved(
    `今年${a}和${b}的年龄和是${sum}岁，两人都超过5岁。${years}年前，他们俩的年龄和是多少岁？`,
    answer,
    `两个人每人都小 ${years} 岁，年龄和一共减少 ${years}×2=${years * 2}（岁）：${sum}-${years * 2}=${answer}（岁）。`,
    `${sum}-${years}×2`,
  );
};

/** Child's age at the moment the parent is exactly `times` as old, with a plausible age gap. */
function timesMoment(rng: Rng, choices: ReadonlyArray<readonly [times: number, min: number, max: number]>) {
  const [times, min, max] = pick(rng, choices);
  const then = randInt(rng, min, max);
  return { times, then, gap: then * (times - 1) };
}

const timesLater: Scenario = (rng) => {
  const [child] = pickTwoNames(rng);
  const parent = pick(rng, PARENTS);
  const { times, then, gap } = timesMoment(rng, [
    [3, 11, 16],
    [4, 8, 10],
    [5, 6, 8],
  ]);
  const age = randInt(rng, 4, then - 1);
  return solved(
    `今年${child}${age}岁，${parent}${age + gap}岁。几年后，${parent}的年龄正好是${child}的${times}倍？`,
    then - age,
    `年龄差不变：${age + gap}-${age}=${gap}（岁）。${parent}是${child}的${times}倍时，差是${child}年龄的 ${times - 1} 倍，${child}那时 ${gap}÷${times - 1}=${then}（岁）。所以是 ${then}-${age}=${then - age}（年后）。`,
    `${gap}÷(${times}-1)-${age}`,
  );
};

const timesEarlier: Scenario = (rng) => {
  const [child] = pickTwoNames(rng);
  const parent = pick(rng, PARENTS);
  const { times, then, gap } = timesMoment(rng, [
    [4, 8, 10],
    [5, 6, 8],
  ]);
  const age = then + randInt(rng, 1, 3);
  return solved(
    `今年${child}${age}岁，${parent}${age + gap}岁。几年前，${parent}的年龄正好是${child}的${times}倍？`,
    age - then,
    `年龄差不变：${age + gap}-${age}=${gap}（岁）。${parent}是${child}的${times}倍时，${child} ${gap}÷${times - 1}=${then}（岁）。所以是 ${age}-${then}=${age - then}（年前）。`,
    `${age}-${gap}÷(${times}-1)`,
  );
};

export function ageTopic(): TopicTemplate {
  return fromScenarios(2, {
    1: [gapStays, siblingLater, whenParentIs],
    2: [siblingLater, whenParentIs, sumLater, sumBefore],
    3: [timesLater, timesEarlier, sumBefore],
  });
}
