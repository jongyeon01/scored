// SCR-004 대시보드 계산 — TC-DASH-001-03 이번 주 평균 대비
// week 배열은 오래된→최근(05 규약), 마지막 원소가 대상일

export function weekDelta(values: number[]): number | null {
  if (values.length < 2) return null;
  const others = values.slice(0, -1);
  const avg = others.reduce((a, b) => a + b, 0) / others.length;
  if (avg === 0) return null;
  return Math.round(((values[values.length - 1] - avg) / avg) * 100);
}

// v1.3.0 재설명 집계 (BR-012) — 웹은 숫자만 받는다. 없으면(구버전 CLI ≤0.1.2) 위젯 일부만 생략 (AC-2)
// markers는 24h 타임라인과 같은 05시 시작 회전 순서. 길이가 24가 아니면 손상으로 보고 마커만 버린다
export function reexplainView(r: { n: number; hourly: number[] } | undefined, entry: "cli" | "link") {
  if (!r || typeof r.n !== "number") return null;
  const markers = r.hourly?.length === 24 ? [...r.hourly.slice(5), ...r.hourly.slice(0, 5)] : [];
  // 원문은 실행한 사람의 컴퓨터에만 있다 — 링크로 받은 사람에게 안내하면 없는 파일을 가리키게 된다 (REQ-DASH-002)
  return { n: r.n, markers, localHint: entry === "cli" && r.n > 0 };
}
