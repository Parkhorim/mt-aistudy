import { SCORED_ALGORITHMS } from '../data/algorithms';
import { StudentSubmissionRecord } from '../types/simulator';
import { getPasteTotals, getReflectionParts, hasWritingFlags } from './writingCheck';

/* ───────── 배점: 서술형 50 · 미션 30 · 퀴즈 20 = 100점 ───────── */

export const MISSION_POINTS = 30;
export const QUIZ_POINTS = 20;
export const WRITING_POINTS = 50;
/** 서술형은 점수 대상 알고리즘마다 같은 점수 (5개 × 10점) */
export const WRITING_PER_ALG = WRITING_POINTS / Math.max(1, SCORED_ALGORITHMS.length);

/** 알고리즘별 서술형 충실도 6단계 (10점 만점 기준 점수) */
export type WritingLevel = 10 | 8 | 6 | 4 | 2 | 0;

export const WRITING_LEVELS: { score: WritingLevel; label: string; guide: string }[] = [
  {
    score: 10,
    label: '매우 우수',
    guide: '바꾼 조건과 결과(수치·모양)를 구체적으로 쓰고, 그 결과가 나온 원리를 정확히 설명함',
  },
  { score: 8, label: '우수', guide: '두 칸 모두 구체적이지만 실험값 근거나 원리 설명 중 하나가 약함' },
  { score: 6, label: '보통', guide: '두 칸 모두 썼지만 일반적이고 막연한 설명 위주' },
  { score: 4, label: '미흡', guide: '한 칸만 의미 있게 썼거나, 개념 오류가 있음' },
  { score: 2, label: '매우 미흡', guide: '한두 문장 수준의 형식적인 기록, 실험과 관련이 적음' },
  { score: 0, label: '미작성', guide: '두 칸 모두 비었거나 내용이 없음' },
];

export const LEVEL_LABEL: Record<WritingLevel, string> = {
  10: '매우 우수',
  8: '우수',
  6: '보통',
  4: '미흡',
  2: '매우 미흡',
  0: '미작성',
};

/** 붙여넣기 감점 선택지 (서술형 점수에서 뺌) */
export const PENALTY_OPTIONS = [0, 2, 5, 10] as const;
/** 붙여넣기 기록이 있을 때 앱이 추천하는 감점 */
export const SUGGESTED_PASTE_PENALTY = 5;

const round1 = (n: number) => Math.round(n * 10) / 10;

/** 미션 점수 (30점, 자동): 점수 대상 알고리즘의 완료 미션 비율 */
export function missionScoreOf(rec: StudentSubmissionRecord): number {
  let total = 0;
  let done = 0;
  for (const a of SCORED_ALGORITHMS) {
    total += a.missions.length;
    done += Math.min(a.missions.length, rec.algorithmDetails?.[a.id]?.completedMissions?.length || 0);
  }
  return total > 0 ? round1((done / total) * MISSION_POINTS) : 0;
}

/** 퀴즈 점수 (20점, 자동): 정답 비율 */
export function quizScoreOf(rec: StudentSubmissionRecord): number {
  return rec.quizMaxScore > 0 ? round1((rec.quizTotalScore / rec.quizMaxScore) * QUIZ_POINTS) : 0;
}

/** 이전 방식(상·중·하 3항목, 9점) 평가 */
export interface LegacyGrades {
  practice: number;
  concept: number;
  authenticity: number;
}

/** 교사가 저장한 평가 (학번당 1건) */
export interface Evaluation {
  studentId: string;
  submissionId: string | null; // 채점할 때 본 제출
  /** 알고리즘 id → 충실도 점수(10점 만점). 이전 방식 평가는 null */
  writing: Record<string, WritingLevel> | null;
  penalty: number; // 붙여넣기 감점
  missionScore: number; // 30점 (채점한 제출 기준)
  quizScore: number; // 20점 (채점한 제출 기준)
  memo: string;
  gradedBy?: string;
  updatedAt: string;
  legacy?: LegacyGrades; // 이전 9점 방식으로 저장된 평가
}

/** 이전 9점 방식으로만 저장되어 다시 채점이 필요한 평가 */
export const isLegacyEvaluation = (e: Evaluation): boolean => !e.writing;

