// BR-012 재설명 구간 감지 — 판정식·수치는 08 §계산 규칙 "재설명 판정"이 SSOT (값을 바꾸면 거기부터)
export type Prompt = { id: string; ts: number; text: string };
export type Hit = { id: string; to: string }; // 재설명 프롬프트 → 연결 대상(최초 요구 쪽)

const WINDOW = 3;
const MIN_SIMILARITY = 0.4;
const MIN_LEN = 20;
// 명시 표현 — 이 목록의 SSOT는 08 BR-012. 걸리면 의도가 분명해 길이·유사도와 무관하게 후보로 본다
const EXPLICIT = /아까\s*(말|얘기|이야기)|다시\s*(설명|말(하|할))|그게\s*아니|내\s*말은|기존\s*(그대로|대로)\s*(유지|둬|놔)|왜\s*또|(말했|얘기했)잖|그거\s*말고/;

const norm = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();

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
export function segments(session: Prompt[], hits: Hit[]): string[][] {
  const to = new Map(hits.map((h) => [h.id, h.to]));
  const root = (id: string): string => (to.has(id) ? root(to.get(id)!) : id);
  const groups = new Map(hits.map((h) => [root(h.id), [] as string[]]));
  for (const p of session) groups.get(to.has(p.id) ? root(p.id) : p.id)?.push(p.id); // 재설명과 무관한 프롬프트는 그룹이 없어 건너뜀
  return [...groups.values()].sort((a, b) => order(a[0]!) - order(b[0]!));
  function order(id: string) { return session.findIndex((p) => p.id === id); }
}

// 살아남은 세션(파일)마다 판정 → id 중복 제거. analyze(웹 집계)와 report(원문 섹션)가 같은 입력으로 호출해 숫자가 어긋나지 않게 한다
export function detectAll(byFile: Map<string, Prompt[]>, live: Set<string>): Hit[] {
  const seen = new Set<string>();
  const out: Hit[] = [];
  for (const [file, list] of byFile) {
    if (!live.has(file)) continue;
    for (const h of detectReexplain([...list].sort((a, b) => a.ts - b.ts)))
      if (!seen.has(h.id)) { seen.add(h.id); out.push(h); }
  }
  return out;
}
