import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, mkdir, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectSessions, collectReport, renderReport, pruneOld, writeReport, type Session, type Turn } from "../src/report.ts";
import { user, assistant, recap, payload, file, SEOUL } from "./fixtures.ts";

const DAY = "2026-08-17";
const URL = "https://scored.kr/report?from=cli#abc";
const view = (sessions: Session[], segments: Turn[][] = [], p = payload()) => renderReport(sessions, { payload: p, url: URL, tz: SEOUL, segments });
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

  const html = view(sessions);
  for (const t of ["첫 번째 프롬프트입니다", "첫 번째 답변입니다", "두 번째 프롬프트입니다", "두 번째 답변입니다"])
    assert.ok(html.includes(t), `누락: ${t}`);
  assert.ok(html.indexOf("첫 번째 프롬프트") < html.indexOf("두 번째 프롬프트"), "세션이 시작 시각 순이 아님");
  assert.ok(html.includes("10:00 ~ 10:01"), "세션 시각 형식 불일치");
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
  const html = view(sessions);
  assert.ok(!html.includes("<script>alert(1)</script>"), "스크립트가 그대로 실림");
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"), "이스케이프 결과 없음");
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
  const html = view(sessions);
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
test("TC-CLI-003-07: 재설명 구간 1개 → 해당 세션 카드의 대화 앞, 항목 2개, 앵커가 본문 요소 id와 일치", async () => {
  const { sessions, segments } = await collectReport(
    file("/p/-Users-me-scored/a.jsonl", [
      user("2026-08-17T10:00:00+09:00", "로그인 버튼을 헤더 오른쪽 끝에 배치해 줘"),
      assistant("2026-08-17T10:01:00+09:00", "m1", { text: "왼쪽에 배치했습니다" }),
      user("2026-08-17T10:05:00+09:00", "로그인 버튼을 헤더의 오른쪽 끝에 배치해 줘"),
    ]), DAY, SEOUL);
  assert.equal(segments.length, 1);
  const html = view(sessions, segments);
  const section = html.indexOf("다시 설명했을 수 있는 구간");
  assert.ok(section > html.indexOf('class="ses"') && section < html.indexOf('id="p-0"'), "재설명 목록이 카드의 대화 앞에 있지 않음");
  assert.ok(html.includes("다시 설명 1곳"));
  const hrefs = [...html.matchAll(/href="#(p-\d+)"/g)].map((m) => m[1]!);
  assert.equal(hrefs.length, 2);
  for (const h of hrefs) assert.ok(html.includes(`id="${h}"`), `앵커 대상 없음: ${h}`);
});

test("TC-CLI-003-08: 재설명 후보 0 → 카드에 재설명 표시 없음", async () => {
  const { sessions, segments } = await collectReport(
    file("/p/-Users-me-scored/a.jsonl", [user("2026-08-17T10:00:00+09:00", "첫 번째 프롬프트입니다")]), DAY, SEOUL);
  assert.ok(!view(sessions, segments).includes("다시 설명"));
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
  const html = view(await collectSessions(two, DAY, SEOUL));
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
  assert.equal(scripts.length, 1);
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes(`script-src 'sha256-${createHash("sha256").update(scripts[0]!).digest("base64")}'`), "해시 불일치 — 검색이 통째로 죽는다");
  assert.ok(!/<(?:link|img|iframe)\b|\ssrc=(?!x onerror)/.test(html), "외부 요청 요소가 있음");
});

test("TC-CLI-003-10: 카드에 쓰는 첫 질문도 이스케이프", async () => {
  assert.ok(!view(await collectSessions(two, DAY, SEOUL)).includes("<img"));
});

// ── REQ-CLI-003 AC-8 오늘 한 일 카드 ──
const at = (hm: string, day = DAY) => `${day}T${hm}:00+09:00`;
const summaryOf = async (...lines: string[]) =>
  (await collectSessions(file("/p/-Users-me-scored/a.jsonl", [user(at("10:00"), "버튼 색을 바꿔줘"), ...lines]), DAY, SEOUL))[0]!.summary;

test("TC-CLI-003-18: 대상일의 마지막 요약을 쓴다", async () => {
  assert.equal(await summaryOf(recap(at("11:00"), "초안을 만들었습니다."), recap(at("12:00"), "색을 바꿔 배포했습니다.")), "색을 바꿔 배포했습니다.");
});

test("TC-CLI-003-19: 다른 날의 요약은 쓰지 않는다", async () => {
  assert.equal(await summaryOf(recap(at("10:00", "2026-08-18"), "다음 날 한 일입니다.")), null);
});

test("TC-CLI-003-20: 설정 안내 꼬리말과 다음 할 일 문장을 뺀다", async () => {
  assert.equal(await summaryOf(recap(at("11:00"), "색을 바꿨습니다. 테스트도 통과했습니다. 다음으로 배포할지 정해 주세요. (turn off recaps in /config)")), "색을 바꿨습니다. 테스트도 통과했습니다.");
  assert.equal(await summaryOf(recap(at("11:00"), "The button color is fixed. Next, deploy it. (disable recaps in /config)")), "The button color is fixed.");
});