/** 서술형 점수 (50점): 알고리즘별 점수 합 − 감점 (0점 미만은 0) */
export function writingScoreOf(writing: Record<string, WritingLevel> | null, penalty: number): number {
  if (!writing) return 0;
  const sum = SCORED_ALGORITHMS.reduce(
    (s, a) => s + ((writing[a.id] ?? 0) / 10) * WRITING_PER_ALG,
    0
  );
  return round1(Math.max(0, sum - penalty));
}

export function totalOf(e: Pick<Evaluation, 'writing' | 'penalty' | 'missionScore' | 'quizScore'>): number {
  return round1(e.missionScore + e.quizScore + writingScoreOf(e.writing, e.penalty));
}

/* ───────── 앱이 계산하는 추천 (교사가 서술형을 읽고 확정) ───────── */

export interface WritingSuggestion {
  score: WritingLevel;
  reason: string;
}

export interface Suggestion {
  writing: Record<string, WritingSuggestion>;
  penalty: number;
  penaltyReason: string;
}

const MIN_CHARS = 10;

/** 글 길이·두 칸 작성 여부·실험값(숫자) 포함으로 추천 단계 계산 */
function suggestWriting(rec: StudentSubmissionRecord, algId: string): WritingSuggestion {
  const p = rec.algorithmDetails?.[algId as keyof typeof rec.algorithmDetails];
  const parts = getReflectionParts(p);
  const legacy = parts.find((x) => x.key === 'legacy');
  const practice = (legacy ?? parts.find((x) => x.key === 'practice'))?.text.trim() || '';
  const learned = legacy ? practice : parts.find((x) => x.key === 'learned')?.text.trim() || '';
  const len = legacy ? practice.length : practice.length + learned.length;
  const hasPractice = practice.length >= MIN_CHARS;
  const hasLearned = learned.length >= MIN_CHARS;
  const hasNumber = /\d/.test(practice);

  if (!practice && !learned) return { score: 0, reason: '작성하지 않음' };
  if (!hasPractice && !hasLearned) return { score: 2, reason: `${len}자, 내용이 매우 짧음` };
  if (!hasPractice || !hasLearned) {
    return {
      score: len >= 60 ? 4 : 2,
      reason: `${hasPractice ? '실습한 내용' : '알게 된 내용'}만 작성 (${len}자)`,
    };
  }
  let score: WritingLevel = len >= 150 ? 8 : len >= 80 ? 6 : 4;
  if (hasNumber && score >= 6) score = (score + 2) as WritingLevel;
  return {
    score,
    reason: `두 칸 모두 작성, ${len}자${hasNumber ? ', 실험값(숫자) 포함' : ', 실험값(숫자) 없음'}`,
  };
}

/**
 * history: 같은 학번의 모든 제출 (붙여넣기는 이전 제출까지 포함해서 봄)
 */
export function suggestGrades(rec: StudentSubmissionRecord, history: StudentSubmissionRecord[]): Suggestion {
  const writing: Record<string, WritingSuggestion> = {};
  for (const a of SCORED_ALGORITHMS) {
    const s = suggestWriting(rec, a.id);
    if (hasWritingFlags(rec.algorithmDetails?.[a.id]) && s.score > 0) {
      s.reason += ' · 작성 과정 확인 필요';
    }
    writing[a.id] = s;
  }

  let pasteCount = 0;
  let pasteChars = 0;
  for (const r of history) {
    for (const a of SCORED_ALGORITHMS) {
      const t = getPasteTotals(r.algorithmDetails?.[a.id]);
      pasteCount += t.count;
      pasteChars += t.chars;
    }
  }
  return {
    writing,
    penalty: pasteCount > 0 ? SUGGESTED_PASTE_PENALTY : 0,
    penaltyReason:
      pasteCount > 0
        ? `붙여넣기 ${pasteCount}회 · ${pasteChars}자 (공지 후 기록, 자기 글을 옮긴 경우인지 확인)`
        : '붙여넣기 기록 없음',
  };
}

/** AI가 서술형을 읽고 만든 채점 초안 (저장되지 않음, 교사가 확인 후 적용) */
export interface AiDraft {
  writing: Record<string, { score: WritingLevel; reason: string; evidence: string }>;
  overallComment: string;
  model: string;
}
