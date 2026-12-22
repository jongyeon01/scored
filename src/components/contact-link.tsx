// 문의 메일 링크 — 랜딩·성적표·오류 화면 공용 (EL-LAND-008 · EL-RPT-009 · EL-RES-006)
import { CONTACT_EMAIL, contactHref } from "@/lib/contact.ts";

export function ContactLink({ errorCode }: { errorCode?: string }) {
  return (
    <a
      href={contactHref(errorCode)}
      className="inline-flex min-h-6 items-center rounded-sm font-medium text-primary-text underline underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      {CONTACT_EMAIL}
    </a>
  );
}
