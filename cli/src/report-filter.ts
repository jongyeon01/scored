// REQ-CLI-003 AC-7 리포트 검색·필터 — 브라우저에서 도는 스크립트와 그 화면 조각.
// 대화 원문이 있는 파일이라 외부 요청은 CSP로 막고, 스크립트는 해시가 일치하는 이것 하나만 실행된다
import { createHash } from "node:crypto";
import { CPY } from "./copy.ts";

// tsconfig에 DOM 타입이 없어 문자열로 둔다(cli 의존성·빌드 불변). 동작 검증은 e2e/local-report.spec.ts
export const SCRIPT = String.raw`(() => {
  const all = (s, r = document) => [...r.querySelectorAll(s)];
  const [bar] = all(".bar"), [q] = all("#q"), [pick] = all("#s"), [count] = all("#n"), [clear] = all("#r");
  const [none] = all(".none"), [re] = all(".re"), who = all("[name=w]"), side = all(".side button");
  const sessions = all(".ses").map((el) => ({ el, turns: all(".t", el).map((t) => ({ el: t, me: t.classList.contains("me"), body: t.querySelector(".body") })) }));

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
    const typed = q.value.trim(), from = who.find((r) => r.checked).value, only = pick.value;
    const word = typed && new RegExp(typed.replace(/[.*+?^{}$()|[\]\\]/g, "\\$&"), "gi");
    const on = Boolean(typed || from || only);
    let total = 0;
    sessions.forEach((s, i) => {
      let shown = 0;
      for (const t of s.turns) {
        const ok = (!only || Number(only) === i) && (!from || (from === "me") === t.me) && (!word || (t.body !== null && t.body.textContent.search(word) >= 0));
        t.el.hidden = !ok;
        if (!ok) continue;
        shown++;
        if (word) mark(t.body, word);
      }
      s.el.hidden = shown === 0;
      total += shown;
    });
    re.hidden = on; // 같은 질문이 위아래로 두 번 보이지 않게
    none.hidden = total > 0;
    clear.hidden = !on;
    count.textContent = on ? count.dataset.label.replace("{n}", total) : "";
    for (const b of side) b.setAttribute("aria-pressed", String(b.value === only));
  }
  function change() { run(); scrollTo(0, 0); } // 아래쪽에서 거르면 남은 결과가 화면 위로 지나가 버린다

  q.oninput = pick.onchange = change;
  for (const r of who) r.onchange = change;
  for (const b of side) b.onclick = () => { pick.value = b.value; change(); };
  clear.onclick = () => { q.value = ""; pick.value = ""; who[0].checked = true; change(); q.focus(); };
  bar.hidden = false; // JS가 꺼져 있으면 동작하지 않는 도구를 보이지 않는다
  for (const n of all(".side")) n.hidden = false;
  run(); // 새로고침 때 브라우저가 되살린 입력값과 화면을 맞춘다
})();`;

export const CSP = `default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${createHash("sha256").update(SCRIPT).digest("base64")}'; base-uri 'none'; form-action 'none'`;

export const FILTER_CSS = `:root{--bg:#fafaf9;--line:#a8a29e;--on:#1c1917;--onfg:#fff;--mut:#57534e;--hit:#fde68a}
@media(prefers-color-scheme:dark){:root{--bg:#1c1917;--line:#78716c;--on:#e7e5e4;--onfg:#1c1917;--mut:#a8a29e;--hit:#854d0e}}
[hidden]{display:none!important}mark{background:var(--hit);color:inherit;border-radius:2px}
.bar{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center;background:var(--bg);padding:.8rem 0;border-bottom:1px solid var(--line)}
.bar input[type=search],.bar select{font:inherit;font-size:1rem;height:2.75rem;box-sizing:border-box;padding:0 .8rem;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:inherit}
.bar input[type=search]{flex:1 1 13rem;min-width:0}.bar select{max-width:100%}
.who3{display:flex;margin:0;padding:0;border:1px solid var(--line);border-radius:6px}
.who3 label{font-size:.85rem;line-height:2.65rem;padding:0 .8rem;border-radius:5px;cursor:pointer}.who3 input{position:absolute;opacity:0}
.who3 label:has(:checked){background:var(--on);color:var(--onfg)}
.who3 label:has(:focus-visible),.bar :is(input[type=search],select,button):focus-visible,.side button:focus-visible{outline:2px solid #ea580c;outline-offset:2px}
.info{flex-basis:100%;display:flex;gap:.8rem;min-height:1.5rem;font-size:.85rem;color:var(--mut)}
.info button,.side button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer}.info button{text-decoration:underline}
.none{color:var(--mut)}.side{display:none}
@media(min-width:900px){.bar{position:sticky;top:0;z-index:1}.t{scroll-margin-top:8rem}
body.wide{max-width:68rem;display:grid;grid-template-columns:15rem minmax(0,1fr);gap:0 2.5rem;align-items:start}.wide main{grid-column:2;min-width:0}.wide .bar select{display:none}
.wide .side{display:block;grid-column:1;grid-row:1;position:sticky;top:2rem;max-height:calc(100vh - 4rem);overflow-y:auto;padding:3px}
.side p{font-size:.85rem;color:var(--mut);margin:0 0 .5rem}.side button{display:block;width:100%;text-align:left;padding:.6rem .7rem;border-radius:6px;font-size:.85rem;line-height:1.4;overflow-wrap:anywhere}
.side button[aria-pressed=true]{background:var(--on);color:var(--onfg)}}`;

// titles는 이스케이프를 마친 문자열이어야 한다
export function filterBar(titles: string[]): string {
  const who = [["", CPY["LOCAL-006"]], ["me", CPY["LOCAL-007"]], ["ai", CPY["LOCAL-008"]]]
    .map(([v, label], i) => `<label><input type="radio" name="w" value="${v}"${i === 0 ? " checked" : ""}>${label}</label>`).join("");
  // 세션이 하나면 고를 것이 없다 — 스크립트가 값을 읽으므로 요소는 숨겨서 남긴다
  return `<div class="bar" role="search" hidden><input id="q" type="search" autocomplete="off" placeholder="${CPY["LOCAL-005"]}" aria-label="${CPY["LOCAL-005"]}">
<fieldset class="who3" aria-label="${CPY["LOCAL-009"]}">${who}</fieldset>
<select id="s" aria-label="${CPY["LOCAL-010"]}"${titles.length > 1 ? "" : " hidden"}><option value="">${CPY["LOCAL-011"]}</option>${titles.map((t, i) => `<option value="${i}">${t}</option>`).join("")}</select>
<div class="info"><span id="n" role="status" data-label="${CPY["LOCAL-012"]}"></span><button id="r" type="button" hidden>${CPY["LOCAL-013"]}</button></div></div>`;
}

export function sessionNav(titles: string[]): string {
  if (titles.length < 2) return "";
  return `<nav class="side" aria-label="${CPY["LOCAL-010"]}" hidden><p>${CPY["LOCAL-010"]}</p><button type="button" value="">${CPY["LOCAL-011"]}</button>${titles.map((t, i) => `<button type="button" value="${i}">${t}</button>`).join("")}</nav>`;
}
