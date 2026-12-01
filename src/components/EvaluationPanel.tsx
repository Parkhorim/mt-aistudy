import React, { useMemo, useState } from 'react';
import { ClipboardCheck, Sparkles } from 'lucide-react';
import { StudentSubmissionRecord } from '../types/simulator';
import { SCORED_ALGORITHMS } from '../data/algorithms';
import {
  AiDraft,
  Evaluation,
  LEVEL_LABEL,
  MISSION_POINTS,
  PENALTY_OPTIONS,
  QUIZ_POINTS,
  WRITING_LEVELS,
  WRITING_PER_ALG,
  WRITING_POINTS,
  WritingLevel,
  isLegacyEvaluation,
  missionScoreOf,
  quizScoreOf,
  suggestGrades,
  totalOf,
  writingScoreOf,
} from '../utils/grading';
import { requestAiGrade, saveEvaluation } from '../utils/storage';
import { isSupabaseConfigured } from '../lib/supabase';

interface Props {
  record: StudentSubmissionRecord; // 지금 상세 보기에 열린 제출
  history: StudentSubmissionRecord[]; // 같은 학번의 모든 제출 (최신순)
  saved?: Evaluation; // 저장된 평가
  isSample: boolean;
  onSaved: (ev: Evaluation) => void;
}

