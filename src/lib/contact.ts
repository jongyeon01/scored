// 문의 메일 주소·제목의 SSOT (14 §9)
export const CONTACT_EMAIL = "me@jongyeon.dev";

// 자동 입력은 제목(오류 코드까지)만 — 성적·결과 링크를 넣으면 무업로드 원칙이 메일로 샌다
export function contactHref(errorCode?: string): string {
  const subject = errorCode ? `[scored] 문의 (${errorCode})` : "[scored] 문의";
  return `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}`;
}
