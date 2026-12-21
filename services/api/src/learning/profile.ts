import type { KnowledgePoint, ProfileNode, ProfileTrendPoint, StudentProfile, Subject } from '@syq/shared';
import { EVIDENCE_COLUMNS, toEvidence } from '../db/assessments.js';
import type { DB } from '../db/connection.js';
import { computeMastery, masteryLevel, parseTimestamp, type Evidence } from './mastery.js';

const TREND_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

interface KpRow {
  id: string;
  subject: Subject;
  grade: number | null;
  term: 'first' | 'second' | null;
  name: string;
  parent_id: string | null;
  description: string;
  sort_index: number;
}

interface MasteryRow {
  knowledge_point_id: string;
  mastery_score: number;
  confidence: number;
  evidence_count: number;
}

const toKnowledgePoint = (r: KpRow): KnowledgePoint => ({
  id: r.id,
  subject: r.subject,
  grade: r.grade,
  term: r.term,
  name: r.name,
  parentId: r.parent_id,
  description: r.description,
  sortIndex: r.sort_index,
});

function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function trendFor(rows: readonly Evidence[], now: Date): ProfileTrendPoint[] {
  const todayStart = Date.parse(`${utcDay(now.getTime())}T00:00:00Z`);
  const points: ProfileTrendPoint[] = [];
  for (let i = TREND_DAYS - 1; i >= 0; i--) {
    const dayStart = todayStart - i * DAY_MS;
    const dayEnd = dayStart + DAY_MS;
    const today = rows.filter((r) => {
      const t = parseTimestamp(r.createdAt);
      return t >= dayStart && t < dayEnd;
    });
    if (today.length === 0) continue;
    // Mastery "as of" that day: only evidence that existed by then.
    const asOf = new Date(Math.min(dayEnd - 1, now.getTime()));
    const visible = rows.filter((r) => parseTimestamp(r.createdAt) <= asOf.getTime());
    points.push({
      date: utcDay(dayStart),
      score: computeMastery(visible, asOf).score,
      evidenceCount: today.length,
    });
  }
  return points;
}

/**
 * Knowledge-point tree for one subject with mastery attached. A node with its
 * own mastery row shows it; one without (typically a grade/subject grouping)
 * rolls up its assessed children, weighted by evidence count.
 */
export function buildProfile(
  db: DB,
  studentId: string,
  subject: Subject,
  now: Date = new Date(),
): StudentProfile {
  const kps = (
    db
      .prepare('SELECT * FROM knowledge_points WHERE subject = ? ORDER BY sort_index, id')
      .all(subject) as KpRow[]
  ).map(toKnowledgePoint);

  const mastery = new Map(
    (
      db
        .prepare(
          `SELECT m.knowledge_point_id, m.mastery_score, m.confidence, m.evidence_count
           FROM mastery_records m JOIN knowledge_points k ON k.id = m.knowledge_point_id
           WHERE m.student_id = ? AND k.subject = ?`,
        )
        .all(studentId, subject) as MasteryRow[]
    ).map((m) => [m.knowledge_point_id, m]),
  );

  const evidenceByKp = new Map<string, Evidence[]>();
  const evidenceRows = db
    .prepare(
      `SELECT knowledge_point_id, ${EVIDENCE_COLUMNS} FROM assessment_records
       WHERE student_id = ? AND subject = ?`,
    )
    .all(studentId, subject) as Array<Parameters<typeof toEvidence>[0] & { knowledge_point_id: string }>;
  for (const r of evidenceRows) {
    const list = evidenceByKp.get(r.knowledge_point_id) ?? [];
    list.push(toEvidence(r));
    evidenceByKp.set(r.knowledge_point_id, list);
  }

  const childrenOf = new Map<string | null, KnowledgePoint[]>();
  for (const kp of kps) {
    const list = childrenOf.get(kp.parentId) ?? [];
    list.push(kp);
    childrenOf.set(kp.parentId, list);
  }

  const build = (kp: KnowledgePoint): { node: ProfileNode; evidence: Evidence[] } => {
    const children = (childrenOf.get(kp.id) ?? []).map(build);
    const evidence = [...(evidenceByKp.get(kp.id) ?? []), ...children.flatMap((c) => c.evidence)];

    let score: number | null = null;
    let confidence = 0;
    let evidenceCount = 0;
    const own = mastery.get(kp.id);
    if (own) {
      score = own.mastery_score;
      confidence = own.confidence;
      evidenceCount = own.evidence_count;
    } else {
      const assessed = children.map((c) => c.node).filter((c) => c.masteryScore !== null);
      const total = assessed.reduce((n, c) => n + c.evidenceCount, 0);
      if (total > 0) {
        score = Math.round((assessed.reduce((n, c) => n + c.masteryScore! * c.evidenceCount, 0) / total) * 10) / 10;
        confidence = assessed.reduce((n, c) => n + c.confidence * c.evidenceCount, 0) / total;
        evidenceCount = total;
      }
    }

    return {
      evidence,
      node: {
        id: kp.id,
        name: kp.name,
        grade: kp.grade,
        term: kp.term,
        description: kp.description,
        masteryScore: score,
        confidence,
        level: score === null ? 'unassessed' : masteryLevel(score),
        evidenceCount,
        trend: trendFor(evidence, now),
        children: children.map((c) => c.node),
      },
    };
  };

  return {
    studentId,
    subject,
    generatedAt: now.toISOString(),
    roots: (childrenOf.get(null) ?? []).map((kp) => build(kp).node),
  };
}
