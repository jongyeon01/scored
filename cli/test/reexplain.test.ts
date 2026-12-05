import { test } from "node:test";
import assert from "node:assert/strict";
import { detectAll, detectReexplain, segments } from "../src/reexplain.ts";

// 세션 1개 = 시간순 프롬프트 목록
// answered: 직전 프롬프트 뒤에 AI 응답이 있었는지 (BR-012 전제) — 판정 규칙 단위 테스트는 전부 충족으로 둔다
const s = (...texts: string[]) => texts.map((text, i) => ({ id: `p${i}`, ts: i * 60_000, text, answered: true }));

test("TC-CLI-004-01: 20자 이상 거의 같은 요청 2개(사이에 1개) → 재설명 1, 연결 대상 = 첫 요청", () => {
  const hits = detectReexplain(s(
    "로그인 버튼을 헤더 오른쪽 끝에 배치해 줘",
    "좋아 고마워",
    "로그인 버튼을 헤더의 오른쪽 끝에 배치해 줘",
  ));
  assert.deepEqual(hits, [{ id: "p2", to: "p0" }]);
});

test("TC-CLI-004-03: 같은 요청 사이에 다른 프롬프트 3개(창 밖) → 0", () => {
  const hits = detectReexplain(s(
    "로그인 버튼을 헤더 오른쪽 끝에 배치해 줘",
    "테스트 돌려줘",
    "커밋 메시지 정리해 줘",
    "린트 에러 확인해 줘",
    "로그인 버튼을 헤더의 오른쪽 끝에 배치해 줘",
  ));
  assert.deepEqual(hits, []);
});

test("TC-CLI-004-04: 20자 미만 동일 프롬프트 반복 → 0", () => {
  assert.deepEqual(detectReexplain(s("커밋 푸시 머지", "커밋 푸시 머지")), []);
});

test("TC-CLI-004-10: 표현을 바꾼 재설명은 놓친다 (BR-012 알려진 한계 고정)", () => {
  assert.deepEqual(detectReexplain(s("로그인 버튼을 오른쪽에 배치해 줘", "로그인 버튼의 위치는 우측이어야 해")), []);
});

test("TC-CLI-004-05: 유사도 미달이어도 명시 표현이면 재설명, 연결 대상 = 직전 프롬프트", () => {
  const hits = detectReexplain(s("버튼 색을 파란색으로 바꿔 줘", "테스트도 돌려 줘", "그게 아니라 버튼은 오른쪽"));
  assert.deepEqual(hits, [{ id: "p2", to: "p1" }]);
});

test("TC-CLI-004-05b: 명시 표현 + 유사도 모두 만족 → 연결 대상은 유사도 매칭 쪽 (명시 표현 '만'일 때만 직전)", () => {
  const hits = detectReexplain(s(
    "로그인 버튼을 헤더 오른쪽 끝에 배치해 줘",
    "좋아 고마워",
    "아까 말했잖아 로그인 버튼을 헤더 오른쪽 끝에 배치해 줘",
  ));
  assert.deepEqual(hits, [{ id: "p2", to: "p0" }]);
});

test("TC-CLI-004-06: 세션 첫 프롬프트의 명시 표현 → 0 (연결 대상 없음)", () => {
  assert.deepEqual(detectReexplain(s("그게 아니라 처음부터 다시 해 줘")), []);
});

test("TC-CLI-004-07: A → B(A 재설명) → C(B 재설명) → 재설명 2, 구간 1개(최초 요구 A)", () => {
  const session = s(
    "로그인 버튼을 헤더 오른쪽 끝에 배치해 줘",
    "로그인 버튼을 헤더의 오른쪽 끝에 배치해 줘",
    "로그인 버튼을 헤더의 오른쪽 끝에 꼭 배치해 줘",
  );
  const hits = detectReexplain(session);
  assert.equal(hits.length, 2);
  assert.deepEqual(segments(session, hits), [["p0", "p1", "p2"]]);
});

