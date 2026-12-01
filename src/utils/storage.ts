import { ALGORITHMS, SCORED_ALGORITHMS } from '../data/algorithms';
import { supabase } from '../lib/supabase';
import { isReflectionComplete } from './writingCheck';
import { totalOf, writingScoreOf } from './grading';
import type { AiDraft, Evaluation, WritingLevel } from './grading';
import {
  AlgorithmId,
  AlgorithmProgress,
  StudentInfo,
  StudentSubmissionRecord,
} from '../types/simulator';

const STUDENT_KEY = 'ml_sim_student_v1';
const PROGRESS_KEY = 'ml_sim_progress_v1';
const SUBMISSIONS_KEY = 'ml_sim_submissions_v1';
const ADMIN_PIN_KEY = 'ml_sim_admin_pin_v1';

/** Supabase submissions 테이블 한 행 */
interface SubmissionRow {
  id: string;
  student_id: string;
  name: string;
  school_class: string;
  submitted_at: string;
  mission_progress_percent: number;
  quiz_total_score: number;
  quiz_max_score: number;
  reflection_count: number;
  algorithm_details: Record<AlgorithmId, AlgorithmProgress>;
}

function toRow(r: StudentSubmissionRecord): Omit<SubmissionRow, 'id'> {
  return {
    student_id: r.studentId,
    name: r.name,
    school_class: r.schoolClass,
    submitted_at: r.submittedAt,
    mission_progress_percent: r.missionProgressPercent,
    quiz_total_score: r.quizTotalScore,
    quiz_max_score: r.quizMaxScore,
    reflection_count: r.reflectionCount,
    algorithm_details: r.algorithmDetails,
  };
}

function fromRow(row: SubmissionRow): StudentSubmissionRecord {
  return {
    id: row.id,
    studentId: row.student_id,
    name: row.name,
    schoolClass: row.school_class,
    submittedAt: row.submitted_at,
    missionProgressPercent: row.mission_progress_percent,
    quizTotalScore: row.quiz_total_score,
    quizMaxScore: row.quiz_max_score,
    reflectionCount: row.reflection_count,
    algorithmDetails: row.algorithm_details,
  };
}

const byNewest = (a: StudentSubmissionRecord, b: StudentSubmissionRecord) =>
  new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime();

/** 학번별 제출 이력 (최신순). 같은 학번이면 이름이 달라도 한 학생으로 묶음 */
export type SubmissionHistory = Record<string, StudentSubmissionRecord[]>;

function groupHistory(list: StudentSubmissionRecord[]): SubmissionHistory {
  const history: SubmissionHistory = {};
  for (const r of list) {
    (history[r.studentId] ||= []).push(r);
  }
  for (const id of Object.keys(history)) history[id].sort(byNewest);
  return history;
}

/** 학번별 가장 최근 제출만 남기고 최신순 정렬 */
function latestPerStudent(history: SubmissionHistory): StudentSubmissionRecord[] {
  return Object.values(history)
    .map((list) => list[0])
    .sort(byNewest);
}

export function createInitialProgress(): Record<AlgorithmId, AlgorithmProgress> {
  const initial: Partial<Record<AlgorithmId, AlgorithmProgress>> = {};
  for (const alg of ALGORITHMS) {
    initial[alg.id] = {
      completedMissions: [],
      quizAnswers: {},
      quizSubmitted: false,
      quizScore: 0,
      reflection: '',
      metricsSummary: '실습 전',
      updatedAt: new Date().toISOString(),
      practiceNote: '',
      learnedNote: '',
      writingStats: {},
    };
  }
  return initial as Record<AlgorithmId, AlgorithmProgress>;
}

export function parseSchoolClassFromId(studentId: string): string {
  const cleaned = studentId.trim();
  // 5자리 학번 (예: 10315 -> 1학년 3반 15번) 또는 4자리 학번 (예: 1205 -> 1학년 2반 5번)
  if (/^\d{5}$/.test(cleaned)) {
    const grade = cleaned[0];
    const cls = parseInt(cleaned.slice(1, 3), 10);
    return `${grade}학년 ${cls}반`;
  }
  if (/^\d{4}$/.test(cleaned)) {
    const grade = cleaned[0];
    const cls = cleaned[1];
    return `${grade}학년 ${cls}반`;
  }
  return '1학년 공통반';
}

