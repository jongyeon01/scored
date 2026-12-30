import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PassThrough } from "node:stream";
import { main, type Deps } from "../src/main.ts";
import { enterWaiter } from "../src/open.ts";
import { paint } from "../src/style.ts";
import { user, assistant, recap, SEOUL, at } from "./fixtures.ts";

// 가짜 홈 디렉터리 + 출력 수집기
async function fakeHome(withProjects: boolean, lines: string[] = []) {
  const home = await mkdtemp(join(tmpdir(), "scored-"));
  if (withProjects) {
    const dir = join(home, ".claude", "projects", "-Users-me-proj");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "s1.jsonl"), lines.join("\n") + "\n");
  }
  return home;
}
function deps(home: string, open: Deps["open"]) {
  const out: string[] = [], err: string[] = [];
  const d: Deps = { home, now: at("2026-08-17T12:00:00+09:00"), tz: SEOUL, open, out: (l) => out.push(l), err: (l) => err.push(l), version: "0.0.0-test" };
  return { d, out, err };
}
const opened: string[] = [];
const openOk = async (u: string) => { opened.push(u); };

test("REQ-CLI-001/002 정상: URL 출력 + 브라우저 오픈 + exit 0", async () => {
  const home = await fakeHome(true, [user("2026-08-17T10:00:00+09:00", "안녕"), assistant("2026-08-17T10:01:00+09:00", "m1", { usage: { input_tokens: 5, output_tokens: 1 } })]);
  const urls: string[] = [];
  const { d, out } = deps(home, async (u) => { urls.push(u); });
  assert.equal(await main([], d), 0);
  const url = out.find((l) => l.startsWith("https://scored.kr/report?from=cli#"));
  assert.ok(url, "URL이 출력되어야 함");
  assert.equal(urls[0], url, "첫 탭은 성적표여야 함");
  assert.ok(out.some((l) => l.includes("2026-08-17 세션 1개 · 프롬프트 1개")));
});

test("TC-CLI-001-21 출력 서식(평문 단계): 대괄호 배지 · 빈 줄 구간 · URL 줄 원형 · 스피너 대신 진행 문구", async () => {
  const home = await fakeHome(true, [user("2026-08-17T10:00:00+09:00", "안녕"), assistant("2026-08-17T10:01:00+09:00", "m1", { text: "답", usage: { input_tokens: 5, output_tokens: 1 } })]);
  const { d, out } = deps(home, openOk);
  assert.equal(await main([], d), 0);
  const url = out.find((l) => l.includes("scored.kr/report"))!;
  assert.deepEqual(out.map((l) => (l === url ? "<URL>" : l.startsWith("file:///") ? "file:///" : l.slice(0, 12))), [
    "세션 기록을 찾는 중…",
    "[분석 완료] 2026",
    "서버로 보내는 데이터는",
    "",
    "대화 리포트를 만드는 ",
    "[대화 리포트] ~/.",
    "최근 7일치만 보관해요",
    "",
    "file:///",
    "보려면 위 링크를 누르",
    "안 눌리거나 코드가 보",
    "",
    "내일 또 뽑아보세요 —",
    "",
    "[성적표] 안 열리면 ",
    "",
    "<URL>",
    "",
    "브라우저에서 성적표를 ",
  ]);
  assert.ok(url.startsWith("https://"), "URL 줄은 앞에 아무것도 없어야 함");
  assert.ok(!out.join("").includes("\x1b"), "평문 단계에 제어 문자 금지");
});

test("TC-CLI-001-21 오류 기호: 치명 ✖ / 경고 ⚠", async () => {
  const a = deps(await fakeHome(false), openOk);
  await main([], a.d);
  assert.ok(a.err.at(-1)?.startsWith("✖ "));
  const b = deps(await fakeHome(true, [user("2026-08-17T10:00:00+09:00", "안녕")]), async () => { throw new Error("x"); });
  await main([], b.d);
  assert.ok(b.err[0]?.startsWith("⚠ "));
});

test("TC-CLI-001-09: ~/.claude/projects 미존재 → ERR-CLI-001, exit 1", async () => {
  const { d, err } = deps(await fakeHome(false), openOk);
  assert.equal(await main([], d), 1);
  assert.ok(err.some((l) => l.includes("~/.claude/projects 폴더를 찾지 못했어요")));
});

