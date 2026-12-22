// SCR-001 랜딩 — npx 실행까지 유도(깔때기 1→2단계). 서버 렌더링: JS 없이 전 콘텐츠 노출
import type { Metadata } from "next";
import Link from "next/link";
import { CommandCta } from "@/components/landing/command-cta";
import { Contact } from "@/components/landing/contact";
import { Faq } from "@/components/landing/faq";
import { contactHref } from "@/lib/contact.ts";
import { StatCard } from "@/components/report/stat-card";
import { SAMPLE, SAMPLE_MARATHON } from "@/lib/sample.ts";
import { Badge } from "@/components/ui/badge";
import { SITE_DESCRIPTION } from "./layout";

// 04 §메타데이터·색인 규약 — 쿼리(`?from=report`)는 별개 문서가 아니다
export const metadata: Metadata = { alternates: { canonical: "/" } };

// 04 §JSON-LD 페이로드 — 값 전부 고정, 사용자 데이터가 들어갈 자리가 없다
const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "scored",
  description: SITE_DESCRIPTION,
  applicationCategory: "DeveloperApplication",
  operatingSystem: "macOS, Windows, Linux",
  offers: { "@type": "Offer", price: "0", priceCurrency: "KRW" },
  url: "https://scored.kr",
};

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-16 md:px-6 md:py-24">
      {/* 구조화 데이터는 실행 코드가 아니라 네이티브 script (Next.js JSON-LD 가이드) */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <div className="grid gap-12 md:grid-cols-2 md:items-start md:gap-16">
        <div className="flex flex-col gap-6">
          {/* EL-LAND-005 신뢰 배지 — CPY-COM-001 */}
          <Link href="/how" className="w-fit rounded-lg focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
            <Badge variant="secondary" className="px-3 py-1">
              서버 전송 0 — 분석은 전부 내 컴퓨터에서
            </Badge>
          </Link>

          {/* EL-LAND-001 — CPY-LAND-001 · CPY-LAND-006 */}
          <h1 className="text-4xl font-bold tracking-tight md:text-5xl">
            흩어진 AI 코딩 기록을, 한눈에.
          </h1>
          <p className="text-base leading-7 text-muted-foreground">
            Claude Code에서 사용한 프롬프트부터 작업 내역과 사용량까지, 하루의 AI 코딩 활동을 하나의 리포트로 확인하세요.
          </p>

          <CommandCta />
        </div>

        {/* EL-LAND-003 샘플 미리보기 */}
        <section aria-labelledby="sample-heading" className="flex flex-col gap-3">
          <h2 id="sample-heading" className="text-sm text-muted-foreground">
            이런 성적표가 나옵니다 (샘플)
          </h2>
          <StatCard payload={SAMPLE} />
          {/* 2장째는 md+ 전용 — 모바일에선 CTA가 첫 화면에서 밀린다 (SCR-001 §16) */}
          <div className="hidden md:block">
            <StatCard payload={SAMPLE_MARATHON} />
          </div>
        </section>
      </div>

      <Faq />
      <Contact />

      <footer className="mt-24 flex flex-wrap items-center gap-6 border-t border-border pt-8 text-sm text-muted-foreground">
        {/* EL-LAND-006 */}
        <a href="https://github.com/jongyeon01/scored" className="underline-offset-4 hover:underline" target="_blank" rel="noopener noreferrer">
          GitHub
        </a>
        <Link href="/how" className="underline-offset-4 hover:underline">
          처리 방식
        </Link>
        {/* EL-LAND-009 */}
        <a href={contactHref()} className="underline-offset-4 hover:underline">
          문의
        </a>
        <a
          href="https://www.jongyeon.dev"
          target="_blank"
          rel="noopener noreferrer"
          className="underline-offset-4 hover:underline"
        >
          by BANKAN
        </a>
      </footer>
    </main>
  );
}