export function loadStudentInfo(): StudentInfo | null {
  // 공용 노트북 환경 보호: 접속/새로고침 시 이전 학생 정보가 남아있지 않도록 항상 초기화
  try {
    localStorage.removeItem(STUDENT_KEY);
    localStorage.removeItem(PROGRESS_KEY);
  } catch {
    // ignore storage errors
  }
  return null;
}

export function saveStudentInfo(_info: StudentInfo): void {
  // 공용 PC에서 브라우저에 학생 개인정보를 남기지 않음 (메모리 상태만 유지)
}

export function clearStudentSession(): void {
  try {
    localStorage.removeItem(STUDENT_KEY);
    localStorage.removeItem(PROGRESS_KEY);
  } catch {
    // ignore storage errors
  }
}

export function loadAllProgress(): Record<AlgorithmId, AlgorithmProgress> {
  try {
    localStorage.removeItem(PROGRESS_KEY);
  } catch {
    // ignore storage errors
  }
  return createInitialProgress();
}

export function saveAllProgress(_progress: Record<AlgorithmId, AlgorithmProgress>): void {
  // 공용 PC에서 이전 학생의 실습 체크 내역이 다음 학생에게 남지 않도록 로컬스토리지 저장 안 함
}

// 아래 PIN은 Supabase를 연결하지 않은 "체험 모드"에서만 쓰입니다.
// Supabase 연결 시 교사 인증은 Supabase 로그인(이메일/비밀번호)으로 처리됩니다.
export function getAdminPin(): string {
  return localStorage.getItem(ADMIN_PIN_KEY) || '8688';
}

export function setAdminPin(pin: string): void {
  localStorage.setItem(ADMIN_PIN_KEY, pin.trim() || '8688');
}

export function buildSubmissionRecord(
  student: StudentInfo,
  progress: Record<AlgorithmId, AlgorithmProgress>
): StudentSubmissionRecord {
  return {
    id: `${student.studentId}_${Date.now()}`,
    studentId: student.studentId,
    name: student.name,
    schoolClass: student.schoolClass || parseSchoolClassFromId(student.studentId),
    submittedAt: new Date().toISOString(),
    ...summarizeProgress(progress),
    algorithmDetails: progress,
  };
}

/** 점수 요약 계산 (체험 전용 알고리즘 제외) */
function summarizeProgress(progress: Record<AlgorithmId, AlgorithmProgress>): {
  missionProgressPercent: number;
  quizTotalScore: number;
  quizMaxScore: number;
  reflectionCount: number;
} {
  let totalMissions = 0;
  let completedMissions = 0;
  let quizTotalScore = 0;
  let quizMaxScore = 0;
  let reflectionCount = 0;

  // 인공신경망 등 체험 전용 알고리즘은 점수에서 제외 (실습 기록은 algorithmDetails에 그대로 저장)
  for (const alg of SCORED_ALGORITHMS) {
    const p = progress[alg.id];
    totalMissions += alg.missions.length;
    completedMissions += p?.completedMissions?.length || 0;
    quizMaxScore += alg.quizzes.length;
    quizTotalScore += p?.quizScore || 0;
    if (isReflectionComplete(p)) {
      reflectionCount += 1;
    }
  }

  const missionProgressPercent =
    totalMissions > 0 ? Math.round((completedMissions / totalMissions) * 100) : 0;

  return { missionProgressPercent, quizTotalScore, quizMaxScore, reflectionCount };
}

