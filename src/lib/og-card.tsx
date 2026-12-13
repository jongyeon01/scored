// 정적 OG(opengraph-image.tsx)와 /api/og 폴백(ERR-OG-001)이 공유 — 두 곳이 어긋나지 않게 한 벌만 둔다
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// 공유 카드·OG는 테마 무관 라이트 고정 (DESIGN.md)
export const BG = "#ffffff";
export const FG = "#292524";
export const MUTED = "#78716c";
export const PRIMARY = "#00713f"; // oklch(0.5 0.15 150) 근사 — satori는 oklch 미지원
export const OG_SIZE = { width: 1200, height: 630 };

export const ogFonts = [
  {
    name: "Pretendard",
    data: await readFile(
      join(process.cwd(), "node_modules/pretendard/dist/public/static/Pretendard-Bold.otf"),
    ),
    weight: 700 as const,
    style: "normal" as const,
  },
];

// 크기 기준(2026-12-13 실측): 카카오톡 말풍선은 1200px을 약 250pt로 줄여 보여줘 최소 56px이어야 ~11.7pt로 읽힌다.
// 여백은 카카오 2:1 스마트 크롭과 Threads 가장자리 크롭을 피하는 안전영역(x120–1080, y63–567)에서 왔다.
export function DefaultOg() {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: BG,
        color: FG,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "72px 120px",
      }}
    >
      <div style={{ display: "flex", fontSize: 72, color: PRIMARY }}>scored</div>
      {/* satori는 \n을 접는다 — 줄은 요소로 나눈다 */}
      <div style={{ display: "flex", flexDirection: "column", fontSize: 108, lineHeight: 1.25, letterSpacing: -3 }}>
        <div>흩어진 AI 코딩 기록을,</div>
        <div>한눈에.</div>
      </div>
      {/* "0"만 두면 축소 시 영문 o로 읽힌다 — "건"을 붙여 숫자로 고정 (CPY-COM-001 배지 문구는 불변) */}
      <div style={{ display: "flex", fontSize: 56, letterSpacing: -1.5, color: MUTED }}>
        npx @jong-yeon/scored · 서버 전송 0건
      </div>
    </div>
  );
}
