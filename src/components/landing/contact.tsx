"use client";
// SCR-001 EL-LAND-008 — 메일 앱이 없으면 mailto가 무반응이라 주소 노출과 복사를 함께 둔다
import { useState } from "react";
import { ContactLink } from "@/components/contact-link";
import { Button } from "@/components/ui/button";
import { CONTACT_EMAIL } from "@/lib/contact.ts";

export function Contact() {
  const [notice, setNotice] = useState("");

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(CONTACT_EMAIL);
      setNotice("주소를 복사했어요");
    } catch {
      setNotice("복사하지 못했어요 — 주소를 직접 선택해 주세요");
    }
  }

  return (
    <section aria-labelledby="contact-heading" className="mt-8 flex flex-wrap items-center justify-between gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="contact-heading" className="text-base font-medium">찾는 답이 없나요?</h2>
        <p className="text-sm text-muted-foreground">불편한 점이나 바라는 기능을 메일로 알려주세요.</p>
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-3">
          <ContactLink />
          <Button variant="outline" onClick={onCopy} className="h-11 px-4">
            주소 복사
          </Button>
        </div>
        {/* 자리를 미리 잡아 둔다 — 안내가 뜰 때 푸터가 밀리지 않게 */}
        <p aria-live="polite" className="min-h-5 text-sm text-primary-text">{notice}</p>
      </div>
    </section>
  );
}