export function loadLocalSubmissions(): StudentSubmissionRecord[] {
  try {
    const raw = localStorage.getItem(SUBMISSIONS_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as StudentSubmissionRecord[];
  } catch {
    return [];
  }
}

export function saveLocalSubmission(record: StudentSubmissionRecord): StudentSubmissionRecord[] {
  const existing = loadLocalSubmissions();
  // 다시 제출해도 이전 기록을 지우지 않고 이력으로 남김 (Supabase와 같은 방식)
  const updated = [record, ...existing];
  localStorage.setItem(SUBMISSIONS_KEY, JSON.stringify(updated));
  return updated;
}

export function deleteLocalSubmission(studentId: string): StudentSubmissionRecord[] {
  const existing = loadLocalSubmissions();
  const updated = existing.filter((item) => item.studentId !== studentId);
  localStorage.setItem(SUBMISSIONS_KEY, JSON.stringify(updated));
  return updated;
}

/**
 * 학생 제출: Supabase가 연결돼 있으면 DB에 저장(INSERT),
 * 연결이 없거나 실패하면 이 브라우저에만 임시 저장합니다.
 */
export async function submitToCloudAndLocal(
  student: StudentInfo,
  progress: Record<AlgorithmId, AlgorithmProgress>
): Promise<{
  record: StudentSubmissionRecord;
  cloudSynced: boolean;
  cloudError?: string;
}> {
  const record = buildSubmissionRecord(student, progress);

  if (!supabase) {
    saveLocalSubmission(record);
    return { record, cloudSynced: false };
  }

  // 학생(anon)은 INSERT 권한만 있으므로 결과를 되돌려 받지 않습니다(.select() 없음).
  const { error } = await supabase.from('submissions').insert(toRow(record));
  if (error) {
    saveLocalSubmission(record); // 네트워크 문제 대비 백업
    return { record, cloudSynced: false, cloudError: error.message };
  }
  return { record, cloudSynced: true };
}

/** 교사용: 제출 기록 조회 (Supabase 연결 시 DB, 아니면 이 브라우저 기록) */
export async function fetchSubmissionsFromCloud(): Promise<{
  records: StudentSubmissionRecord[]; // 학번별 최신 제출
  history: SubmissionHistory; // 학번별 전체 제출 이력 (최신순)
  fromCloud: boolean;
  error?: string;
}> {
  const localHistory = groupHistory(loadLocalSubmissions());
  const local = { records: latestPerStudent(localHistory), history: localHistory };
  if (!supabase) {
    return { ...local, fromCloud: false };
  }

  const { data, error } = await supabase
    .from('submissions')
    .select('*')
    .order('submitted_at', { ascending: false })
    .limit(5000);

  if (error) {
    return { ...local, fromCloud: false, error: error.message };
  }
  const history = groupHistory((data as SubmissionRow[]).map(fromRow));
  return { records: latestPerStudent(history), history, fromCloud: true };
}

/** 교사용: 해당 학번의 제출 기록 전체 삭제 */
export async function deleteSubmission(
  studentId: string
): Promise<{ ok: boolean; error?: string }> {
  deleteLocalSubmission(studentId);
  const localEvals = loadLocalEvaluations();
  if (localEvals[studentId]) {
    delete localEvals[studentId];
    saveLocalEvaluations(localEvals);
  }
  if (!supabase) return { ok: true };
  // 보안 정책에 막히면 오류 없이 0건 삭제되므로, 지워진 행을 돌려받아 확인합니다.
  const { data, error } = await supabase
    .from('submissions')
    .delete()
    .eq('student_id', studentId)
    .select('id');
  if (error) return { ok: false, error: error.message };
  if (!data || data.length === 0) {
    return { ok: false, error: '삭제된 기록이 없습니다. 교사 권한(teachers 명단)을 확인하세요.' };
  }
  // 그 학생의 평가도 함께 지움 (평가 표가 아직 없으면 조용히 넘어감)
  await supabase.from('evaluations').delete().eq('student_id', studentId);
  return { ok: true };
}

/* ───────── 교사 평가(채점) ───────── */

const EVALUATIONS_KEY = 'ml_sim_evaluations_v2';

interface EvaluationRow {
  student_id: string;
  submission_id: string | null;
  practice: number | null;
  concept: number | null;
  authenticity: number | null;
  writing: Record<string, number> | null;
  penalty: number | null;
  mission_score: number | string | null;
  quiz_score: number | string | null;
  memo: string;
  graded_by?: string;
  updated_at: string;
}

const LEVELS: WritingLevel[] = [10, 8, 6, 4, 2, 0];
const toLevel = (n: unknown): WritingLevel =>
  LEVELS.find((l) => l === Number(n)) ?? (Number(n) >= 10 ? 10 : 0);

function evalFromRow(r: EvaluationRow): Evaluation {
  const writing = r.writing
    ? Object.fromEntries(Object.entries(r.writing).map(([k, v]) => [k, toLevel(v)]))
    : null;
  return {
    studentId: r.student_id,
    submissionId: r.submission_id,
    writing,
    penalty: Number(r.penalty) || 0,
    missionScore: Number(r.mission_score) || 0,
    quizScore: Number(r.quiz_score) || 0,
    memo: r.memo || '',
    gradedBy: r.graded_by,
    updatedAt: r.updated_at,
    legacy:
      !writing && r.practice != null
        ? { practice: r.practice, concept: r.concept ?? 0, authenticity: r.authenticity ?? 0 }
        : undefined,
  };
}

function loadLocalEvaluations(): Record<string, Evaluation> {
  try {
    return JSON.parse(localStorage.getItem(EVALUATIONS_KEY) || '{}') as Record<string, Evaluation>;
  } catch {
    return {};
  }
}

function saveLocalEvaluations(map: Record<string, Evaluation>): void {
  try {
    localStorage.setItem(EVALUATIONS_KEY, JSON.stringify(map));
  } catch {
    // 저장 공간 오류는 무시 (체험 모드)
  }
}

const EVAL_TABLE_MISSING =
  '평가를 저장할 표가 없습니다. Supabase SQL Editor에서 supabase/002_evaluations.sql 을 실행하세요.';
const EVAL_COLUMNS_MISSING =
  '100점 배점용 칸이 아직 없습니다. Supabase SQL Editor에서 supabase/003_evaluations_100.sql 을 실행하세요.';

function evalError(message: string): string {
  if (/evaluations/.test(message) && /(schema cache|does not exist|Could not find)/i.test(message)) {
    return /column/i.test(message) ? EVAL_COLUMNS_MISSING : EVAL_TABLE_MISSING;
  }
  if (/(writing|penalty|mission_score|quiz_score|total_score)/.test(message) && /column/i.test(message)) {
    return EVAL_COLUMNS_MISSING;
  }
  if (/null value in column "(practice|concept|authenticity)"/.test(message)) return EVAL_COLUMNS_MISSING;
  return message;
}

/** 교사용: 저장된 평가 전체 (학번 → 평가) */
export async function fetchEvaluations(): Promise<{
  evaluations: Record<string, Evaluation>;
  error?: string;
}> {
  if (!supabase) return { evaluations: loadLocalEvaluations() };
  const { data, error } = await supabase.from('evaluations').select('*');
  if (error) return { evaluations: {}, error: evalError(error.message) };
  const map: Record<string, Evaluation> = {};
  for (const row of data as EvaluationRow[]) map[row.student_id] = evalFromRow(row);
  return { evaluations: map };
}

/**
 * 교사용: AI 채점 초안 요청 (배포된 사이트의 /api/ai-grade 서버 함수)
 * 학번·이름은 서버에서 빼고 서술형만 AI에게 보냅니다.
 */
export async function requestAiGrade(
  submissionId: string
): Promise<{ ok: boolean; draft?: AiDraft; error?: string }> {
  if (!supabase) {
    return { ok: false, error: 'AI 채점은 Supabase에 연결된 배포 사이트에서만 쓸 수 있습니다.' };
  }
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { ok: false, error: '교사 로그인이 필요합니다.' };

  try {
    const res = await fetch('/api/ai-grade', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ submissionId }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body) {
      if (res.status === 404 && !body) {
        return { ok: false, error: 'AI 채점 서버를 찾지 못했습니다. 배포된 사이트에서 사용하세요.' };
      }
      if (res.status === 504) {
        return { ok: false, error: 'AI 응답이 너무 오래 걸려 시간이 초과되었습니다. 잠시 후 다시 눌러 주세요.' };
      }
      return { ok: false, error: body?.error || `AI 채점 실패 (HTTP ${res.status})` };
    }
    return { ok: true, draft: body as AiDraft };
  } catch {
    return { ok: false, error: '네트워크 오류로 AI 채점을 받지 못했습니다.' };
  }
}

