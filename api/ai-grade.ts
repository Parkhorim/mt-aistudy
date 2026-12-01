/**
 * 교사용 AI 채점 초안 (Vercel 서버 함수)
 *
 * - 학생 화면에서는 호출할 수 없음: 교사 로그인 토큰으로 is_teacher() 를 확인
 * - 제출 기록은 교사 권한(RLS)으로 읽음
 * - Claude 에게는 학번·이름을 보내지 않고, 점수와 서술형 내용만 보냄
 * - 결과는 "초안"일 뿐이며 저장하지 않음 (교사가 확인 후 평가 칸에서 저장)
 *
 * 필요한 Vercel 환경변수: ANTHROPIC_API_KEY (+ 이미 있는 VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY)
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

// Node 의 process.env (프로젝트에 @types/node 가 없어서 필요한 부분만 선언)
declare const process: { env: Record<string, string | undefined> };

// 점수에 들어가는 알고리즘 (인공신경망·퍼셉트론은 체험 전용이라 제외)
const SCORED: Record<string, string> = {
  'linear-regression': '선형 회귀',
  'logistic-regression': '로지스틱 회귀',
  knn: 'K-최근접 이웃',
  'decision-tree': '의사결정트리',
  kmeans: 'K-평균 군집화',
};

const RUBRIC = `평가 항목과 기준 (상 3 · 중 2 · 하 1)

① 실습 수행
- 상: 미션 80% 이상, 바꾼 조건과 결과(숫자·모양)를 구체적으로 씀
- 중: 미션 50% 이상, 결과를 썼지만 막연함
- 하: 미션 50% 미만이거나 실습 내용이 거의 없음

② 개념 이해
- 상: 퀴즈 80% 이상, 결과가 왜 그렇게 나왔는지 원리로 설명
- 중: 퀴즈 50% 이상, 개념을 썼지만 설명이 부족함
- 하: 퀴즈 50% 미만이거나 개념 오류가 있음

③ 탐구 기록의 진정성
- 상: 자기 실험값을 근거로 자기 말로 씀, 붙여넣기 없음
- 중: 내용은 맞지만 일반적인 설명 위주
- 하: 붙여넣기 기록이 있거나 실험과 무관한 글`;

const SYSTEM = `당신은 고등학교 정보 교사의 수행평가 채점을 돕는 보조자입니다.
학생이 기계학습 시뮬레이터로 실습한 뒤 쓴 서술형 기록을 주어진 기준표로 읽고, 항목별 추천 등급의 초안을 만듭니다.
최종 등급은 교사가 정하므로, 교사가 빨리 확인할 수 있게 이유를 짧고 구체적으로 쓰세요.

- 근거(evidence)에는 학생이 실제로 쓴 문장을 짧게 그대로 인용하세요. 인용할 문장이 없으면 "인용할 내용 없음"이라고 쓰세요.
- 서술형이 비어 있거나 매우 짧으면 그 사실을 이유에 적고 낮은 등급을 주세요.
- 글이 AI로 쓰였는지는 판정하지 마세요. 붙여넣기 기록은 사실로만 반영하고, 자기 글을 옮긴 경우일 수 있으니 교사 확인이 필요하다고 적으세요.
- 이유와 종합 의견은 한국어 존댓말로, 각각 두 문장 이내로 쓰세요.`;

const Criterion = z.object({
  grade: z.enum(['상', '중', '하']),
  reason: z.string(),
  evidence: z.string(),
});

const GradeDraft = z.object({
  practice: Criterion,
  concept: Criterion,
  authenticity: Criterion,
  overall_comment: z.string(),
});

const GRADE_NUM = { 상: 3, 중: 2, 하: 1 } as const;

type NoteStats = { pasteCount?: number; pastedChars?: number };
type Progress = {
  completedMissions?: string[];
  quizScore?: number;
  reflection?: string;
  practiceNote?: string;
  learnedNote?: string;
  writingStats?: Record<string, NoteStats>;
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

/** 학번·이름 없이 Claude 에게 보낼 내용 */
function buildStudentText(row: {
  mission_progress_percent: number;
  quiz_total_score: number;
  quiz_max_score: number;
  algorithm_details: Record<string, Progress>;
}): { text: string; pasteCount: number; pastedChars: number } {
  let pasteCount = 0;
  let pastedChars = 0;
  const parts: string[] = [];
  for (const [id, name] of Object.entries(SCORED)) {
    const p = row.algorithm_details?.[id] ?? {};
    for (const s of Object.values(p.writingStats ?? {})) {
      pasteCount += s?.pasteCount ?? 0;
      pastedChars += s?.pastedChars ?? 0;
    }
    const split = p.practiceNote !== undefined || p.learnedNote !== undefined;
    const notes = split
      ? `  실습해 본 내용: ${(p.practiceNote ?? '').trim() || '(작성 안 함)'}\n  알게 된 내용: ${
          (p.learnedNote ?? '').trim() || '(작성 안 함)'
        }`
      : `  탐구 소감: ${(p.reflection ?? '').trim() || '(작성 안 함)'}`;
    parts.push(
      `[${name}] 미션 ${p.completedMissions?.length ?? 0}/3, 퀴즈 ${p.quizScore ?? 0}/3\n${notes}`
    );
  }
  const quizPct = row.quiz_max_score > 0 ? Math.round((row.quiz_total_score / row.quiz_max_score) * 100) : 0;
  const text = [
    `전체 미션 달성률: ${row.mission_progress_percent}%`,
    `퀴즈: ${row.quiz_total_score}/${row.quiz_max_score} (${quizPct}%)`,
    `붙여넣기 기록(금지 공지 후): ${pasteCount}회, ${pastedChars}자`,
    '',
    ...parts,
  ].join('\n');
  return { text, pasteCount, pastedChars };
}

