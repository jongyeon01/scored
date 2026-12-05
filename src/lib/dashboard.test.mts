import { test } from "node:test";
import assert from "node:assert/strict";
import { weekDelta, reexplainView } from "./dashboard.ts";

// TC-DASH-001-03: (대상일 − 나머지 6일 평균) ÷ 평균 — week 배열은 오래된→최근, 마지막이 대상일

test("TC-DASH-001-03: [10×6, 20] → +100%", () => {
  assert.equal(weekDelta([10, 10, 10, 10, 10, 10, 20]), 100);
});

test("TC-DASH-001-03: [20×6, 10] → -50%", () => {
  assert.equal(weekDelta([20, 20, 20, 20, 20, 20, 10]), -50);
});

test("TC-DASH-001-03: 나머지 6일 평균 0 → null (표기 생략)", () => {
  assert.equal(weekDelta([0, 0, 0, 0, 0, 0, 5]), null);
});

test("TC-DASH-001-03: 소수 평균 — 나머지 평균 (1+2)/6=0.5 → (3−0.5)÷0.5 = +500%", () => {
  assert.equal(weekDelta([1, 2, 0, 0, 0, 0, 3]), 500);
});

test("TC-DASH-001-03: 원소 1개(대상일뿐) → null", () => {
  assert.equal(weekDelta([7]), null);
});

// ── v1.3.0 재설명 집계 (BR-012 · EL-DASH-001·004·007) ──
const hours = (set: Record<number, number>) => Array.from({ length: 24 }, (_, h) => set[h] ?? 0);

test("TC-DASH-001-06: stats.reexplain 없음(구버전 CLI) → null (숫자·마커·안내 전부 생략)", () => {
  assert.equal(reexplainView(undefined, "cli"), null);
});

test("TC-DASH-001-07: hourly[3]=2 → 05시 시작 회전 기준 22번째 칸(03시)에 2", () => {
  const v = reexplainView({ n: 2, hourly: hours({ 3: 2 }) }, "cli")!;
  assert.equal(v.markers.length, 24);
  assert.equal(v.markers[22], 2); // 05,06,…,23(18칸) → 00,01,02,03 = 인덱스 22
  assert.equal(v.markers.reduce((a, b) => a + b, 0), 2);
});

test("TC-DASH-001-08: n=0 → 숫자 0 표시, 마커 0개, 원문 안내 없음", () => {
  const v = reexplainView({ n: 0, hourly: hours({}) }, "cli")!;
  assert.equal(v.n, 0);
  assert.ok(v.markers.every((m) => m === 0));
  assert.equal(v.localHint, false);
});

test("TC-DASH-002-02: n≥1이면 entry=cli만 원문 안내, entry=link는 미표시", () => {
  const r = { n: 1, hourly: hours({ 10: 1 }) };
  assert.equal(reexplainView(r, "cli")!.localHint, true);
  assert.equal(reexplainView(r, "link")!.localHint, false);
});

test("hourly 길이가 24가 아니면(손상) 마커만 생략, 숫자는 유지", () => {
  const v = reexplainView({ n: 1, hourly: [1] }, "cli")!;
  assert.equal(v.n, 1);
  assert.equal(v.markers.length, 0);
});