/** 교사용: 평가 저장 (학번당 1건, 다시 저장하면 덮어씀) */
export async function saveEvaluation(
  ev: Omit<Evaluation, 'updatedAt' | 'gradedBy' | 'legacy'>
): Promise<{ ok: boolean; evaluation?: Evaluation; error?: string }> {
  const updatedAt = new Date().toISOString();
  if (!supabase) {
    const saved: Evaluation = { ...ev, updatedAt };
    const map = loadLocalEvaluations();
    map[ev.studentId] = saved;
    saveLocalEvaluations(map);
    return { ok: true, evaluation: saved };
  }
  const { data, error } = await supabase
    .from('evaluations')
    .upsert(
      {
        student_id: ev.studentId,
        submission_id: ev.submissionId,
        practice: null,
        concept: null,
        authenticity: null,
        writing: ev.writing,
        penalty: ev.penalty,
        mission_score: ev.missionScore,
        quiz_score: ev.quizScore,
        writing_score: writingScoreOf(ev.writing, ev.penalty),
        total_score: totalOf(ev),
        memo: ev.memo.slice(0, 1000),
        updated_at: updatedAt,
      },
      { onConflict: 'student_id' }
    )
    .select('*');
  if (error) return { ok: false, error: evalError(error.message) };
  if (!data || data.length === 0) {
    return { ok: false, error: '저장되지 않았습니다. 교사 권한(teachers 명단)을 확인하세요.' };
  }
  return { ok: true, evaluation: evalFromRow((data as EvaluationRow[])[0]) };
}

