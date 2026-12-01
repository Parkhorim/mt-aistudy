-- =====================================================================
-- 추가 SQL: 평가를 100점 배점으로 바꾸기 (서술형 50 · 미션 30 · 퀴즈 20)
-- 002_evaluations.sql 을 실행한 프로젝트에서, SQL Editor → New query 에 붙여넣고 [Run]
-- 여러 번 실행해도 안전합니다. 이전 9점(상·중·하) 평가는 그대로 남고, 화면에서 "다시 채점"으로 표시됩니다.
-- =====================================================================

-- 이전 3항목(상·중·하)은 새 평가에서 비워 둠
alter table public.evaluations alter column practice drop not null;
alter table public.evaluations alter column concept drop not null;
alter table public.evaluations alter column authenticity drop not null;

-- 서술형: 알고리즘별 충실도 점수 {"linear-regression": 8, ...} (각 10점 만점, 0·2·4·6·8·10)
alter table public.evaluations add column if not exists writing jsonb;
-- 붙여넣기 감점 (서술형에서 뺌)
alter table public.evaluations add column if not exists penalty smallint not null default 0
  check (penalty between 0 and 50);
-- 채점한 제출 기준 자동 점수와 합계 (DB 에서 바로 볼 수 있게 저장)
alter table public.evaluations add column if not exists mission_score numeric(4,1)
  check (mission_score between 0 and 30);
alter table public.evaluations add column if not exists quiz_score numeric(4,1)
  check (quiz_score between 0 and 20);
alter table public.evaluations add column if not exists writing_score numeric(4,1)
  check (writing_score between 0 and 50);
alter table public.evaluations add column if not exists total_score numeric(5,1)
  check (total_score between 0 and 100);
