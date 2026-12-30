// REQ-CLI-003 로컬 대화 리포트 — ~/.scored/{day}.html (원문은 이 파일에만, 14 §2)
import { readdir, unlink, writeFile, mkdir, lstat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { parseLine, liveSessions, type Input } from "./analyze.ts";
import { boundaryDay, localHour, shiftDay } from "./time.ts";
import { detectAll, segments } from "./reexplain.ts";
import { CPY } from "./copy.ts";
import { CSP, FILTER_CSS, SCRIPT, filterBar } from "./report-filter.ts";
import { judge } from "./judge.ts";
import { rows } from "./rows.ts";
import type { Payload } from "./types.ts";

// id: user = uuid(없으면 ts:text), assistant = message.id — 중복 제거 키이자 재설명 앵커(#p-{id})의 원천
export type Turn = { role: "user" | "assistant"; id: string; ts: number; text: string; tools: string[] };
export type Session = { file: string; project: string; ts: number; turns: Turn[]; prompts: number; summary: string | null };

const DATED_HTML = /^\d{4}-\d{2}-\d{2}\.html$/; // 삭제 대상 판별 — 이 패턴 밖은 절대 건드리지 않는다

// 프로젝트명: 로그의 작업 폴더(cwd)가 디렉터리명(-Users-me-my-app)과 일치할 때만 믿는다 — 디렉터리명은 구분자가 전부 '-'라
// my-app과 your-app이 둘 다 app이 된다. 일치하는 cwd가 없으면 마지막 조각으로 폴백
function cwdName(file: string, line: string): string | null {
  const m = /"cwd":("(?:[^"\\]|\\.)*")/.exec(line);
  if (!m) return null;
  try {
    const cwd = JSON.parse(m[1]!) as string;
    return cwd.replace(/[^A-Za-z0-9]/g, "-") === basename(dirname(file)) ? basename(cwd) : null;
  } catch { return null; }
}
const projectOf = (file: string): string => basename(dirname(file)).split("-").filter(Boolean).pop() ?? "?";

// Claude Code가 자리를 비운 사이 남기는 요약. 내부 기록이라 형식이 바뀔 수 있다 — 못 읽으면 첫 질문으로 폴백
type Recap = { ts: number; text: string };
function parseRecap(line: string): Recap | null {
  if (!line.includes('"away_summary"')) return null;
  try {
    const o = JSON.parse(line);
    const ts = Date.parse(o.timestamp);
    if (o.type !== "system" || o.subtype !== "away_summary" || typeof o.content !== "string" || Number.isNaN(ts)) return null;
    return { ts, text: o.content };
  } catch { return null; }
}

// 카드는 할 일이 아니라 한 일을 보여준다 — 다음 할 일 문장과 설정 안내 꼬리말을 뺀다
function doneOnly(text: string): string | null {
  const body = text.replace(/\s*\((?:turn off|disable) recaps[^)]*\)?\s*$/, "").trim();
  const done = body.split(/(?<=[.!?])\s+/).filter((x) => !/^(?:다음(?:으로|은|에는| 할 일| 단계| 작업)|Next\b)/.test(x)).join(" ");
  return done || body || null;
}

const hhmm = (ts: number, tz: string): string =>
  new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ts);

// 대상일 대화를 파일별로 모으고, 재개 복제본 파일을 제외한다 (CLI-001 §2 세션 정의)
// ponytail: analyze()와 별개로 로그를 한 번 더 읽는다. 실측 2.5s → 5s. 느려지면 대상일 파일만 추려 전달
export const collectSessions = async (input: Input, day: string, tz: string): Promise<Session[]> =>
  (await collectReport(input, day, tz)).sessions;