test("ERR-CLI-002: 파싱 가능한 세션 0개 → exit 1", async () => {
  const { d, err } = deps(await fakeHome(true, ["{broken", JSON.stringify({ type: "summary" })]), openOk);
  assert.equal(await main([], d), 1);
  assert.ok(err.some((l) => l.includes("분석할 세션이 없어요")));
});

test("TC-CLI-001-10: 브라우저 오픈 실패 → URL은 출력, 안내 문구, exit 0", async () => {
  const home = await fakeHome(true, [user("2026-08-17T10:00:00+09:00", "안녕")]);
  const { d, out, err } = deps(home, async () => { throw new Error("spawn ENOENT"); });
  assert.equal(await main([], d), 0);
  assert.ok(out.some((l) => l.startsWith("https://scored.kr/report?from=cli#")));
  assert.ok(err.some((l) => l.includes("브라우저를 자동으로 열지 못했어요")));
  assert.ok(out.some((l) => l.startsWith("file://")), "브라우저가 없어도 리포트 링크는 출력");
  assert.ok(!err.some((l) => l.includes("리포트 파일을 만들지 못했어요")), "저장에 성공했으면 ERR-010 금지");
});

test("--help / --version", async () => {
  const { d, out } = deps(await fakeHome(false), openOk);
  assert.equal(await main(["--version"], d), 0);
  assert.equal(out.at(-1), "0.0.0-test");
  assert.equal(await main(["--help"], d), 0);
  assert.ok(out.at(-1)?.includes("npx @jong-yeon/scored"));
});

test("TC-CLI-003-16 정상: 성적표 URL 다음 리포트는 열지 않고 file:// 링크만 출력", async () => {
  const home = await fakeHome(true, [
    user("2026-08-17T10:00:00+09:00", "리포트에 담길 프롬프트"),
    assistant("2026-08-17T10:01:00+09:00", "m1", { text: "리포트에 담길 답변", usage: { input_tokens: 5, output_tokens: 1 } }),
  ]);
  const urls: string[] = [];
  const { d, out } = deps(home, async (u) => { urls.push(u); });
  assert.equal(await main([], d), 0);

  assert.ok(urls[0]?.startsWith("https://scored.kr/report"), "첫 탭 = 성적표");
  assert.equal(urls.length, 1, "대화 원문이 담긴 리포트는 자동으로 열지 않는다");
  const link = out.find((l) => l.startsWith("file://"));
  assert.ok(link, "리포트 링크 줄은 file://로 시작해야 함");
  assert.equal(fileURLToPath(link), join(home, ".scored", "2026-08-17.html"));

  const html = await readFile(fileURLToPath(link), "utf8");
  assert.ok(html.includes("리포트에 담길 프롬프트") && html.includes("리포트에 담길 답변"));
  assert.equal((await stat(join(home, ".scored", "2026-08-17.html"))).mode & 0o777, 0o600);
  assert.ok(out.some((l) => l.includes("~/.scored/2026-08-17.html")) && out.includes("최근 7일치만 보관해요"), "저장·보관 고지 없음");
  assert.ok(out.some((l) => l.includes('alias sc="npx @jong-yeon/scored"')), "CPY-CLI-005 재방문 안내 없음");
});

test("TC-CLI-002-01: 대화형 터미널 → 안내를 모두 출력하고 Enter를 받은 뒤에만 성적표를 연다", async () => {
  const home = await fakeHome(true, [user("2026-08-17T10:00:00+09:00", "안녕")]);
  const urls: string[] = [];
  const { d, out } = deps(home, async (u) => { urls.push(u); });
  let atPrompt: string[] = [];
  d.waitEnter = async () => { atPrompt = [...out]; assert.equal(urls.length, 0, "Enter 전에 열면 안 됨"); return true; };
  assert.equal(await main([], d), 0);
  assert.deepEqual(atPrompt, out, "브라우저가 터미널을 가린 뒤에 나오는 안내가 없어야 함");
  assert.ok(out.at(-1)?.startsWith("[Enter]를 누르면"));
  assert.ok(out.some((l) => l.startsWith("file://")) && out.some((l) => l.includes("alias sc=")));
  assert.equal(urls.length, 1);
  assert.ok(urls[0]?.startsWith("https://scored.kr/report?from=cli#"));
});

