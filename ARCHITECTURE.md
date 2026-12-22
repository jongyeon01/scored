# ARCHITECTURE.md

- 플랫폼: **웹(Next.js 16 App Router, Vercel)** + **npm CLI `scored`** — Day 1 웹 확정, Day 2 CLI 진입 확정
- 데이터 흐름: `npx @jong-yeon/scored`(사용자 머신) → `~/.claude/projects/**/*.jsonl` 스트리밍 집계 → 05 페이로드 → `deflate-raw`+`base64url` → `scored.kr/report?from=cli#<data>` (해시 = 서버 미전송) → 브라우저가 디코딩·렌더. 대화 원문은 `~/.scored/{day}.html` 로컬 파일로만 (Day 5)
- 데이터 저장: **없음** — DB·인증·서버 상태 無 (비로그인 v1). localStorage 미사용. 예외: 동적 OG `/api/og` (무DB 엣지 함수, 요약 스탯 쿼리만)
- 외부 API/AI: **없음** (정적 분석). 외부 전송은 GA4 + Sentry 오류 수집뿐 — 둘 다 키 없으면 무동작, Sentry는 URL 해시를 떼고 보낸다 (14 §6)
- 디렉터리 구조 (2026-08-31 갱신):
  - `src/app/` — Next 라우트 (`/`, `/report`, `/how`, `/api/og`) + `error`·`not-found`·`opengraph-image`·`robots`·`sitemap`, `globals.css`(shadcn 토큰·다크 토글·모션), `layout.tsx`(Pretendard·Geist Mono·GA4·테마 스크립트)
  - `src/components/` — `landing/`(command-cta · faq · contact) · `report/`(report-client 상태머신 · reveal-stage 연출 · stat-card · dashboard · share-sheet) · `contact-link`(문의 메일 링크 공용) · `theme-toggle` · `ui/`(shadcn: button·card·badge)
  - `src/instrumentation.ts`(서버·엣지 오류 수집) · `src/instrumentation-client.ts`(클라이언트, 하이드레이션 전) — 둘 다 `NEXT_PUBLIC_SENTRY_DSN` 없으면 무동작
  - `src/lib/` — `payload`(해시 인코딩·디코딩) · `judge`(BR-009/010 판정 — GRADE_ORDER SSOT) · `reveal`(연출 타임라인) · `dashboard`·`rows`·`format` · `og`(쿼리 서버 검증) · `scrub`(BR-004 URL 위생 — 의존 0, 주소창·오류수집 공용) · `share`·`analytics`·`sample`·`faq`(EL-LAND-007 문구 SSOT)·`contact`(문의 주소 SSOT)·`utils` + `*.test.mts`
  - `cli/` — 독립 npm 패키지 `scored` (의존성 0, `node:test`, TS erasable → `tsc` → `dist/`)
    - `src/types.ts` 05 페이로드 타입(웹과 공유) · `analyze.ts` 집계(§2·§3·§4)+세션 판정 · `report.ts` 로컬 대화 리포트(REQ-CLI-003) · `report-filter.ts` 리포트 검색·필터 화면과 스크립트(CSP 해시) · `time.ts` 05:00 경계·타임존 · `files.ts` JSONL 스트리밍 · `encode.ts` 06 인코딩·URL · `open.ts` 브라우저 · `copy.ts` CPY 문구 · `style.ts` 터미널 서식(ANSI 직접·TTY 게이트·스피너) · `main.ts` 흐름(DI) · `index.ts` bin
    - 세션 = 파일이 아니다: 재개 시 `.jsonl`이 통째 복제되므로 프롬프트 `uuid` 중복 제거 + 부분집합 파일 제외(`liveSessions`) — `analyze.ts`가 SSOT, `report.ts`가 재사용
    - 로그를 두 번 읽는다(집계 1회 + 리포트 1회, 실측 각 2.4s). 대상일이 집계 후에야 정해지므로 — 느려지면 대상일 파일만 추려 2회차에 전달
    - `test/*.test.ts` — CLI-001 §9 TC 1:1
  - `e2e/` — Playwright: 핵심 플로우 1개(`report`) + 메타데이터 회귀(`seo`) (`npm run test:e2e`). 단위는 `npm test`(node:test)가 담당
  - `docs/` — PLAN·MVP·prd/·history·grill-log · 루트 `RUNBOOK.md`(롤백·백업 정책·장애 시 행동)