// segments: 재설명 구간(BR-012) — 각 구간은 [최초 요구, 재설명…] user 턴 (REQ-CLI-003 AC-6)
export async function collectReport(input: Input, day: string, tz: string): Promise<{ sessions: Session[]; segments: Turn[][] }> {
  const turns = new Map<string, Turn[]>();
  const promptIds = new Map<string, Set<string>>();
  const recaps = new Map<string, Recap[]>();
  const names = new Map<string, string>();
  const seenIn = new Map<string, Set<string>>(); // 파일 안 중복(같은 message.id 여러 줄)만 여기서 거른다

  for await (const [file, line] of input as AsyncIterable<[string, string]>) {
    const recap = parseRecap(line);
    if (recap) {
      if (boundaryDay(recap.ts, tz) === day) recaps.set(file, [...(recaps.get(file) ?? []), recap]);
      continue;
    }
    const r = parseLine(line);
    if (!r || boundaryDay(r.ts, tz) !== day) continue;
    if (!names.has(dirname(file))) {
      const name = cwdName(file, line);
      if (name) names.set(dirname(file), name);
    }
    let seen = seenIn.get(file);
    if (!seen) seenIn.set(file, (seen = new Set()));
    if (r.type === "user") {
      if (r.text === null) continue; // §2 필터 통과분만 — tool_result·메타는 대화가 아니다
      const id = r.uuid ?? `${r.ts}:${r.text}`;
      let ids = promptIds.get(file);
      if (!ids) promptIds.set(file, (ids = new Set()));
      ids.add(id);
      if (seen.has(id)) continue;
      seen.add(id);
      push(turns, file, { role: "user", id, ts: r.ts, text: r.text, tools: [] });
    } else {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      const text = r.texts.join("\n\n");
      const tools = r.tools.map(([, name]) => name);
      if (text || tools.length) push(turns, file, { role: "assistant", id: r.id, ts: r.ts, text, tools });
    }
  }

  // 파일 간 중복 제거는 세션 판정 *뒤에* 한다 — 먼저 하면 재개 복제본(먼저 읽힌 쪽)에 배정된 공유 턴이
  // 복제본과 함께 버려져 살아남은 세션의 대화 앞부분이 사라진다 (2026-12-05 재현·수정)
  const live = liveSessions(promptIds);
  // 재설명 판정은 파일 간 중복 제거 *전* 파일별 대화로 — analyze()와 같은 입력이라 웹 숫자와 리포트 구간이 일치한다
  const hits = detectAll(turns, live); // user·assistant를 그대로 — AI 응답 여부가 판정 전제 (BR-012)
  const seen = new Set<string>();
  const sessions = [...turns]
    .filter(([file]) => live.has(file))
    .map(([file, list]) => ({ file, list: list.sort((a, b) => a.ts - b.ts) }))
    .sort((a, b) => a.list[0]!.ts - b.list[0]!.ts)
    .map(({ file, list }) => {
      // 부분적으로 겹치는 두 살아남은 세션: 겹친 턴은 먼저 시작한 세션에만 남긴다
      const own = list.filter((t) => !seen.has(t.id) && seen.add(t.id));
      const ts = own[0]?.ts ?? 0;
      // 이어받은 세션 파일에는 이전 세션의 요약도 복사돼 있다 — 자기 대화가 시작된 뒤의 것만
      const last = (recaps.get(file) ?? []).filter((x) => x.ts >= ts).sort((a, b) => a.ts - b.ts).pop();
      return {
        file, project: names.get(dirname(file)) ?? projectOf(file), ts, turns: own,
        prompts: own.filter((t) => t.role === "user").length, summary: last ? doneOnly(last.text) : null,
      };
    })
    .filter((s) => s.turns.length > 0);
  const users = sessions.flatMap((s) => s.turns.filter((t) => t.role === "user")).sort((a, b) => a.ts - b.ts);
  const byId = new Map(users.map((t) => [t.id, t]));
  return { sessions, segments: segments(users, hits).map((ids) => ids.map((id) => byId.get(id)!)) };
}

function push(m: Map<string, Turn[]>, file: string, t: Turn): void {
  const list = m.get(file);
  if (list) list.push(t);
  else m.set(file, [t]);
}

