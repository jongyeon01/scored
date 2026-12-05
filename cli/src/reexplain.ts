// BR-012 재설명 구간 감지 — 판정식·수치는 08 §계산 규칙 "재설명 판정"이 SSOT (값을 바꾸면 거기부터)
// answered: 직전 프롬프트 뒤에 같은 세션의 AI 응답이 1회 이상 있었는가 (BR-012 전제, MVP v3.2)
export type Prompt = { id: string; ts: number; text: string; answered: boolean };
// detectAll 입력 = 한 세션의 대화 (user·assistant 섞임). assistant는 텍스트·도구 호출이 있는 응답만 넣는다
export type Turn = { role: "user" | "assistant"; id: string; ts: number; text: string };
export type Hit = { id: string; to: string }; // 재설명 프롬프트 → 연결 대상(최초 요구 쪽)

const WINDOW = 3;
const MIN_SIMILARITY = 0.4;
const MIN_LEN = 20;
// 명시 표현 — 이 목록의 SSOT는 08 BR-012. 걸리면 의도가 분명해 길이·유사도와 무관하게 후보로 본다
const EXPLICIT = /아까\s*(말|얘기|이야기)|다시\s*(설명|말(하|할))|그게\s*아니|내\s*말은|기존\s*(그대로|대로)\s*(유지|둬|놔)|왜\s*또|(말했|얘기했)잖|그거\s*말고/;

// BR-012 비교 텍스트: 경로(/·~/·./·../ 시작, "\\ " 이스케이프 공백 포함)와 [Image #n]을 지우고 비교한다.
// 경로는 요구 설명이 아닌데 길고 서로 겹쳐 유사도를 지배한다. 첨부만 있는 프롬프트는 빈 문장이 되어 길이 조건에서 빠진다
const PATH = /(?:~|\.{1,2})?\/(?:\\ |\S)+/g;
const IMAGE = /\[Image #\d+\]/g;

const norm = (t: string) => t.replace(PATH, " ").replace(IMAGE, " ").replace(/\s+/g, " ").trim().toLowerCase();

function bigrams(t: string): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  let both = 0;
  for (const x of a) if (b.has(x)) both++;
  const union = a.size + b.size - both;
  return union === 0 ? 0 : both / union;
}

// 한 세션의 시간순 프롬프트 → 재설명 후보 (세션을 넘는 재설명은 보지 않는다)
export function detectReexplain(session: Prompt[]): Hit[] {
  const texts = session.map((p) => norm(p.text));
  const grams = texts.map(bigrams);
  const hits: Hit[] = [];
  for (let i = 1; i < session.length; i++) {
    // AI 답이 오기 전에 다시 보낸 것은 사용자가 스스로 고친 것(오타·덧붙이기) — 재설명이 아니다
    if (!session[i]!.answered) continue;
    let best = -1, score = 0;
    if (texts[i]!.length >= MIN_LEN)
      for (let k = Math.max(0, i - WINDOW); k < i; k++) {
        const sim = jaccard(grams[i]!, grams[k]!);
        if (sim >= score) { score = sim; best = k; } // 동률이면 더 최근 것
      }
    // 유사도 매칭이 있으면 그쪽이 연결 대상, 명시 표현만으로 걸리면 직전 프롬프트
    if (score >= MIN_SIMILARITY) hits.push({ id: session[i]!.id, to: session[best]!.id });
    else if (EXPLICIT.test(texts[i]!)) hits.push({ id: session[i]!.id, to: session[i - 1]!.id });
  }
  return hits;
}

// 구간 = 최초 요구 + 연결된 재설명들. 체인(A→B→C)은 맨 앞(A)으로 묶는다. 구간·구성원 모두 세션 시간순
export function segments(session: { id: string }[], hits: Hit[]): string[][] {
  const to = new Map(hits.map((h) => [h.id, h.to]));
  const root = (id: string): string => (to.has(id) ? root(to.get(id)!) : id);
  const groups = new Map(hits.map((h) => [root(h.id), [] as string[]]));
  for (const p of session) groups.get(to.has(p.id) ? root(p.id) : p.id)?.push(p.id); // 재설명과 무관한 프롬프트는 그룹이 없어 건너뜀
  return [...groups.values()].sort((a, b) => order(a[0]!) - order(b[0]!));
  function order(id: string) { return session.findIndex((p) => p.id === id); }
}

// 살아남은 세션(파일)마다 판정 → id 중복 제거. analyze(웹 집계)와 report(원문 섹션)가 같은 입력으로 호출해 숫자가 어긋나지 않게 한다
export function detectAll(byFile: Map<string, Turn[]>, live: Set<string>): Hit[] {
  const seen = new Set<string>();
  const out: Hit[] = [];
  for (const [file, turns] of byFile) {
    if (!live.has(file)) continue;
    const prompts: Prompt[] = [];
    let answered = false;
    for (const t of [...turns].sort((a, b) => a.ts - b.ts)) {
      if (t.role === "assistant") { answered = true; continue; }
      prompts.push({ id: t.id, ts: t.ts, text: t.text, answered });
      answered = false;
    }
    for (const h of detectReexplain(prompts))
      if (!seen.has(h.id)) { seen.add(h.id); out.push(h); }
  }
  return out;
}