export async function POST(request: Request): Promise<Response> {
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const supabaseKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey) {
    return json(500, { error: '서버에 Supabase 설정이 없습니다.' });
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return json(500, {
      error: 'AI 채점을 쓰려면 Vercel 환경변수 ANTHROPIC_API_KEY 를 등록하고 다시 배포하세요.',
    });
  }

  const auth = request.headers.get('authorization') ?? '';
  if (!auth.startsWith('Bearer ')) {
    return json(401, { error: '교사 로그인이 필요합니다.' });
  }

  let submissionId = '';
  try {
    const body = (await request.json()) as { submissionId?: unknown };
    submissionId = typeof body.submissionId === 'string' ? body.submissionId : '';
  } catch {
    // 아래에서 처리
  }
  if (!/^[0-9a-f-]{36}$/i.test(submissionId)) {
    return json(400, { error: '제출 기록 ID가 올바르지 않습니다.' });
  }

  // 교사 본인의 로그인 토큰으로 Supabase 접근 (RLS 그대로 적용)
  const supabase = createClient(supabaseUrl, supabaseKey, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: isTeacher, error: teacherError } = await supabase.rpc('is_teacher');
  if (teacherError || isTeacher !== true) {
    return json(403, { error: '교사 명단에 있는 계정만 AI 채점을 쓸 수 있습니다.' });
  }

  const { data: row, error: rowError } = await supabase
    .from('submissions')
    .select('mission_progress_percent, quiz_total_score, quiz_max_score, algorithm_details')
    .eq('id', submissionId)
    .maybeSingle();
  if (rowError) return json(500, { error: `제출 기록을 읽지 못했습니다: ${rowError.message}` });
  if (!row) return json(404, { error: '제출 기록을 찾지 못했습니다.' });

  const student = buildStudentText(row);
  const client = new Anthropic();

  try {
    const response = await client.beta.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      output_config: { effort: 'medium', format: betaZodOutputFormat(GradeDraft) },
      messages: [
        {
          role: 'user',
          content: `${RUBRIC}\n\n아래 학생 기록을 위 기준으로 채점한 초안을 만들어 주세요.\n\n<학생기록>\n${student.text}\n</학생기록>`,
        },
      ],
    });

    if (response.stop_reason === 'refusal') {
      return json(502, { error: 'AI가 이 기록의 채점을 거절했습니다. 직접 채점해 주세요.' });
    }
    const draft = response.parsed_output;
    if (!draft) {
      return json(502, { error: 'AI 응답을 읽지 못했습니다. 다시 시도해 주세요.' });
    }

    const toResult = (c: z.infer<typeof Criterion>) => ({
      grade: GRADE_NUM[c.grade],
      reason: c.reason,
      evidence: c.evidence,
    });
    return json(200, {
      practice: toResult(draft.practice),
      concept: toResult(draft.concept),
      authenticity: toResult(draft.authenticity),
      overallComment: draft.overall_comment,
      model: response.model,
      usage: {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      },
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      return json(500, { error: 'ANTHROPIC_API_KEY 가 올바르지 않습니다. Vercel 환경변수를 확인하세요.' });
    }
    if (err instanceof Anthropic.RateLimitError) {
      return json(429, { error: 'AI 요청이 너무 많습니다. 잠시 후 다시 시도하세요.' });
    }
    if (err instanceof Anthropic.APIError) {
      return json(502, { error: `AI 요청 오류 (${err.status ?? '알 수 없음'}): ${err.message}` });
    }
    return json(500, { error: 'AI 채점 중 알 수 없는 오류가 났습니다.' });
  }
}