const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const CSS = `:root{color-scheme:light dark;--bg:#fafaf9;--fg:#1c1917;--card:#fff;--mut:#57534e;--rule:#e7e5e4;--me:#c2410c;--mebg:#fff7ed;--meline:#fed7aa;--go:oklch(.5 .15 150)}
@media(prefers-color-scheme:dark){:root{--bg:#1c1917;--fg:#e7e5e4;--card:#292524;--mut:#a8a29e;--rule:#44403c;--me:#fb923c;--mebg:#2c1d13;--meline:#9a3412;--go:oklch(.48 .14 150)}}
body{max-width:68rem;margin:0 auto;padding:3rem 1rem 4rem;font:16px/1.6 Pretendard,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;background:var(--bg);color:var(--fg);word-break:keep-all;overflow-wrap:anywhere}
h1,h2,h3,p,dl,dd{margin:0}h1{font-size:1.5rem;line-height:1.4}h2{font-size:1.25rem;line-height:1.4;font-weight:600}h3{font-size:1.06rem;line-height:1.5}
.sub{color:var(--mut);font-size:.875rem}.time{font-size:.94rem;font-weight:600;font-variant-numeric:tabular-nums}
.cols{display:flex;flex-wrap:wrap;align-items:flex-start;gap:3rem;margin-top:2rem}
.score{flex:1 1 20rem;box-sizing:border-box;min-width:0;display:grid;gap:1.5rem;padding:1.5rem;background:var(--card);border:1px solid var(--rule);border-radius:14px}
.top{display:flex;justify-content:space-between;align-items:center;gap:.75rem}.grade{border:1px solid var(--rule);border-radius:99px;padding:.1rem .75rem;font-size:.875rem;font-weight:700}
.type{font-size:2.25rem;line-height:1.25;font-weight:800;letter-spacing:-.02em;margin:.75rem 0}
dl{display:grid;gap:.75rem}dl div{display:flex;justify-content:space-between;align-items:baseline;gap:1rem;padding-bottom:.5rem;border-bottom:1px solid var(--rule)}
dt{flex:none;font-size:.875rem;color:var(--mut)}dd{min-width:0;text-align:right;font-weight:600;font-variant-numeric:tabular-nums}
.go{display:flex;align-items:center;justify-content:center;min-height:2.75rem;margin-bottom:.5rem;border-radius:10px;background:var(--go);color:#fff;font-size:.94rem;font-weight:600;text-decoration:none}
.work{flex:999 1 35rem;min-width:min(100%,20rem)}.proj{margin-top:2rem}.ph{display:flex;flex-wrap:wrap;align-items:baseline;gap:.25rem .75rem;margin-bottom:.75rem}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,18.75rem),1fr));gap:1rem}
.ses{min-width:0;box-sizing:border-box;padding:0 1.25rem;background:var(--card);border:1px solid var(--rule);border-radius:14px}.ses[open]{grid-column:1/-1}
summary{display:flex;flex-direction:column;gap:.5rem;padding:1.25rem 0 .5rem;cursor:pointer;list-style:none}summary::-webkit-details-marker{display:none}
.meta{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 .5rem}.did{font-weight:600}
.more{display:inline-flex;align-items:center;gap:.25rem;min-height:2.75rem;font-size:.875rem;font-weight:600;color:var(--mut)}[open]>summary svg{transform:rotate(180deg)}
.t{margin:0 0 1rem}.who{font-size:.8rem;font-weight:600;color:var(--mut);margin-bottom:.25rem}.me .who{color:var(--me)}
.body{white-space:pre-wrap;padding:.75rem 1rem;line-height:1.7;background:var(--card);border:1px solid var(--rule);border-radius:6px}.me .body{background:var(--mebg);border-color:var(--meline)}
.tool{font-size:.8rem;color:var(--mut);margin-top:.25rem}
.re{margin-bottom:1.5rem;padding-bottom:.5rem;border-bottom:1px solid var(--rule)}.re h4{margin:0;font-size:.94rem}.re .sub{margin-bottom:1rem}.seg+.seg{padding-top:1rem;border-top:1px dashed var(--rule)}.re a{color:inherit}
:is(a,summary):focus-visible{outline:2px solid #ea580c;outline-offset:2px}`;

const CHEVRON = `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`;

const koDay = (day: string): string => {
  const [y, m, d] = day.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
};

// 하루는 05:00에 바뀐다(BR-011). 날짜는 맨 위에만 있어 자정을 넘긴 시각은 따로 밝힌다
function span(from: number, to: number, tz: string): string {
  const late = (ts: number) => localHour(ts, tz) < 5;
  const next = `${CPY["LOCAL-023"]} `;
  return `${late(from) ? next : ""}${hhmm(from, tz)} ~ ${late(to) && !late(from) ? next : ""}${hhmm(to, tz)}`;
}
const endOf = (s: Session): number => s.turns.at(-1)?.ts ?? s.ts;

function scorecard(p: Payload, url: string): string {
  // BR-002: 10개 미만이면 판정하지 않는다 (judge의 전제)
  const j = p.stats.prompts < 10 ? null : judge(p);
  const list = rows(p).map(({ label, to, text }) => `<div><dt>${esc(label)}</dt><dd>${esc(text(to))}</dd></div>`).join("");
  return `<section class="score" aria-label="${CPY["LOCAL-016"]}"><div>
<div class="top"><span class="sub">${CPY["LOCAL-016"]}</span>${j ? `<span class="grade">${j.grade} · ${j.score}점</span>` : ""}</div>
${j ? `<h2 class="type">${esc(j.typeName)}</h2><p class="sub">${esc(j.copy)}</p>` : `<p class="sub">${CPY["ERR-003"]}</p>`}
</div><dl>${list}</dl>
<div><a class="go" href="${esc(url)}" target="_blank" rel="noreferrer">${CPY["LOCAL-017"]}</a><p class="sub">${CPY["LOCAL-018"]}</p></div></section>`;
}

export type View = { payload: Payload; url: string; tz: string; segments?: Turn[][] };

