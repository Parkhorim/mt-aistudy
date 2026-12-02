# 문태고 고1 정보 · 기계학습 알고리즘 인터랙티브 시뮬레이터

문태고등학교 1학년 정보 수업용 웹 시뮬레이터입니다. 학생은 기계학습 알고리즘 6가지를 직접 조작하며 미션·퀴즈·서술형 기록을 하고, 결과를 **Supabase(PostgreSQL DB)** 에 제출합니다. 교사는 실시간 현황판에서 제출물을 확인하고 100점 만점으로 평가합니다.

- 배포 주소: <https://mt-aistudy.vercel.app>
- 원본: [twhorim/aistudy01](https://github.com/twhorim/aistudy01) (구글 시트 저장 버전)을 Supabase 저장 방식으로 바꾼 버전
- 제품 요구사항 문서: [PRD.md](PRD.md)

## 1. 주요 기능

**학생 화면**
- 알고리즘 6가지 실습: 선형 회귀, 로지스틱 회귀, K-최근접 이웃, 의사결정트리, K-평균 군집화, 인공신경망(퍼셉트론)
- 알고리즘마다 미션 3개, 퀴즈 3개, 서술형 두 칸(**① 실습해 본 내용**, **② 알게 된 내용**)
- 인공신경망은 **체험 미션 전용**이라 점수에서 제외
- 서술형에는 "복사·붙여넣기 하지 마세요" 공지를 보여 주지만 붙여넣기 자체는 막지 않고, 붙여넣은 횟수·글자 수와 작성 과정을 조용히 기록 (교사 확인용)
- 학번·이름 입력 후 **[수행 결과 제출하기]**. 다시 제출하면 이력이 모두 남음

**교사 화면** (우측 상단 **[교사용 관리]**)
- 교사 이메일 로그인 + 교사 명단 확인, 학생이 제출하면 자동 갱신(Realtime)
- 학생별 미션 달성률, 퀴즈 점수, 서술형 작성 수, 배지(🔁 제출 N회, ⚠ 이름 다름, 📋 붙여넣기, ⚠ 작성 과정 확인)
- **상세/소감**: 제출 이력 전환, 칸별 서술형과 작성 과정, 평가 입력, AI 채점 초안
- **엑셀(CSV) 채점표 다운로드**(전체 자료)와 **평가 결과만 다운로드**(학번순 성적표)
- 두 번 눌러 삭제 (해당 학생 평가도 함께 삭제)

## 2. 평가 (100점)

| 영역 | 배점 | 방법 |
|---|---|---|
| 서술형 | 50점 | 점수 대상 알고리즘 5개 × 10점. 알고리즘마다 충실도 6단계를 교사가 선택 |
| 미션 | 30점 | 완료한 미션 비율로 자동 계산 (미션 1개 = 2점) |
| 퀴즈 | 20점 | 정답 비율로 자동 계산 (소수 첫째 자리) |

서술형 충실도 6단계 (알고리즘별 10점)

| 단계 | 점수 | 기준 |
|---|---|---|
| 매우 우수 | 10 | 바꾼 조건과 결과(수치·모양)를 구체적으로 쓰고, 그 결과가 나온 원리를 정확히 설명함 |
| 우수 | 8 | 두 칸 모두 구체적이지만 실험값 근거나 원리 설명 중 하나가 약함 |
| 보통 | 6 | 두 칸 모두 썼지만 일반적이고 막연한 설명 위주 |
| 미흡 | 4 | 한 칸만 의미 있게 썼거나, 개념 오류가 있음 |
| 매우 미흡 | 2 | 한두 문장 수준의 형식적인 기록, 실험과 관련이 적음 |
| 미작성 | 0 | 두 칸 모두 비었거나 내용이 없음 |

- 앱이 글 길이·두 칸 작성 여부·실험값(숫자) 포함 여부로 단계를 먼저 추천하고, 교사가 글을 읽고 확정합니다.
- 붙여넣기 기록이 있으면 **붙여넣기 감점**(없음·−2·−5·−10점, 추천 −5점)을 서술형에서 뺍니다. 서술형은 0점 아래로 내려가지 않습니다.
- 학생이 다시 제출하면 목록에 "이전 제출 기준"이 표시됩니다. 예전 9점(상·중·하) 방식 평가는 "다시 채점"으로 표시됩니다.

## 3. Supabase 설정 (처음 한 번, 약 10분)

1. **프로젝트 만들기:** <https://supabase.com> 에서 **New project** (무료 플랜, 지역 `Northeast Asia (Seoul)` 권장)
2. **테이블과 보안 정책:** **SQL Editor → New query** 에 [`supabase/schema.sql`](supabase/schema.sql) 전체를 붙여넣고 **Run**
   - 이미 예전 버전을 설치했다면 [`002_evaluations.sql`](supabase/002_evaluations.sql), [`003_evaluations_100.sql`](supabase/003_evaluations_100.sql) 을 차례로 실행 (여러 번 실행해도 안전)
3. **교사 계정:** **Authentication → Users → Add user** 에서 교사 이메일 계정을 만들고(*Auto Confirm User* 체크), SQL Editor에서 교사 명단에 등록
   ```sql
   insert into public.teachers (email) values ('선생님이메일@school.kr');
   ```
   (권장) **Authentication → Sign In / Providers** 에서 *Allow new users to sign up* 끄기
4. **연결 정보:** 상단 **Connect** 또는 **Project Settings → API Keys** 에서 Project URL과 **Publishable key**(`sb_publishable_...`) 복사
   - ⚠️ `secret` / `service_role` 키는 절대 쓰지 마세요. 노출되면 모든 보안 정책이 무시됩니다.

## 4. 실행과 배포

로컬 실행 ([Node.js LTS](https://nodejs.org/) 필요):

```bash
npm install
npm run dev
```

`.env.example` 을 `.env` 로 복사해 값을 채웁니다. `.env` 가 없으면 **체험 모드**(이 브라우저에만 저장, 교사 PIN `8688`)로 동작합니다.

```
VITE_SUPABASE_URL=https://xxxxxxxx.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Vercel 배포: GitHub `main` 에 푸시하면 자동 배포됩니다. **Settings → Environment Variables** 에 아래 값을 등록합니다.

| 변수 | 필수 | 설명 |
|---|---|---|
| `VITE_SUPABASE_URL` | ✅ | Supabase Project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | ✅ | Publishable key (예전 anon key는 `VITE_SUPABASE_ANON_KEY`) |
| `GEMINI_API_KEY` | AI 채점 시 | [Google AI Studio](https://aistudio.google.com) 키. *Sensitive* 로 등록 |
| `GEMINI_MODEL` | 선택 | 먼저 쓸 Gemini 모델 (예: `gemini-3.5-flash`). 실패하면 다른 Flash 모델로 자동 전환 |
| `ANTHROPIC_API_KEY` | 선택 | Claude로 채점할 때 (`GEMINI_API_KEY` 가 없을 때만 사용) |

## 5. AI 채점 초안 (선택)

교사 상세 보기의 **AI 초안 받기**를 누르면 AI가 알고리즘별 서술형을 읽고 충실도 단계·이유·근거 문장을 제안합니다. **AI 점수 모두 적용**으로 한꺼번에 반영할 수 있고, 최종 점수는 교사가 확인해 저장합니다.

- 서버 함수 `api/ai-grade.ts` 에서만 키를 쓰며, 교사 명단에 있는 계정으로 로그인했을 때만 동작합니다.
- **보내는 내용:** 미션·퀴즈 결과, 서술형, 붙여넣기 횟수. **학번과 이름은 보내지 않습니다.** 초안은 저장되지 않습니다.
- Gemini는 요청마다 40초 제한, 전체 100초 안에 후보 모델을 차례로 시도합니다.
- **Gemini 무료 등급 주의:** 보낸 내용이 Google 서비스 개선에 쓰일 수 있습니다. 실제 학생 글에는 유료 등급을 쓰거나 약관과 학교 지침을 먼저 확인하세요.
- AI는 글이 AI로 쓰였는지 판정하지 않습니다.

## 6. 데이터 확인·백업

- **Table Editor → submissions**: 모든 제출 (다시 제출도 한 줄씩). `algorithm_details` 열(JSON)에 알고리즘별 미션·퀴즈·서술형·작성 기록이 있습니다.
- **Table Editor → evaluations**: 학번당 평가 1건 (`writing` 알고리즘별 단계, `penalty`, `mission_score`, `quiz_score`, `writing_score`, `total_score`, `memo`)
- 각 표의 **Export → CSV** 로 내려받을 수 있습니다.

| 표 | 학생(비로그인) | 교사 명단 계정 |
|---|---|---|
| `submissions` | 제출(INSERT)만 | 조회·삭제 |
| `evaluations` | 접근 불가 | 조회·저장·삭제 |
| `teachers` | 접근 불가 | `is_teacher()` 함수로만 확인 |

## 7. 주요 파일

| 파일 | 역할 |
|---|---|
| `supabase/schema.sql` | 표, 교사 명단, `is_teacher()`, RLS 정책, Realtime, 평가 칸 (처음 설치용 전체) |
| `supabase/002_evaluations.sql`, `003_evaluations_100.sql` | 기존 설치에 평가 표·100점 칸 추가 |
| `src/lib/supabase.ts` | Supabase 클라이언트 (환경변수가 없으면 체험 모드) |
| `src/data/algorithms.ts` | 알고리즘별 미션·퀴즈, 점수 대상(`SCORED_ALGORITHMS`) |
| `src/utils/storage.ts` | 제출·조회·삭제, 평가 저장, AI 채점 요청 |
| `src/utils/writingCheck.ts` | 서술형 두 칸, 붙여넣기·작성 과정 신호 |
| `src/utils/grading.ts` | 100점 배점, 서술형 6단계, 추천 점수 계산 |
| `src/components/ChecklistQuizPanel.tsx` | 학생 미션·퀴즈·서술형 입력 |
| `src/components/TeacherAdminDashboard.tsx` | 교사 로그인, 현황판, CSV |
| `src/components/EvaluationPanel.tsx` | 평가 입력과 AI 초안 |
| `api/ai-grade.ts` | AI 채점 초안 서버 함수 (Gemini / Claude) |

## 8. 개인정보 관련 참고

학번·이름·서술형 답안은 학생 개인정보입니다. 학기가 끝나면 지우는 것을 권장합니다.

```sql
delete from public.evaluations;
delete from public.submissions where submitted_at < '2027-03-01';
```

---

© 문태고등학교 · Designed by HorimT
