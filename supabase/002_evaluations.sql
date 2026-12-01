-- =====================================================================
-- 추가 SQL: 교사 평가(채점) 저장용 표
-- 이미 schema.sql 을 실행한 프로젝트에서, SQL Editor → New query 에 붙여넣고 [Run]
-- 여러 번 실행해도 안전합니다.
-- =====================================================================

-- 학번당 평가 1건 (다시 채점하면 덮어씀). 어느 제출을 보고 채점했는지 submission_id 로 남김
create table if not exists public.evaluations (
  student_id    text primary key check (char_length(student_id) between 1 and 20),
  submission_id uuid references public.submissions (id) on delete set null,
  practice      smallint not null check (practice between 1 and 3),     -- ① 실습 수행
  concept       smallint not null check (concept between 1 and 3),      -- ② 개념 이해
  authenticity  smallint not null check (authenticity between 1 and 3), -- ③ 탐구 기록의 진정성
  memo          text not null default '' check (char_length(memo) <= 1000),
  graded_by     text not null default coalesce(auth.jwt() ->> 'email', ''),
  updated_at    timestamptz not null default now()
);

alter table public.evaluations enable row level security;

-- 교사만 읽고 쓰기 (학생은 정책이 없으므로 아무것도 못 함)
drop policy if exists "teachers manage evaluations" on public.evaluations;
create policy "teachers manage evaluations"
  on public.evaluations for all
  to authenticated
  using (public.is_teacher())
  with check (public.is_teacher());