export function renderReport(sessions: Session[], { payload, url, tz, segments: segs = [] }: View): string {
  const { day } = payload;
  // 앵커는 렌더 순번(p-k) — uuid가 없는 레코드의 대체 키(ts:원문)는 공백·따옴표를 품어 href로 쓸 수 없다
  const anchor = new Map<string, string>();
  for (const s of sessions) for (const t of s.turns) if (t.role === "user") anchor.set(t.id, `p-${anchor.size}`);

  const card = (s: Session): string => {
    const ids = new Set(s.turns.map((t) => t.id));
    const mine = segs.filter((seg) => ids.has(seg[0]!.id));
    const items = mine.map((seg) => `<div class="seg">${seg.map((t) =>
      `<div class="t me"><div class="who">${hhmm(t.ts, tz)} · <a href="#${anchor.get(t.id)}">${esc(CPY["LOCAL-004"])}</a></div><div class="body">${esc(t.text)}</div></div>`).join("")}</div>`).join("\n");
    const re = mine.length ? `<section class="re"><h4>${esc(CPY["LOCAL-001"])}</h4><p class="sub">${esc(CPY["LOCAL-003"])}</p>\n${items}</section>` : "";
    const turns = s.turns.map((t) => {
      const tools = t.tools.map((name) => `<div class="tool">▸ ${esc(name)}</div>`).join("");
      const text = t.text ? `<div class="body">${esc(t.text)}</div>` : "";
      const id = t.role === "user" ? ` id="${anchor.get(t.id)}"` : "";
      return `<div class="t${t.role === "user" ? " me" : ""}"${id}><div class="who">${t.role === "user" ? "나" : "Claude"} · ${hhmm(t.ts, tz)}</div>${text}${tools}</div>`;
    }).join("\n");
    const first = s.turns.find((t) => t.role === "user")?.text.replace(/\s+/g, " ").trim() ?? "";
    const did = s.summary
      ? `<span class="did">${esc(s.summary)}</span>`
      : !first ? "" : `<span>“${esc(first.length > 80 ? `${first.slice(0, 80)}…` : first)}”</span><span class="sub">${CPY["LOCAL-020"]}</span>`;
    const again = mine.length ? ` · ${CPY["LOCAL-022"](mine.length)}` : "";
    return `<details class="ses"><summary><span class="meta"><span class="time">${span(s.ts, endOf(s), tz)}</span><span class="sub">${CPY["LOCAL-025"](s.prompts)}${again}</span></span>
${did}<span class="more">${CPY["LOCAL-021"]}${CHEVRON}</span></summary>
${re}<div class="turns">${turns}</div></details>`;
  };

  // 폴더 전체 경로로 묶는다. sessions가 시작 시각 순이라 Map의 삽입 순서가 곧 프로젝트의 첫 세션 순
  const projects = new Map<string, Session[]>();
  for (const s of sessions) projects.set(dirname(s.file), [...(projects.get(dirname(s.file)) ?? []), s]);
  const body = [...projects.values()].map((list) => {
    const prompts = list.reduce((n, s) => n + s.prompts, 0);
    return `<section class="proj"><div class="ph"><h3>${esc(list[0]!.project)}</h3><span class="time">${span(list[0]!.ts, Math.max(...list.map(endOf)), tz)}</span><span class="sub">${CPY["LOCAL-024"](list.length, prompts)}</span></div>
<div class="cards">${list.map(card).join("\n")}</div></section>`;
  }).join("\n");

  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${day} 대화 기록 — scored</title><style>${CSS}
${FILTER_CSS}</style></head><body><main>
<h1>${koDay(day)}</h1><p class="sub">${CPY["LOCAL-015"]}</p>
<div class="cols">${scorecard(payload, url)}
<section class="work"><h2>${CPY["LOCAL-019"]}</h2>
${filterBar()}
${body}
<p class="none" hidden>${CPY["LOCAL-014"]}</p></section></div>
</main><script>${SCRIPT}</script>
</body></html>`;
}

// 최근 7 경계일 밖 리포트 삭제 — DATED_HTML 정확 매치 + 일반 파일만 (REQ-CLI-003 AC-5)
export async function pruneOld(dir: string, day: string): Promise<void> {
  const keep = new Set(Array.from({ length: 7 }, (_, i) => `${shiftDay(day, i - 6)}.html`));
  let names: string[];
  try { names = await readdir(dir); } catch { return; }
  for (const name of names) {
    if (!DATED_HTML.test(name) || keep.has(name)) continue;
    try {
      if (!(await lstat(join(dir, name))).isFile()) continue; // 디렉터리·심볼릭 링크는 제외
      await unlink(join(dir, name));
    } catch { /* 삭제 실패는 무시 — 리포트 생성이 우선 */ }
  }
}

export async function writeReport(dir: string, day: string, html: string): Promise<string> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `${day}.html`);
  await writeFile(path, html, { encoding: "utf8", mode: 0o600 });
  return path;
}
