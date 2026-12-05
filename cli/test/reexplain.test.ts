import { test } from "node:test";
import assert from "node:assert/strict";
import { detectReexplain, segments } from "../src/reexplain.ts";

// 세션 1개 = 시간순 프롬프트 목록
const s = (...texts: string[]) => texts.map((text, i) => ({ id: `p${i}`, ts: i * 60_000, text }));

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