test("segments: 서로 다른 최초 요구 2개 → 구간 2개, 최초 요구 시각순", () => {
  const session = s("a", "b", "c", "d");
  assert.deepEqual(segments(session, [{ id: "p3", to: "p2" }, { id: "p1", to: "p0" }]), [["p0", "p1"], ["p2", "p3"]]);
});

// ── BR-012 전제: 직전 프롬프트 뒤 AI 응답 ≥1 (MVP v3.2) — detectAll이 대화 순서에서 판단한다 ──
const ASK = "로그인 버튼을 헤더 오른쪽 끝에 배치해 줘";
const AGAIN = "로그인 버튼을 헤더의 오른쪽 끝에 배치해 줘";
const u = (id: string, sec: number, text: string) => ({ role: "user" as const, id, ts: sec * 1000, text });
const ai = (sec: number) => ({ role: "assistant" as const, id: `a${sec}`, ts: sec * 1000, text: "작업했습니다" });
const run = (turns: ReturnType<typeof u | typeof ai>[]) => detectAll(new Map([["f", turns]]), new Set(["f"]));

test("TC-CLI-004-13: 거의 같은 요청 2개 사이에 AI 응답 없음(10초 뒤 재전송) → 0", () => {
  assert.deepEqual(run([u("p0", 0, ASK), u("p1", 10, AGAIN)]), []);
});

test("TC-CLI-004-13b: 사이에 AI 응답이 있으면 → 재설명 1", () => {
  assert.deepEqual(run([u("p0", 0, ASK), ai(30), u("p1", 120, AGAIN)]), [{ id: "p1", to: "p0" }]);
});

test("TC-CLI-004-14: '그게 아니라…'가 AI 응답 없이 바로 이어짐 → 0", () => {
  assert.deepEqual(run([u("p0", 0, "버튼 색을 파란색으로 바꿔 줘"), u("p1", 5, "그게 아니라 버튼은 오른쪽")]), []);
});

test("전제는 직전 프롬프트 기준: 앞 요청 뒤 AI 응답 → 스스로 고친 재전송 → 그 재전송은 제외", () => {
  // p0 → AI → p1(새 요청) → 8초 뒤 p2(p1을 고쳐 보냄, AI 응답 없음) : p2는 스스로 고친 것
  assert.deepEqual(run([u("p0", 0, "테스트 코드를 전부 실행해 줘"), ai(20), u("p1", 60, ASK), u("p2", 68, AGAIN)]), []);
});

// ── BR-012 제외: 첨부만 있는 프롬프트 (MVP v3.3) ──
const SHOT = "/Users/me/screenshots/스크린샷\\ 2026-11-18\\ 21.06.43.png /Users/me/screenshots/스크린샷\\ 2026-11-18\\ 21.07.08.png";

test("TC-CLI-004-15: AI 응답 뒤 앞부분이 같은 스크린샷 경로만 다시 보냄 → 0", () => {
  const again = SHOT + " /Users/me/screenshots/스크린샷\\ 2026-11-18\\ 21.15.02.png";
  assert.deepEqual(run([u("p0", 0, SHOT), ai(30), u("p1", 240, again)]), []);
});

test("TC-CLI-004-16: 첨부와 함께 요청 문장이 있으면 제외하지 않음 → 1", () => {
  const a = "로그인 버튼 위치를 이 이미지처럼 바꿔줘 [Image #1]";
  const b = "로그인 버튼 위치를 이 이미지처럼 바꿔줘 [Image #2]";
  assert.deepEqual(run([u("p0", 0, a), ai(30), u("p1", 120, b)]), [{ id: "p1", to: "p0" }]);
});

test("TC-CLI-004-17: 같은 경로 + 다른 요청 문장 → 경로를 지우면 문장이 달라 0", () => {
  const before = SHOT + " /Users/me/screenshots/스크린샷\\ 2026-11-18\\ 21.08.00.png\n\n여기 중에 있나?";
  const after = SHOT + " /Users/me/screenshots/스크린샷\\ 2026-11-18\\ 21.15.02.png\n\n여기서 상세에 쓸 이미지 추출.";
  assert.deepEqual(run([u("p0", 0, before), ai(30), u("p1", 240, after)]), []);
});
