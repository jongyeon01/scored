import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, mkdir, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectSessions, collectReport, renderReport, pruneOld, writeReport } from "../src/report.ts";
import { user, assistant, file, SEOUL } from "./fixtures.ts";

const DAY = "2026-08-17";
const tmp = () => mkdtemp(join(tmpdir(), "scored-test-"));

test("TC-CLI-003-01: 대상일 세션 2개 → 세션 2블록, 프롬프트·답변 전부 시간순", async () => {
  const sessions = await collectSessions([
    ...file("/p/-Users-me-projects-scored/a.jsonl", [
      user("2026-08-17T10:00:00+09:00", "첫 번째 프롬프트입니다"),
      assistant("2026-08-17T10:01:00+09:00", "m1", { text: "첫 번째 답변입니다" }),
    ]),
    ...file("/p/-Users-me-projects-stackd/b.jsonl", [
      user("2026-08-17T14:00:00+09:00", "두 번째 프롬프트입니다"),
      assistant("2026-08-17T14:01:00+09:00", "m2", { text: "두 번째 답변입니다" }),
    ]),
  ], DAY, SEOUL);
  assert.equal(sessions.length, 2);

  const html = renderReport(sessions, DAY, SEOUL);
  for (const t of ["첫 번째 프롬프트입니다", "첫 번째 답변입니다", "두 번째 프롬프트입니다", "두 번째 답변입니다"])
    assert.ok(html.includes(t), `누락: ${t}`);
  assert.ok(html.indexOf("첫 번째 프롬프트") < html.indexOf("두 번째 프롬프트"), "세션이 시작 시각 순이 아님");
  assert.ok(html.includes("scored · 10:00 · 첫 번째 프롬프트입니다"), "세션 제목 형식 불일치");
});

test("TC-CLI-003-01b: 재개 복제 파일은 세션 블록에서 제외", async () => {
  const shared = [
    user("2026-08-17T10:00:00+09:00", "공유되는 첫 프롬프트"),
    assistant("2026-08-17T10:01:00+09:00", "m1", { text: "답변" }),
  ];
  const sessions = await collectSessions([
    ...file("/p/-Users-me-scored/a.jsonl", shared),
    ...file("/p/-Users-me-scored/b.jsonl", [...shared, user("2026-08-17T10:10:00+09:00", "이어서 한 프롬프트")]),
  ], DAY, SEOUL);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0]!.file, "/p/-Users-me-scored/b.jsonl");
  // 2026-12-05 회귀: 복제본(a)이 먼저 읽혀도 공유 프롬프트·답변이 살아남은 세션(b)에 남아야 한다 (AC-1 "대화 전체")
  assert.deepEqual(sessions[0]!.turns.map((t) => t.text), ["공유되는 첫 프롬프트", "답변", "이어서 한 프롬프트"]);
  assert.equal(sessions[0]!.prompts, 2);
});

test("TC-CLI-003-02: 답변의 `<script>`는 이스케이프되어 텍스트로 렌더", async () => {
  const sessions = await collectSessions(
    file("/p/-Users-me-scored/a.jsonl", [
      user("2026-08-17T10:00:00+09:00", "XSS 테스트를 해봅시다"),
      assistant("2026-08-17T10:01:00+09:00", "m1", { text: "<script>alert(1)</script>" }),
    ]), DAY, SEOUL);
  const html = renderReport(sessions, DAY, SEOUL);
  assert.ok(!html.includes("<script>alert(1)</script>"), "스크립트가 그대로 실림");
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"), "이스케이프 결과 없음");
});

test("TC-CLI-003-04: 첫 프롬프트가 8자 미만이면 프롬프트 수로 폴백", async () => {
  const sessions = await collectSessions(
    file("/p/-Users-me-projects-scored/a.jsonl", [
      user("2026-08-17T10:00:00+09:00", "계속"),
      user("2026-08-17T10:30:00+09:00", "그 다음 작업도 해줘"),
    ]), DAY, SEOUL);
  const html = renderReport(sessions, DAY, SEOUL);
  assert.ok(html.includes("scored · 10:00 · 프롬프트 2개"), "폴백 제목 없음");
});

test("TC-CLI-003-06: 도구 호출은 이름만 접힘, tool_result 원문은 미포함", async () => {
  const toolResultLine = JSON.stringify({
    type: "user", timestamp: "2026-08-17T10:02:00+09:00", uuid: "tr-1",
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_Bash", content: "SECRET_TOOL_OUTPUT_XYZ" }] },
  });
  const sessions = await collectSessions(
    file("/p/-Users-me-scored/a.jsonl", [
      user("2026-08-17T10:00:00+09:00", "테스트를 돌려봐"),
      assistant("2026-08-17T10:01:00+09:00", "m1", { text: "돌려보겠습니다", tools: ["Bash", "Read", "Edit"] }),
      toolResultLine,
    ]), DAY, SEOUL);
  const html = renderReport(sessions, DAY, SEOUL);
  assert.ok(!html.includes("SECRET_TOOL_OUTPUT_XYZ"), "tool_result 원문이 실림");
  for (const name of ["Bash", "Read", "Edit"]) assert.ok(html.includes(`▸ ${name}`), `도구 표시 누락: ${name}`);
});

