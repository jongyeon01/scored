// TC-LAND-004-01 · TC-RES-001-06
import test from "node:test";
import assert from "node:assert/strict";
import { CONTACT_EMAIL, contactHref } from "./contact.ts";

test("문의 메일 — 제목만 채우고 본문은 비운다", () => {
  const u = new URL(contactHref());
  assert.equal(u.pathname, CONTACT_EMAIL);
  assert.deepEqual([...u.searchParams], [["subject", "[scored] 문의"]]);
});

test("오류 화면 문의 — 제목에 오류 코드만 덧붙는다", () => {
  const u = new URL(contactHref("ERR-HASH-001"));
  assert.deepEqual([...u.searchParams], [["subject", "[scored] 문의 (ERR-HASH-001)"]]);
});
