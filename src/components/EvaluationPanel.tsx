import React, { useMemo, useState } from 'react';
import { ClipboardCheck, Sparkles } from 'lucide-react';
import { StudentSubmissionRecord } from '../types/simulator';
import {
  AiDraft,
  CRITERIA,
  CriterionKey,
  Evaluation,
  Grade,
  GRADE_LABEL,
  suggestGrades,
  totalOf,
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

const GRADES: Grade[] = [3, 2, 1];

export const EvaluationPanel: React.FC<Props> = ({ record, history, saved, isSample, onSaved }) => {
  const suggestion = useMemo(() => suggestGrades(record, history), [record, history]);
  const [grades, setGrades] = useState<Record<CriterionKey, Grade>>(() =>
    saved
      ? { practice: saved.practice, concept: saved.concept, authenticity: saved.authenticity }
      : {
          practice: suggestion.practice.grade,
          concept: suggestion.concept.grade,
          authenticity: suggestion.authenticity.grade,
        }
  );
  const [memo, setMemo] = useState<string>(saved?.memo ?? '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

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
    setGrades({
      practice: aiDraft.practice.grade,
      concept: aiDraft.concept.grade,
      authenticity: aiDraft.authenticity.grade,
    });
    if (!memo.trim() && aiDraft.overallComment) setMemo(`[AI 초안] ${aiDraft.overallComment}`);
  };

  const gradedSubmission = saved?.submissionId
    ? history.find((r) => r.id === saved.submissionId)
    : undefined;
  const gradedOther = !!saved && saved.submissionId !== record.id;

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    const res = await saveEvaluation({
      studentId: record.studentId,
      submissionId: record.id,
      practice: grades.practice,
      concept: grades.concept,
      authenticity: grades.authenticity,
      memo: memo.trim(),
    });
    setSaving(false);
    if (res.ok && res.evaluation) {
      onSaved(res.evaluation);
      setMessage({ ok: true, text: `저장했습니다 · 합계 ${totalOf(res.evaluation)}/9점` });
    } else {
      setMessage({ ok: false, text: `저장 실패: ${res.error}` });
    }
  };

  return (
    <div className="p-4 rounded-xl border border-emerald-300 bg-emerald-50/60 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold text-emerald-900 text-sm">
          <ClipboardCheck className="w-4 h-4" />
          평가 (상 3 · 중 2 · 하 1, 합계 9점)
        </div>
        <span className="text-xs font-bold text-emerald-900 bg-white border border-emerald-300 px-2.5 py-1 rounded-full">
          합계 {totalOf(grades)} / 9점
        </span>
      </div>

      <p className="text-[11px] text-slate-600">
        {saved
          ? `저장된 평가를 불러왔습니다 (${new Date(saved.updatedAt).toLocaleString('ko-KR')}${
              saved.gradedBy ? ` · ${saved.gradedBy}` : ''
            }).`
          : '아직 저장하지 않았습니다. 앱이 계산한 추천 등급이 미리 선택되어 있으니, 서술형을 읽고 확인한 뒤 저장하세요.'}
      </p>
      {gradedOther && (
        <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
          이 평가는 {gradedSubmission
            ? `${new Date(gradedSubmission.submittedAt).toLocaleString('ko-KR')} 제출`
            : '지금 보는 것과 다른 제출'}
          을 보고 매긴 것입니다. 저장하면 지금 보는 제출 기준으로 바뀝니다.
        </p>
      )}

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
              AI 등급 모두 적용
            </button>
          )}
        </div>
        <p className="text-[11px] text-violet-900">
          {aiAvailable
            ? 'Claude가 서술형까지 읽고 항목별 등급·이유·근거 문장을 제안합니다. 학번·이름은 보내지 않으며, 초안은 저장되지 않습니다.'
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

      <div className="space-y-2.5">
        {CRITERIA.map((c) => {
          const s = suggestion[c.key];
          const ai = aiDraft?.[c.key];
          const id = `grade-${record.id}-${c.key}`;
          return (
            <div key={c.key} className="p-3 rounded-lg bg-white border border-slate-200 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900" id={id}>
                  {c.label}
                </span>
                <div className="flex gap-1" role="radiogroup" aria-labelledby={id}>
                  {GRADES.map((g) => {
                    const on = grades[c.key] === g;
                    return (
                      <button
                        key={g}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setGrades((prev) => ({ ...prev, [c.key]: g }))}
                        title={c.guide[g]}
                        className={`px-3 py-1 rounded-md text-xs font-bold border transition cursor-pointer ${
                          on
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white border-slate-300 text-slate-600 hover:border-emerald-400'
                        }`}
                      >
                        {GRADE_LABEL[g]} {g}
                      </button>
                    );
                  })}
                </div>
              </div>
              <p className="text-[11px] text-slate-600">
                <span className="font-bold text-slate-700">추천 {GRADE_LABEL[s.grade]}</span> · {s.reason}
              </p>
              {ai && (
                <p className="text-[11px] text-violet-900 bg-violet-50 border border-violet-100 rounded px-2 py-1">
                  <span className="font-bold">AI 초안 {GRADE_LABEL[ai.grade]}</span> · {ai.reason}
                  {ai.evidence && <span className="block text-violet-700">근거: “{ai.evidence}”</span>}
                </p>
              )}
              <p className="text-[11px] text-slate-500">기준: {c.guide[grades[c.key]]}</p>
            </div>
          );
        })}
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
        placeholder="예: ② 개념 설명은 좋으나 실험값 근거가 부족함"
        className="w-full rounded-lg border border-slate-200 p-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
      />

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || isSample}
          className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold transition cursor-pointer"
        >
          {saving ? '저장 중...' : saved ? '평가 다시 저장' : '평가 저장'}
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