test("TC-CLI-002-02: 입력이 닫히면(Ctrl+D) 열지 않고 URL만 남긴 채 exit 0", async () => {
  const home = await fakeHome(true, [user("2026-08-17T10:00:00+09:00", "안녕")]);
  const urls: string[] = [];
  const { d, out, err } = deps(home, async (u) => { urls.push(u); });
  d.waitEnter = async () => false;
  assert.equal(await main([], d), 0);
  assert.equal(urls.length, 0);
  assert.ok(out.some((l) => l.startsWith("https://scored.kr/report")));
  assert.equal(err.length, 0);
});

test("TC-CLI-002-03: enterWaiter — 줄 입력 true, 입력 종료 false, 비대화형은 대기 없음", async () => {
  const tty = () => Object.assign(new PassThrough(), { isTTY: true });
  const a = tty(), b = tty();
  const pa = enterWaiter(a, { isTTY: true })!(), pb = enterWaiter(b, { isTTY: true })!();
  a.write("\n"); b.end();
  assert.equal(await pa, true);
  assert.equal(await pb, false);
  assert.equal(enterWaiter(new PassThrough(), { isTTY: true }), undefined);
  assert.equal(enterWaiter(tty(), { isTTY: false }), undefined);
});

test("TC-CLI-003-03: ~/.scored 쓰기 불가 → ERR-CLI-004 경고, 성적표는 정상, exit 0", async () => {
  const home = await fakeHome(true, [user("2026-08-17T10:00:00+09:00", "쓰기 실패 케이스"), assistant("2026-08-17T10:01:00+09:00", "m1", { text: "답변" })]);
  await writeFile(join(home, ".scored"), "디렉터리 자리를 파일이 차지"); // mkdir 실패 유도
  const urls: string[] = [];
  const { d, out, err } = deps(home, async (u) => { urls.push(u); });
  assert.equal(await main([], d), 0);
  assert.ok(urls[0]?.startsWith("https://scored.kr/report"), "성적표는 정상 오픈");
  assert.equal(urls.length, 1, "리포트 탭은 열리지 않아야 함");
  assert.ok(!out.some((l) => l.startsWith("file://")), "없는 파일의 링크를 내보내면 안 됨");
  assert.ok(err.some((l) => l.includes("리포트 파일을 만들지 못했어요")), "ERR-CLI-004 경고 없음");
});

test("TC-CLI-001-22 트루컬러: 구간 배지 반전 · Enter만 초록 · 링크 원형 · 안내 줄 80칸 이내", async () => {
  const home = await fakeHome(true, [user("2026-08-17T10:00:00+09:00", "안녕")]);
  const urls: string[] = [];
  const { d, out } = deps(home, async (u) => { urls.push(u); });
  const p = paint(3);
  d.paint = p;
  d.waitEnter = async () => true;
  assert.equal(await main([], d), 0);
  for (const t of ["분석 완료", "대화 리포트", "성적표"]) assert.ok(out.some((l) => l.startsWith(p.badge(t))), t);
  assert.ok(out.at(-1)?.startsWith(p.key("Enter")));
  assert.equal(out.filter((l) => l.includes("48;2;")).length, 1);
  assert.ok(out.some((l) => l.startsWith("file:///")), "리포트 링크 줄은 서식 없음");
  assert.ok(out.includes(p.dim(urls[0])), "URL 줄은 흐림 외 추가 문자 없음");
  const width = (l: string) => [...l.replace(/\x1b\[[\d;]*m/g, "")].reduce((n, c) => n + (/[가-힣]/.test(c) ? 2 : 1), 0);
  for (const l of out) if (!/file:|https:/.test(l)) assert.ok(width(l) <= 80, `${width(l)}칸: ${l}`);
});

test("TC-CLI-003-29: 요약은 리포트에만 있고 성적표 주소에는 실리지 않는다", async () => {
  const { inflateRawSync } = await import("node:zlib");
  const home = await fakeHome(true, [user("2026-08-17T10:00:00+09:00", "버튼 색을 바꿔줘"), recap("2026-08-17T11:00:00+09:00", "비밀 작업을 끝냈습니다.")]);
  const { d, out } = deps(home, async () => {});
  assert.equal(await main([], d), 0);
  const url = out.find((l) => l.startsWith("https://scored.kr/report?from=cli#"))!;
  const html = await readFile(join(home, ".scored", "2026-08-17.html"), "utf8");
  assert.ok(html.includes("비밀 작업을 끝냈습니다.") && html.includes(`href="${url}"`));
  assert.ok(!inflateRawSync(Buffer.from(url.split("#")[1]!, "base64url")).toString().includes("비밀 작업"));
});