export const EvaluationPanel: React.FC<Props> = ({ record, history, saved, isSample, onSaved }) => {
  const suggestion = useMemo(() => suggestGrades(record, history), [record, history]);
  const usable = saved && !isLegacyEvaluation(saved) ? saved : undefined;

  const [writing, setWriting] = useState<Record<string, WritingLevel>>(() => {
    const init: Record<string, WritingLevel> = {};
    for (const a of SCORED_ALGORITHMS) {
      init[a.id] = usable?.writing?.[a.id] ?? suggestion.writing[a.id].score;
    }
    return init;
  });
  const [penalty, setPenalty] = useState<number>(usable ? usable.penalty : suggestion.penalty);
  const [memo, setMemo] = useState<string>(saved?.memo ?? '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // 미션·퀴즈는 지금 보는 제출에서 자동 계산
  const missionScore = missionScoreOf(record);
  const quizScore = quizScoreOf(record);
  const writingScore = writingScoreOf(writing, penalty);
  const total = totalOf({ writing, penalty, missionScore, quizScore });

  // AI 채점 초안 (저장되지 않음)
  const [aiDraft, setAiDraft] = useState<AiDraft | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string>('');
  const aiAvailable = isSupabaseConfigured && !isSample;

  const handleAi = async () => {
    setAiLoading(true);
    setAiError('');
    const res = await requestAiGrade(record.id);
    setAiLoading(false);
    if (res.ok && res.draft) setAiDraft(res.draft);
    else setAiError(res.error || 'AI 채점에 실패했습니다.');
  };

  const applyAiGrades = () => {
    if (!aiDraft) return;
    setWriting((prev) => {
      const next = { ...prev };
      for (const a of SCORED_ALGORITHMS) {
        const d = aiDraft.writing[a.id];
        if (d) next[a.id] = d.score;
      }
      return next;
    });
    if (!memo.trim() && aiDraft.overallComment) setMemo(`[AI 초안] ${aiDraft.overallComment}`);
  };

  const gradedSubmission = saved?.submissionId
    ? history.find((r) => r.id === saved.submissionId)
    : undefined;
  const gradedOther = !!usable && usable.submissionId !== record.id;

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    const res = await saveEvaluation({
      studentId: record.studentId,
      submissionId: record.id,
      writing,
      penalty,
      missionScore,
      quizScore,
      memo: memo.trim(),
    });
    setSaving(false);
    if (res.ok && res.evaluation) {
      onSaved(res.evaluation);
      setMessage({ ok: true, text: `저장했습니다 · 총점 ${totalOf(res.evaluation)}/100점` });
    } else {
      setMessage({ ok: false, text: `저장 실패: ${res.error}` });
    }
  };

  const perAlg = WRITING_PER_ALG;
  const pts = (level: WritingLevel) => Math.round((level / 10) * perAlg * 10) / 10;

  return (
    <div className="p-4 rounded-xl border border-emerald-300 bg-emerald-50/60 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold text-emerald-900 text-sm">
          <ClipboardCheck className="w-4 h-4" />
          평가 (서술형 {WRITING_POINTS} · 미션 {MISSION_POINTS} · 퀴즈 {QUIZ_POINTS} = 100점)
        </div>
        <span className="text-xs font-bold text-emerald-900 bg-white border border-emerald-300 px-2.5 py-1 rounded-full">
          총점 {total} / 100점
        </span>
      </div>

      <p className="text-[11px] text-slate-600">
        {usable
          ? `저장된 평가를 불러왔습니다 (${new Date(usable.updatedAt).toLocaleString('ko-KR')}${
              usable.gradedBy ? ` · ${usable.gradedBy}` : ''
            }).`
          : '아직 저장하지 않았습니다. 앱이 계산한 추천 단계가 미리 선택되어 있으니, 서술형을 읽고 확인한 뒤 저장하세요.'}
      </p>
      {saved && isLegacyEvaluation(saved) && (
        <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
          이전 9점(상·중·하) 방식으로 매긴 평가가 있습니다
          {saved.legacy
            ? ` (실습 ${saved.legacy.practice} · 개념 ${saved.legacy.concept} · 진정성 ${saved.legacy.authenticity})`
            : ''}
          . 100점 방식으로 다시 저장해 주세요.
        </p>
      )}
      {gradedOther && (
        <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
          이 평가는{' '}
          {gradedSubmission
            ? `${new Date(gradedSubmission.submittedAt).toLocaleString('ko-KR')} 제출`
            : '지금 보는 것과 다른 제출'}
          을 보고 매긴 것입니다. 저장하면 지금 보는 제출 기준으로 바뀝니다.
        </p>
      )}

      {/* 자동 점수 */}
      <div className="grid grid-cols-2 gap-2">
        <div className="p-3 rounded-lg bg-white border border-slate-200">
          <div className="text-[11px] text-slate-500">미션 (자동)</div>
          <div className="text-sm font-extrabold text-slate-900">
            {missionScore} / {MISSION_POINTS}점
          </div>
          <div className="text-[11px] text-slate-500">미션 달성률 {record.missionProgressPercent}%</div>
        </div>
        <div className="p-3 rounded-lg bg-white border border-slate-200">
          <div className="text-[11px] text-slate-500">퀴즈 (자동)</div>
          <div className="text-sm font-extrabold text-slate-900">
            {quizScore} / {QUIZ_POINTS}점
          </div>
          <div className="text-[11px] text-slate-500">
            정답 {record.quizTotalScore}/{record.quizMaxScore}
          </div>
        </div>
      </div>

      {/* AI 초안 */}
      <div className="p-3 rounded-lg bg-violet-50 border border-violet-200 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAi}
            disabled={!aiAvailable || aiLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-xs font-bold transition cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {aiLoading ? 'AI가 서술형을 읽는 중… (10~40초)' : aiDraft ? 'AI 초안 다시 받기' : 'AI 초안 받기'}
          </button>
          {aiDraft && (
            <button
              type="button"
              onClick={applyAiGrades}
              className="px-3 py-1.5 rounded-lg bg-white border border-violet-400 text-violet-800 text-xs font-bold hover:bg-violet-100 transition cursor-pointer"
            >
              AI 점수 모두 적용
            </button>
          )}
        </div>
        <p className="text-[11px] text-violet-900">
          {aiAvailable
            ? 'AI가 알고리즘별 서술형을 읽고 충실도 단계·이유·근거 문장을 제안합니다. 학번·이름은 보내지 않으며, 초안은 저장되지 않습니다.'
            : isSample
            ? '예시 데이터에는 AI 채점을 쓰지 않습니다.'
            : 'AI 채점은 Supabase에 연결된 배포 사이트에서만 쓸 수 있습니다.'}
        </p>
        {aiError && (
          <p role="alert" className="text-[11px] font-bold text-rose-700">
            {aiError}
          </p>
        )}
        {aiDraft?.overallComment && (
          <p className="text-[11px] text-slate-700">
            <span className="font-bold text-violet-900">AI 종합 의견 · </span>
            {aiDraft.overallComment}
          </p>
        )}
      </div>

      {/* 서술형 */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-xs font-bold text-slate-900">
          서술형 충실도 (알고리즘마다 {perAlg}점 · 6단계)
        </span>
        <span className="text-xs font-bold text-emerald-900">
          서술형 {writingScore} / {WRITING_POINTS}점
        </span>
      </div>
      <details className="text-[11px] text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-2">
        <summary className="cursor-pointer font-bold text-slate-700">단계별 기준 보기</summary>
        <ul className="mt-1.5 space-y-0.5">
          {WRITING_LEVELS.map((l) => (
            <li key={l.score}>
              <span className="font-bold text-slate-800">
                {l.label} ({pts(l.score)}점)
              </span>{' '}
              · {l.guide}
            </li>
          ))}
        </ul>
      </details>

      <div className="space-y-2">
        {SCORED_ALGORITHMS.map((a) => {
          const s = suggestion.writing[a.id];
          const ai = aiDraft?.writing[a.id];
          const id = `writing-${record.id}-${a.id}`;
          const current = writing[a.id];
          return (
            <div key={a.id} className="p-3 rounded-lg bg-white border border-slate-200 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900" id={id}>
                  {a.name}{' '}
                  <span className="font-normal text-slate-500">
                    {pts(current)}/{perAlg}점
                  </span>
                </span>
                <div className="flex flex-wrap gap-1" role="radiogroup" aria-labelledby={id}>
                  {WRITING_LEVELS.map((l) => {
                    const on = current === l.score;
                    return (
                      <button
                        key={l.score}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setWriting((prev) => ({ ...prev, [a.id]: l.score }))}
                        title={l.guide}
                        className={`px-2 py-1 rounded-md text-[11px] font-bold border transition cursor-pointer ${
                          on
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white border-slate-300 text-slate-600 hover:border-emerald-400'
                        }`}
                      >
                        {l.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <p className="text-[11px] text-slate-600">
                <span className="font-bold text-slate-700">추천 {LEVEL_LABEL[s.score]}</span> · {s.reason}
              </p>
              {ai && (
                <p className="text-[11px] text-violet-900 bg-violet-50 border border-violet-100 rounded px-2 py-1">
                  <span className="font-bold">AI 초안 {LEVEL_LABEL[ai.score]}</span> · {ai.reason}
                  {ai.evidence && <span className="block text-violet-700">근거: “{ai.evidence}”</span>}
                </p>
              )}
              <p className="text-[11px] text-slate-500">
                기준: {WRITING_LEVELS.find((l) => l.score === current)?.guide}
              </p>
            </div>
          );
        })}
      </div>

      {/* 붙여넣기 감점 */}
      <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-900" id={`penalty-${record.id}`}>
            붙여넣기 감점 (서술형에서 뺌)
          </span>
          <div className="flex gap-1" role="radiogroup" aria-labelledby={`penalty-${record.id}`}>
            {PENALTY_OPTIONS.map((p) => {
              const on = penalty === p;
              return (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setPenalty(p)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition cursor-pointer ${
                    on
                      ? 'bg-rose-600 border-rose-600 text-white'
                      : 'bg-white border-slate-300 text-slate-600 hover:border-rose-400'
                  }`}
                >
                  {p === 0 ? '없음' : `−${p}점`}
                </button>
              );
            })}
          </div>
        </div>
        <p className="text-[11px] text-slate-600">
          <span className="font-bold text-slate-700">
            추천 {suggestion.penalty === 0 ? '없음' : `−${suggestion.penalty}점`}
          </span>{' '}
          · {suggestion.penaltyReason}
        </p>
      </div>

      <label className="block text-xs font-bold text-slate-700" htmlFor={`memo-${record.id}`}>
        메모 (학생에게 보이지 않음)
      </label>
      <textarea
        id={`memo-${record.id}`}
        rows={2}
        value={memo}
        maxLength={1000}
        onChange={(e) => setMemo(e.target.value)}
        placeholder="예: K-최근접 이웃은 k를 바꾼 결과를 수치로 잘 설명함"
        className="w-full rounded-lg border border-slate-200 p-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
      />

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || isSample}
          className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold transition cursor-pointer"
        >
          {saving ? '저장 중...' : usable ? '평가 다시 저장' : '평가 저장'}
        </button>
        {isSample && <span className="text-[11px] text-slate-500">예시 데이터는 저장하지 않습니다.</span>}
        {message && (
          <span
            role="status"
            className={`text-[11px] font-bold ${message.ok ? 'text-emerald-700' : 'text-rose-700'}`}
          >
            {message.text}
          </span>
        )}
      </div>
    </div>
  );
};