test("TC-CLI-003-05: 7일 롤링 — 범위 밖 날짜 HTML만 삭제, 그 외는 보존", async () => {
  const dir = await tmp();
  await writeFile(join(dir, "2026-08-09.html"), "8일 전 — 삭제 대상");
  await writeFile(join(dir, "2026-08-11.html"), "7일 범위 첫날 — 보존");
  await writeFile(join(dir, "2026-08-17.html"), "대상일 — 보존");
  await writeFile(join(dir, "notes.txt"), "사용자 파일 — 보존");
  await mkdir(join(dir, "2026-08-01.html")); // 이름은 매치하지만 디렉터리 — 보존
  await pruneOld(dir, DAY);
  assert.deepEqual((await readdir(dir)).sort(), ["2026-08-01.html", "2026-08-11.html", "2026-08-17.html", "notes.txt"]);
});

test("writeReport: 0600 권한으로 저장하고 경로를 반환", async () => {
  const dir = await tmp();
  const path = await writeReport(dir, DAY, "<p>본문</p>");
  assert.equal(path, join(dir, "2026-08-17.html"));
  assert.equal((await stat(path)).mode & 0o777, 0o600);
});

// ── REQ-CLI-003 AC-6 재설명 섹션 (BR-012) ──
test("TC-CLI-003-07: 재설명 구간 1개 → 섹션이 세션 블록보다 앞, 항목 2개, 앵커가 본문 요소 id와 일치", async () => {
  const { sessions, segments } = await collectReport(
    file("/p/-Users-me-scored/a.jsonl", [
      user("2026-08-17T10:00:00+09:00", "로그인 버튼을 헤더 오른쪽 끝에 배치해 줘"),
      assistant("2026-08-17T10:01:00+09:00", "m1", { text: "왼쪽에 배치했습니다" }),
      user("2026-08-17T10:05:00+09:00", "로그인 버튼을 헤더의 오른쪽 끝에 배치해 줘"),
    ]), DAY, SEOUL);
  assert.equal(segments.length, 1);
  const html = renderReport(sessions, DAY, SEOUL, segments);
  const section = html.indexOf("다시 설명했을 수 있는 구간");
  assert.ok(section > 0 && section < html.indexOf("<h2>scored"), "섹션이 세션 블록보다 앞에 있지 않음");
  const hrefs = [...html.matchAll(/href="#(p-\d+)"/g)].map((m) => m[1]!);
  assert.equal(hrefs.length, 2);
  for (const h of hrefs) assert.ok(html.includes(`id="${h}"`), `앵커 대상 없음: ${h}`);
});

test("TC-CLI-003-08: 재설명 후보 0 → 섹션 자리에 빈 상태 문구", async () => {
  const { sessions, segments } = await collectReport(
    file("/p/-Users-me-scored/a.jsonl", [user("2026-08-17T10:00:00+09:00", "첫 번째 프롬프트입니다")]), DAY, SEOUL);
  const html = renderReport(sessions, DAY, SEOUL, segments);
  assert.ok(html.includes("오늘은 다시 설명한 구간이 보이지 않아요"));
});

test("재설명 구간 수는 analyze()의 stats.reexplain.n과 같은 기준 (재개 복제본 포함 입력)", async () => {
  const { analyze } = await import("../src/analyze.ts");
  const shared = [
    user("2026-08-17T10:00:00+09:00", "로그인 버튼을 헤더 오른쪽 끝에 배치해 줘"),
    assistant("2026-08-17T10:01:00+09:00", "m1", { text: "왼쪽에 배치했습니다" }),
    user("2026-08-17T10:05:00+09:00", "로그인 버튼을 헤더의 오른쪽 끝에 배치해 줘"),
  ];
  const input = [...file("/p/-Users-me-scored/a.jsonl", shared), ...file("/p/-Users-me-scored/b.jsonl", [...shared, user("2026-08-17T10:10:00+09:00", "고마워")])];
  const { segments } = await collectReport(input, DAY, SEOUL);
  const p = await analyze(input, { now: new Date("2026-08-17T12:00:00+09:00"), tz: SEOUL });
  assert.equal(segments.flat().length - segments.length, p!.stats.reexplain!.n);
});

// ── REQ-CLI-003 AC-7 검색·필터 (화면 동작은 e2e/local-report.spec.ts) ──
const two = [
  ...file("/p/-Users-me-shop/a.jsonl", [user("2026-08-17T10:00:00+09:00", "제목 \"><img src=x onerror=alert(1)> 확인")]),
  ...file("/p/-Users-me-blog/b.jsonl", [user("2026-08-17T11:00:00+09:00", "블로그 글을 고쳐줘")]),
];

test("TC-CLI-003-09: CSP가 외부 요청을 막고, 허용 해시가 실린 스크립트와 일치", async () => {
  const { createHash } = await import("node:crypto");
  const html = renderReport(await collectSessions(two, DAY, SEOUL), DAY, SEOUL);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
  assert.equal(scripts.length, 1);
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes(`script-src 'sha256-${createHash("sha256").update(scripts[0]!).digest("base64")}'`), "해시 불일치 — 검색이 통째로 죽는다");
  assert.ok(!/<(?:link|img|iframe)\b|\ssrc=(?!x onerror)/.test(html), "외부 요청 요소가 있음");
});

test("TC-CLI-003-10: 세션 목록의 제목도 이스케이프, 세션 1개면 목록 없음", async () => {
  const sessions = await collectSessions(two, DAY, SEOUL);
  const html = renderReport(sessions, DAY, SEOUL);
  assert.ok(!html.includes("<img"));
  assert.equal([...html.matchAll(/<button type="button" value="\d+">/g)].length, 2);
  const one = renderReport(sessions.slice(0, 1), DAY, SEOUL);
  assert.ok(!one.includes("<nav") && !one.includes('class="wide"'));
});