const RAW_SAMPLE_SUBMISSIONS: StudentSubmissionRecord[] = [
  {
    id: 'sample_10101',
    studentId: '10101',
    name: '김민준',
    schoolClass: '1학년 1반',
    submittedAt: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
    missionProgressPercent: 100,
    quizTotalScore: 18,
    quizMaxScore: 18,
    reflectionCount: 6,
    algorithmDetails: {
      'linear-regression': {
        completedMissions: ['lr-adjust', 'lr-add-point', 'lr-optimal'],
        quizAnswers: { 'lr-q1': 1, 'lr-q2': 0 },
        quizSubmitted: true,
        quizScore: 2,
        reflection:
          '기울기와 절편을 조절하여 MSE를 18.4까지 줄였습니다. 이상치 점을 멀리 찍으면 직선이 그 점으로 끌려가 오차가 커진다는 점을 확인했습니다.',
        metricsSummary: 'MSE: 18.4 (w=8.2, b=24.5)',
        updatedAt: new Date().toISOString(),
      },
      'logistic-regression': {
        completedMissions: ['log-slider', 'log-threshold', 'log-accuracy'],
        quizAnswers: { 'log-q1': 1, 'log-q2': 1 },
        quizSubmitted: true,
        quizScore: 2,
        reflection:
          '시그모이드 함수를 쓰면 결과가 0~100% 확률로 나와서 합격/불합격 기준을 정하기 좋았습니다. 임계값을 0.7로 올리니 합격 판정이 더 엄격해졌습니다.',
        metricsSummary: '정확도: 92% (임계값 0.5)',
        updatedAt: new Date().toISOString(),
      },
      knn: {
        completedMissions: ['knn-place', 'knn-change-k', 'knn-boundary'],
        quizAnswers: { 'knn-q1': 1, 'knn-q2': 0 },
        quizSubmitted: true,
        quizScore: 2,
        reflection:
          'K=1일 때는 주변의 튀는 점 하나 때문에 분류가 바뀌었는데 K=5로 설정하니 경계가 매끄러워지고 안정적으로 다수결 분류가 되었습니다.',
        metricsSummary: 'K=5 (유클리드 거리)',
        updatedAt: new Date().toISOString(),
      },
      'decision-tree': {
        completedMissions: ['dt-split', 'dt-depth', 'dt-test'],
        quizAnswers: { 'dt-q1': 0, 'dt-q2': 1 },
        quizSubmitted: true,
        quizScore: 2,
        reflection:
          '스무고개처럼 당도와 크기를 차례대로 물어보며 영역을 직사각형으로 나누는 과정이 직관적이었습니다. 깊이 2에서 정확도가 94%가 되었습니다.',
        metricsSummary: '깊이 2 / 정확도 94%',
        updatedAt: new Date().toISOString(),
      },
      kmeans: {
        completedMissions: ['km-init', 'km-step', 'km-add'],
        quizAnswers: { 'km-q1': 0, 'km-q2': 0 },
        quizSubmitted: true,
        quizScore: 2,
        reflection:
          '정답 레이블이 없는 회색 점들이 중심점 이동을 4번 반복하자 3개의 뚜렷한 그룹으로 스스로 묶이는 것이 신기했습니다.',
        metricsSummary: 'K=3 (4단계 수렴 완료)',
        updatedAt: new Date().toISOString(),
      },
      perceptron: {
        completedMissions: ['pc-weights', 'pc-gate', 'pc-xor'],
        quizAnswers: { 'pc-q1': 0, 'pc-q2': 0 },
        quizSubmitted: true,
        quizScore: 2,
        reflection:
          'AND와 OR 게이트는 직선 하나로 쉽게 나뉘었지만 XOR은 직선 하나로 나눌 수 없어 은닉층을 가진 다층 퍼셉트론이 필요하다는 것을 이해했습니다.',
        metricsSummary: 'AND/OR/XOR 실습 완료',
        updatedAt: new Date().toISOString(),
      },
    },
  },
  {
    id: 'sample_10102',
    studentId: '10102',
    name: '이서연',
    schoolClass: '1학년 1반',
    submittedAt: new Date(Date.now() - 1000 * 60 * 25).toISOString(),
    missionProgressPercent: 83,
    quizTotalScore: 15,
    quizMaxScore: 18,
    reflectionCount: 5,
    algorithmDetails: {
      'linear-regression': {
        completedMissions: ['lr-adjust', 'lr-add-point', 'lr-optimal'],
        quizAnswers: { 'lr-q1': 1, 'lr-q2': 0 },
        quizSubmitted: true,
        quizScore: 2,
        reflection: '최소제곱법으로 찾은 추세선이 내가 손으로 맞춘 것보다 MSE가 더 낮게 나왔습니다.',
        metricsSummary: 'MSE: 21.0',
        updatedAt: new Date().toISOString(),
      },
      'logistic-regression': {
        completedMissions: ['log-slider', 'log-threshold', 'log-accuracy'],
        quizAnswers: { 'log-q1': 1, 'log-q2': 1 },
        quizSubmitted: true,
        quizScore: 2,
        reflection: '합격 확률이 50%가 되는 지점이 결정 경계가 된다는 것을 그래프를 통해 확인했습니다.',
        metricsSummary: '정확도: 88%',
        updatedAt: new Date().toISOString(),
      },
      knn: {
        completedMissions: ['knn-place', 'knn-change-k', 'knn-boundary'],
        quizAnswers: { 'knn-q1': 1, 'knn-q2': 0 },
        quizSubmitted: true,
        quizScore: 2,
        reflection: 'K를 홀수로 해야 동점이 안 나온다는 점이 인상 깊었습니다.',
        metricsSummary: 'K=3',
        updatedAt: new Date().toISOString(),
      },
      'decision-tree': {
        completedMissions: ['dt-split', 'dt-depth'],
        quizAnswers: { 'dt-q1': 0, 'dt-q2': 1 },
        quizSubmitted: true,
        quizScore: 2,
        reflection: '조건 기준선을 움직일 때마다 리프 노드의 불순도가 바뀌는 것을 보았습니다.',
        metricsSummary: '깊이 2 / 정확도 90%',
        updatedAt: new Date().toISOString(),
      },
      kmeans: {
        completedMissions: ['km-init', 'km-step'],
        quizAnswers: { 'km-q1': 0, 'km-q2': 0 },
        quizSubmitted: true,
        quizScore: 2,
        reflection: '비지도학습은 정답을 알려주지 않아도 거리 계산만으로 군집을 나눈다는 차이가 있습니다.',
        metricsSummary: 'K=3 수렴 완료',
        updatedAt: new Date().toISOString(),
      },
      perceptron: {
        completedMissions: ['pc-weights'],
        quizAnswers: {},
        quizSubmitted: false,
        quizScore: 0,
        reflection: '',
        metricsSummary: '가중치 실험 중',
        updatedAt: new Date().toISOString(),
      },
    },
  },
  {
    id: 'sample_10207',
    studentId: '10207',
    name: '박지훈',
    schoolClass: '1학년 2반',
    submittedAt: new Date(Date.now() - 1000 * 60 * 40).toISOString(),
    missionProgressPercent: 94,
    quizTotalScore: 16,
    quizMaxScore: 18,
    reflectionCount: 6,
    algorithmDetails: {
      'linear-regression': {
        completedMissions: ['lr-adjust', 'lr-add-point', 'lr-optimal'],
        quizAnswers: { 'lr-q1': 1, 'lr-q2': 0 },
        quizSubmitted: true,
        quizScore: 2,
        reflection: '공부 시간이 늘어날수록 예상 점수가 선형적으로 증가하는 추세선을 직접 그려보았습니다.',
        metricsSummary: 'MSE: 19.2',
        updatedAt: new Date().toISOString(),
      },
      'logistic-regression': {
        completedMissions: ['log-slider', 'log-threshold', 'log-accuracy'],
        quizAnswers: { 'log-q1': 1, 'log-q2': 1 },
        quizSubmitted: true,
        quizScore: 2,
        reflection: '임계값을 조절하면 민감하게 합격/불합격 경계가 이동하는 원리를 배웠습니다.',
        metricsSummary: '정확도: 92%',
        updatedAt: new Date().toISOString(),
      },
      knn: {
        completedMissions: ['knn-place', 'knn-change-k', 'knn-boundary'],
        quizAnswers: { 'knn-q1': 1, 'knn-q2': 0 },
        quizSubmitted: true,
        quizScore: 2,
        reflection: '맨해튼 거리와 유클리드 거리에 따라 결정 경계 모양이 조금씩 달라지는 점이 흥미로웠습니다.',
        metricsSummary: 'K=5 (맨해튼 거리)',
        updatedAt: new Date().toISOString(),
      },
      'decision-tree': {
        completedMissions: ['dt-split', 'dt-depth', 'dt-test'],
        quizAnswers: { 'dt-q1': 0, 'dt-q2': 0 },
        quizSubmitted: true,
        quizScore: 1,
        reflection: '트리 구조가 눈에 보여서 컴퓨터가 어떤 기준으로 분류했는지 설명하기 쉬웠습니다.',
        metricsSummary: '깊이 2 / 정확도 94%',
        updatedAt: new Date().toISOString(),
      },
      kmeans: {
        completedMissions: ['km-init', 'km-step', 'km-add'],
        quizAnswers: { 'km-q1': 0, 'km-q2': 0 },
        quizSubmitted: true,
        quizScore: 2,
        reflection: '군집 개수 K를 2개에서 4개로 바꾸니 데이터가 더 세밀한 그룹으로 나뉘었습니다.',
        metricsSummary: 'K=4 수렴 완료',
        updatedAt: new Date().toISOString(),
      },
      perceptron: {
        completedMissions: ['pc-weights', 'pc-gate'],
        quizAnswers: { 'pc-q1': 0, 'pc-q2': 0 },
        quizSubmitted: true,
        quizScore: 2,
        reflection: '입력에 가중치를 곱하고 편향을 더한 값이 0보다 크면 뉴런이 활성화되는 원리를 확인했습니다.',
        metricsSummary: 'AND/OR 게이트 통과',
        updatedAt: new Date().toISOString(),
      },
    },
  },
];

// 예시 학생의 점수 요약은 현재 채점 기준(체험 전용 제외)으로 다시 계산해서 사용
export const SAMPLE_SUBMISSIONS: StudentSubmissionRecord[] = RAW_SAMPLE_SUBMISSIONS.map((s) => ({
  ...s,
  ...summarizeProgress(s.algorithmDetails),
}));