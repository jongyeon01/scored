import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { test, expect, type Page } from "@playwright/test";
import { renderReport, type Session, type Turn } from "../cli/src/report.ts";
import { SAMPLE } from "../src/lib/sample.ts";

// CLI-001 REQ-CLI-003 AC-7 — 로컬 리포트의 검색·필터. 서버 없이 file://로 연다 (실제 사용 환경과 같다)
const ts = Date.parse("2026-12-22T10:00:00+09:00");
const turn = (id: string, role: Turn["role"], text: string, tools: string[] = []): Turn => ({ id, role, text, tools, ts });
const session = (project: string, turns: Turn[]): Session => ({ file: `/p/${project}/a.jsonl`, project, summary: `${project} 작업을 끝냈습니다.`, ts, turns, prompts: turns.filter((t) => t.role === "user").length });
const SHOP = session("shop", [
  turn("u1", "user", "장바구니 합계 테스트를 추가해줘"),
  turn("a1", "assistant", "Test 2개를 추가했고 테스트가 통과했습니다"),
  turn("a2", "assistant", "", ["Bash"]),
]);
const BLOG = session("blog", [turn("u2", "user", "비용은 $5 (a+b) 맞아?"), turn("a3", "assistant", "<b>네</b> 맞습니다")]);

async function open(page: Page, path: string, sessions = [SHOP, BLOG]) {
  await writeFile(path, renderReport(sessions, { payload: { ...SAMPLE, day: "2026-12-22" }, url: "https://scored.kr/report?from=cli#x", tz: "Asia/Seoul", segments: [[SHOP.turns[0]!]] }));
  await page.goto(pathToFileURL(path).href);
}
const shown = (page: Page) => page.locator(".turns .t:visible");
const cards = (page: Page) => page.locator(".ses:visible");
const openCard = (page: Page, name: string) => page.getByText(`${name} 작업을 끝냈습니다.`).click();

test("검색 — 맞는 대화만 남고 표시되며, 지우면 원문 그대로 돌아온다", async ({ page }, info) => {
  await open(page, info.outputPath("r.html"));
  await expect(shown(page)).toHaveCount(0); // 원문은 누르기 전까지 보이지 않는다
  await openCard(page, "shop");
  await expect(shown(page)).toHaveCount(3);
  await expect(page.locator(".re")).toBeVisible();
  const before = await page.locator("main").innerText();
  const q = page.getByRole("searchbox", { name: "대화에서 찾기" });
  await q.fill("테스트");
  await expect(shown(page)).toHaveCount(2);
  await expect(page.locator("mark")).toHaveText(["테스트", "테스트"]);
  await expect(page.getByRole("status")).toHaveText("대화 2개");
  await expect(page.locator(".re")).toBeHidden();
  await q.fill("tEsT"); // 대소문자 무시
  await expect(page.locator("mark")).toHaveText(["Test"]);
  await q.fill("$5 (a+b)"); // 정규식 특수문자는 글자 그대로
  await expect(page.locator("mark")).toHaveText(["$5 (a+b)"]);
  await q.fill("<b>네</b>");
  await expect(page.locator("mark")).toHaveText(["<b>네</b>"]);
  await q.fill("Bash"); // 도구 이름은 대상이 아니다
  await expect(page.getByText("맞는 대화가 없어요")).toBeVisible();
  await page.getByRole("button", { name: "필터 지우기" }).click();
  await expect(shown(page)).toHaveCount(3); // shop만 펼쳐진 처음 상태
  expect(await page.locator("main").innerText()).toBe(before);
});

test("보낸 사람 필터는 검색과 함께 걸리고, 맞는 카드만 펼친다", async ({ page }, info) => {
  await open(page, info.outputPath("r.html"));
  await page.getByText("내 질문", { exact: true }).click();
  await expect(shown(page)).toHaveCount(2);
  await page.getByRole("searchbox").fill("비용");
  await expect(shown(page)).toHaveCount(1);
  await expect(cards(page)).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "shop" })).toBeHidden();
  await page.getByRole("button", { name: "필터 지우기" }).click();
  await expect(cards(page)).toHaveCount(2);
  await expect(shown(page)).toHaveCount(0);
});

test("재설명 링크는 같은 카드의 원문으로 간다", async ({ page }, info) => {
  await open(page, info.outputPath("r.html"));
  await openCard(page, "shop");
  await page.getByRole("link", { name: "대화에서 보기" }).click();
  await expect(page.locator("#p-0")).toBeInViewport();
});

for (const width of [320, 390, 768, 1280])
  test(`가로 넘침 없음 — ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 760 });
    const long = session("long", [turn("u9", "user", `https://example.com/${"a".repeat(300)}`)]);
    await open(page, info.outputPath("r.html"), [SHOP, BLOG, { ...long, summary: null }]);
    await openCard(page, "shop");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

test("끼어든 스크립트와 외부 요청은 CSP가 막는다", async ({ page }, info) => {
  const path = info.outputPath("r.html");
  await open(page, path);
  const violations: string[] = [];
  page.on("console", (m) => m.type() === "error" && violations.push(m.text()));
  await page.evaluate(() => {
    const s = document.createElement("script");
    s.textContent = "window.hacked = true";
    const i = document.createElement("img");
    i.src = "https://example.com/x.png";
    document.body.append(s, i);
  });
  await expect.poll(() => violations.length).toBeGreaterThanOrEqual(2);
  expect(await page.evaluate(() => "hacked" in window)).toBe(false);
});

test("JS가 꺼져 있어도 카드를 펼칠 수 있고 검색 도구는 숨는다", async ({ browser }, info) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  await open(page, info.outputPath("r.html"));
  await openCard(page, "shop");
  await expect(shown(page)).toHaveCount(3);
  await expect(page.locator(".bar")).toBeHidden();
  await page.close();
});
