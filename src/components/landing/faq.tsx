// SCR-001 EL-LAND-007 — 네이티브 <details>라 클라이언트 JS 없이 열고 닫힌다 (마크업 위생: JS 없이도 콘텐츠 노출)
import { FAQ } from "@/lib/faq.ts";

export function Faq() {
  return (
    <section aria-labelledby="faq-heading" className="mt-24 flex flex-col gap-6">
      <h2 id="faq-heading" className="text-2xl font-semibold">
        자주 묻는 질문
      </h2>
      <div className="divide-y divide-border border-y border-border">
        {FAQ.map(({ q, a }) => (
          <details key={q} className="group">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-4 text-base font-medium focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
              {q}
              <span aria-hidden className="text-muted-foreground motion-safe:transition-transform group-open:rotate-45">
                +
              </span>
            </summary>
            <p className="pb-4 text-base leading-7 text-muted-foreground">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