test("TC-CLI-003-21: 다음 할 일뿐인 요약은 버리지 않고 그대로 쓴다", async () => {
  assert.equal(await summaryOf(recap(at("11:00"), "다음으로 배포할지 정해 주세요.")), "다음으로 배포할지 정해 주세요.");
});

test("TC-CLI-003-22: 이어받은 세션은 복사돼 온 이전 세션의 요약을 쓰지 않는다", async () => {
  const shared = [user(at("10:00"), "버튼 색을 바꿔줘"), recap(at("10:30"), "색을 바꿨습니다.")];
  const sessions = await collectSessions([
    ...file("/p/-Users-me-scored/a.jsonl", [...shared, user(at("10:40"), "글꼴도 바꿔줘")]),
    ...file("/p/-Users-me-scored/b.jsonl", [...shared, user(at("14:00"), "로고를 새로 그려줘")]),
  ], DAY, SEOUL);
  assert.deepEqual(sessions.map((s) => s.summary), ["색을 바꿨습니다.", null]);
});

test("TC-CLI-003-23: 요약이 없으면 첫 질문과 안내를 보여준다", async () => {
  const html = view(await collectSessions(file("/p/-Users-me-scored/a.jsonl", [user(at("10:00"), "버튼 색을 바꿔줘")]), DAY, SEOUL));
  assert.ok(html.includes("“버튼 색을 바꿔줘”") && html.includes("요약이 없어 첫 질문을 보여드려요"));
});

test("TC-CLI-003-24: 프로젝트는 첫 세션 시작 순, 같은 프로젝트의 세션은 한 묶음", async () => {
  const html = view(await collectSessions([
    ...file("/p/-Users-me-zebra/a.jsonl", [user(at("09:00"), "아침 작업을 시작해줘"), user(at("09:30"), "계속")]),
    ...file("/p/-Users-me-apple/b.jsonl", [user(at("13:00"), "점심 작업을 시작해줘")]),
    ...file("/p/-Users-me-zebra/c.jsonl", [user(at("15:00"), "오후 작업을 시작해줘"), user(at("16:00"), "마무리")]),
  ], DAY, SEOUL));
  assert.deepEqual([...html.matchAll(/<h3>(.*?)<\/h3>/g)].map((m) => m[1]), ["zebra", "apple"]);
  assert.ok(html.includes("09:00 ~ 16:00") && html.includes("세션 2개 · 프롬프트 4개"));
  assert.ok(html.indexOf("아침 작업") < html.indexOf("오후 작업") && html.indexOf("오후 작업") < html.indexOf("점심 작업"));
});

test("TC-CLI-003-25: 끝 이름이 같은 폴더를 섞지 않고 실제 폴더 이름으로 표시한다", async () => {
  const html = view(await collectSessions([
    ...file("/p/-Users-me-my-app/a.jsonl", [user(at("09:00"), "첫 앱을 고쳐줘", { cwd: "/Users/me/my-app/src" }), user(at("09:10"), "계속", { cwd: "/Users/me/my-app" })]),
    ...file("/p/-Users-me-your-app/b.jsonl", [user(at("10:00"), "둘째 앱을 고쳐줘", { cwd: "/Users/me/your-app" })]),
  ], DAY, SEOUL));
  assert.deepEqual([...html.matchAll(/<h3>(.*?)<\/h3>/g)].map((m) => m[1]), ["my-app", "your-app"]);
});

test("TC-CLI-003-26: 자정을 넘긴 시각에는 '다음 날'을 붙인다", async () => {
  const html = view(await collectSessions(file("/p/-Users-me-scored/a.jsonl", [user(at("23:10"), "늦은 작업을 시작해줘"), user(at("01:20", "2026-08-18"), "마무리")]), DAY, SEOUL));
  assert.ok(html.includes("23:10 ~ 다음 날 01:20"));
});

// ── REQ-CLI-003 AC-9 성적표 ──
test("TC-CLI-003-27: 성적표의 등급·유형·지표를 웹 주소 버튼과 함께 보여준다", () => {
  const html = view([]);
  for (const t of ["2026년 8월 17일", "A · 60점", "밸런스 코더", "2,500,000", "4시간 30분", "Bash 86회", `href="${URL}"`, "웹에서 보고 공유하기"]) assert.ok(html.includes(t), `누락: ${t}`);
  assert.ok(!html.includes("<b>진행</b>"), "최다 문장이 이스케이프되지 않음");
});

test("TC-CLI-003-28: 프롬프트 10개 미만이면 등급·유형 없이 안내만", () => {
  const html = view([], [], payload({ prompts: 9 }));
  assert.ok(html.includes("프롬프트 10개부터 채점해요") && !html.includes("점</span>") && !html.includes("밸런스 코더"));
});
