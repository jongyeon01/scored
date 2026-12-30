// REQ-CLI-003 AC-7 리포트 검색·필터 — 브라우저에서 도는 스크립트와 그 화면 조각.
// 대화 원문이 있는 파일이라 외부 요청은 CSP로 막고, 스크립트는 해시가 일치하는 이것 하나만 실행된다
import { createHash } from "node:crypto";
import { CPY } from "./copy.ts";

// tsconfig에 DOM 타입이 없어 문자열로 둔다(cli 의존성·빌드 불변). 동작 검증은 e2e/local-report.spec.ts
export const SCRIPT = String.raw`(() => {
  const all = (s, r = document) => [...r.querySelectorAll(s)];
  const [bar] = all(".bar"), [q] = all("#q"), [count] = all("#n"), [clear] = all("#r");
  const [none] = all(".none"), [work] = all(".work"), who = all("[name=w]"), projects = all(".proj");
  let opened = null; // 필터를 걸기 직전에 펼쳐져 있던 카드 — 지우면 그대로 되돌린다
  const sessions = all(".ses").map((el) => ({ el, re: el.querySelector(".re"), turns: all(".turns .t", el).map((t) => ({ el: t, me: t.classList.contains("me"), body: t.querySelector(".body") })) }));

  function unmark() {
    for (const m of all("mark")) { const p = m.parentNode; m.replaceWith(m.textContent); p.normalize(); }
  }
  function mark(body, word) {
    const text = body.firstChild;
    for (const m of [...text.data.matchAll(word)].reverse()) {
      const hit = text.splitText(m.index);
      hit.splitText(m[0].length);
      const el = document.createElement("mark");
      hit.replaceWith(el);
      el.append(hit);
    }
  }
  function run() {
    unmark();
    const typed = q.value.trim(), from = who.find((r) => r.checked).value;
    const word = typed && new RegExp(typed.replace(/[.*+?^{}$()|[\]\\]/g, "\\$&"), "gi");
    const on = Boolean(typed || from);
    if (on && !opened) opened = sessions.map((s) => s.el.open);
    let total = 0;
    sessions.forEach((s, i) => {
      let shown = 0;
      for (const t of s.turns) {
        const ok = (!from || (from === "me") === t.me) && (!word || (t.body !== null && t.body.textContent.search(word) >= 0));
        t.el.hidden = !ok;
        if (!ok) continue;
        shown++;
        if (word) mark(t.body, word);
      }
      s.el.hidden = on && shown === 0;
      if (on) s.el.open = shown > 0;
      else if (opened) s.el.open = opened[i];
      if (s.re) s.re.hidden = on; // 같은 질문이 위아래로 두 번 보이지 않게
      total += shown;
    });
    if (!on) opened = null;
    for (const p of projects) p.hidden = all(".ses", p).every((el) => el.hidden);
    none.hidden = !on || total > 0;
    clear.hidden = !on;
    count.textContent = on ? count.dataset.label.replace("{n}", total) : "";
  }
  function change() { run(); if (work.getBoundingClientRect().top < 0) work.scrollIntoView(); } // 아래쪽에서 거르면 남은 결과가 화면 위로 지나가 버린다

  q.oninput = change;
  for (const r of who) r.onchange = change;
  clear.onclick = () => { q.value = ""; who[0].checked = true; change(); q.focus(); };
  bar.hidden = false; // JS가 꺼져 있으면 동작하지 않는 도구를 보이지 않는다
  run(); // 새로고침 때 브라우저가 되살린 입력값과 화면을 맞춘다
})();`;

export const CSP = `default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${createHash("sha256").update(SCRIPT).digest("base64")}'; base-uri 'none'; form-action 'none'`;

export const FILTER_CSS = `:root{--line:#a8a29e;--on:#1c1917;--onfg:#fff;--hit:#fde68a}
@media(prefers-color-scheme:dark){:root{--line:#78716c;--on:#e7e5e4;--onfg:#1c1917;--hit:#854d0e}}
[hidden]{display:none!important}mark{background:var(--hit);color:inherit;border-radius:2px}
.bar{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center;background:var(--bg);padding:1rem 0 0}
.bar input[type=search]{flex:1 1 13rem;min-width:0;font:inherit;height:2.75rem;box-sizing:border-box;padding:0 .8rem;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:inherit}
.who3{display:flex;margin:0;padding:0;border:0}
.who3 label{font-size:.85rem;line-height:1.25rem;padding:.7rem .8rem;border:1px solid var(--line);cursor:pointer}
.who3 label:not(:first-child){border-left:0}.who3 label:not(:last-child){border-right:0}.who3 label:first-child{border-radius:6px 0 0 6px}.who3 label:last-child{border-radius:0 6px 6px 0}.who3 input{position:absolute;opacity:0}
.who3 label:has(:checked){background:var(--on);color:var(--onfg)}
.who3 label:has(:focus-visible),.bar :is(input[type=search],button):focus-visible{outline:2px solid #ea580c;outline-offset:2px}
.info{flex-basis:100%;display:flex;gap:.8rem;font-size:.85rem;color:var(--mut)}
.info button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;text-decoration:underline}.none{color:var(--mut);margin-top:2rem}
@media(min-width:900px){.bar{position:sticky;top:0;z-index:1;padding-bottom:.75rem}.proj{margin-top:1.25rem}.t{scroll-margin-top:8rem}}`;

export function filterBar(): string {
  const who = [["", CPY["LOCAL-006"]], ["me", CPY["LOCAL-007"]], ["ai", CPY["LOCAL-008"]]]
    .map(([v, label], i) => `<label><input type="radio" name="w" value="${v}"${i === 0 ? " checked" : ""}>${label}</label>`).join("");
  return `<div class="bar" role="search" hidden><input id="q" type="search" autocomplete="off" placeholder="${CPY["LOCAL-005"]}" aria-label="${CPY["LOCAL-005"]}">
<fieldset class="who3" aria-label="${CPY["LOCAL-009"]}">${who}</fieldset>
<div class="info"><span id="n" role="status" data-label="${CPY["LOCAL-012"]}"></span><button id="r" type="button" hidden>${CPY["LOCAL-013"]}</button></div></div>`;
}
