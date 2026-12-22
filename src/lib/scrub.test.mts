import { test } from "node:test";
import assert from "node:assert/strict";
import { shareUrl } from "./payload.ts";
import { SAMPLE } from "./sample.ts";
import { scrubUrl, strippedUrl } from "./scrub.ts";

// BR-004 — 해시에 하이라이트 원문이 실릴 수 있으므로 Sentry로 나가기 전에 잘라야 한다
test("절대 URL — 해시·?from·성적 쿼리 제거, 유입 쿼리는 보존", () => {
  assert.equal(scrubUrl("https://scored.kr/report?from=cli#PYzBCsIw"), "https://scored.kr/report");
  assert.equal(scrubUrl("https://scored.kr/report?g=A&t=balance&utm_source=threads#abc"), "https://scored.kr/report?utm_source=threads");
});

// ogQuery에 키를 추가하고 scrub.ts를 빠뜨리면 여기서 깨진다
test("실제 공유 링크 — 정리 후 성적 쿼리가 하나도 남지 않는다", async () => {
  const url = await shareUrl({ ...SAMPLE, inProgress: true }, false, "https://scored.kr");
  assert.match(url, /[?&]g=/);
  assert.equal(strippedUrl(url), "https://scored.kr/report");
});

test("상대 경로 — strippedUrl이 throw해도 해시는 잘린다 (폴백)", () => {
  assert.equal(scrubUrl("/report#PYzBCsIw"), "/report");
  assert.equal(scrubUrl("/report"), "/report");
});

test("불량 입력 — 던지지 않는다 (스크럽 실패가 오류 수집을 깨면 안 된다)", () => {
  assert.equal(scrubUrl(""), "");
  assert.equal(scrubUrl("!!not a url!!#해시"), "!!not a url!!");
});
