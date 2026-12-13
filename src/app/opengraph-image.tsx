// 정적 OG — 공유 미리보기의 1차 전달자 (PLAN: 위생이 아니라 핵심 기능)
// 결과별 동적 OG(/api/og)는 SCR-005 몫. 이건 링크에 결과가 없을 때의 기본값
import { ImageResponse } from "next/og";
import { DefaultOg, OG_SIZE, ogFonts } from "@/lib/og-card.tsx";

export const alt = "scored — 흩어진 AI 코딩 기록을, 한눈에."; // CPY-LAND-001
export const size = OG_SIZE;
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(<DefaultOg />, { ...size, fonts: ogFonts });
}
