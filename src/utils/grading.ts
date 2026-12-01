import { SCORED_ALGORITHMS } from '../data/algorithms';
import { StudentSubmissionRecord } from '../types/simulator';
import { getPasteTotals, getReflectionParts, hasWritingFlags } from './writingCheck';

/** 상 3 · 중 2 · 하 1 */
export type Grade = 1 | 2 | 3;

export const GRADE_LABEL: Record<Grade, string> = { 3: '상', 2: '중', 1: '하' };

export type CriterionKey = 'practice' | 'concept' | 'authenticity';

export const CRITERIA: { key: CriterionKey; label: string; short: string; guide: Record<Grade, string> }[] = [
  {
    key: 'practice',
    label: '① 실습 수행',
    short: '실습수행',
    guide: {
      3: '미션 80% 이상, 바꾼 조건과 결과(숫자·모양)를 구체적으로 씀',
      2: '미션 50% 이상, 결과를 썼지만 막연함',
      1: '미션 50% 미만이거나 실습 내용이 거의 없음',
    },
  },
  {
    key: 'concept',
    label: '② 개념 이해',
    short: '개념이해',
    guide: {
      3: '퀴즈 80% 이상, 결과가 왜 그렇게 나왔는지 원리로 설명',
      2: '퀴즈 50% 이상, 개념을 썼지만 설명이 부족함',
      1: '퀴즈 50% 미만이거나 개념 오류가 있음',
    },
  },
  {
    key: 'authenticity',
    label: '③ 탐구 기록의 진정성',
    short: '진정성',
    guide: {
      3: '자기 실험값을 근거로 자기 말로 씀, 붙여넣기 없음',
      2: '내용은 맞지만 일반적인 설명 위주',
      1: '붙여넣기 기록이 있거나 실험과 무관한 글',
    },
  },
];

/** 교사가 저장한 평가 (학번당 1건) */
export interface Evaluation {
  studentId: string;
  submissionId: string | null; // 채점할 때 본 제출
  practice: Grade;
  concept: Grade;
  authenticity: Grade;
  memo: string;
  gradedBy?: string;
  updatedAt: string;
}

export interface Suggestion {
  grade: Grade;
  reason: string;
}

const MIN_CHARS = 10;
const down = (g: Grade): Grade => (g > 1 ? ((g - 1) as Grade) : 1);

/** 점수 대상 알고리즘 중 해당 칸을 10자 이상 쓴 비율 */
function writtenRatio(rec: StudentSubmissionRecord, key: 'practice' | 'learned'): number {
  const total = SCORED_ALGORITHMS.length;
  if (total === 0) return 0;
  let written = 0;
  for (const a of SCORED_ALGORITHMS) {
    const parts = getReflectionParts(rec.algorithmDetails?.[a.id]);
    // 이전 형식(한 칸)은 그 한 칸을 두 항목 모두의 근거로 봄
    const part = parts.find((p) => p.key === key) ?? parts.find((p) => p.key === 'legacy');
    if ((part?.text || '').trim().length >= MIN_CHARS) written++;
  }
  return written / total;
}

/**
 * 앱이 계산하는 추천 등급. 교사가 서술형을 읽고 확정하기 위한 출발점입니다.
 * history: 같은 학번의 모든 제출 (붙여넣기는 이전 제출까지 포함해서 봄)
 */
export function suggestGrades(
  rec: StudentSubmissionRecord,
  history: StudentSubmissionRecord[]
): Record<CriterionKey, Suggestion> {
  // ① 실습 수행: 미션 달성률 → 실습 기록이 절반 미만이면 한 단계 내림
  const mission = rec.missionProgressPercent;
  let practice: Grade = mission >= 80 ? 3 : mission >= 50 ? 2 : 1;
  const pRatio = writtenRatio(rec, 'practice');
  let practiceReason = `미션 ${mission}%`;
  if (pRatio < 0.5 && practice > 1) {
    practice = down(practice);
    practiceReason += `, 실습 기록 ${Math.round(pRatio * 100)}%만 작성 → 한 단계 내림`;
  }

  // ② 개념 이해: 퀴즈 정답률 → 알게 된 내용이 절반 미만이면 한 단계 내림
  const quizPct = rec.quizMaxScore > 0 ? Math.round((rec.quizTotalScore / rec.quizMaxScore) * 100) : 0;
  let concept: Grade = quizPct >= 80 ? 3 : quizPct >= 50 ? 2 : 1;
  const lRatio = writtenRatio(rec, 'learned');
  let conceptReason = `퀴즈 ${rec.quizTotalScore}/${rec.quizMaxScore} (${quizPct}%)`;
  if (lRatio < 0.5 && concept > 1) {
    concept = down(concept);
    conceptReason += `, 알게 된 내용 ${Math.round(lRatio * 100)}%만 작성 → 한 단계 내림`;
  }

  // ③ 진정성: 붙여넣기(이전 제출 포함) → 하, 작성 과정 신호 → 중, 서술형 없음 → 하
  let pasteCount = 0;
  let pasteChars = 0;
  for (const r of history) {
    for (const a of SCORED_ALGORITHMS) {
      const t = getPasteTotals(r.algorithmDetails?.[a.id]);
      pasteCount += t.count;
      pasteChars += t.chars;
    }
  }
  const flagged = SCORED_ALGORITHMS.filter((a) => hasWritingFlags(rec.algorithmDetails?.[a.id])).length;
  let authenticity: Grade;
  let authReason: string;
  if (pasteCount > 0) {
    authenticity = 1;
    authReason = `붙여넣기 ${pasteCount}회 · ${pasteChars}자 (공지 후 기록, 내용 확인 필요)`;
  } else if (rec.reflectionCount === 0) {
    authenticity = 1;
    authReason = '서술형을 쓰지 않음';
  } else if (flagged > 0) {
    authenticity = 2;
    authReason = `작성 과정 확인 필요 ${flagged}개 알고리즘`;
  } else {
    authenticity = 3;
    authReason = '붙여넣기·작성 과정 신호 없음 (글 내용은 직접 확인)';
  }

  return {
    practice: { grade: practice, reason: practiceReason },
    concept: { grade: concept, reason: conceptReason },
    authenticity: { grade: authenticity, reason: authReason },
  };
}

export const totalOf = (e: Pick<Evaluation, CriterionKey>): number =>
  e.practice + e.concept + e.authenticity;

/** AI(Claude)가 서술형까지 읽고 만든 채점 초안 (저장되지 않음, 교사가 확인 후 적용) */
export interface AiDraft {
  practice: { grade: Grade; reason: string; evidence: string };
  concept: { grade: Grade; reason: string; evidence: string };
  authenticity: { grade: Grade; reason: string; evidence: string };
  overallComment: string;
  model: string;
}
