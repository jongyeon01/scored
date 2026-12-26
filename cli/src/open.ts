// 기본 브라우저로 URL 열기 — 플랫폼별 명령 (CLI-001 §5). cmd `start` 금지(8,191자 상한)
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

export function openUrl(url: string, platform: NodeJS.Platform = process.platform): Promise<void> {
  const [cmd, args] =
    platform === "darwin" ? ["open", [url]]
    : platform === "win32" ? ["powershell", ["-NoProfile", "-Command", `Start-Process '${url}'`]]
    : ["xdg-open", [url]];
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: "ignore" });
    child.on("error", reject); // 명령 부재(ENOENT) 등
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exit ${code}`))));
  });
}

// Enter 대기 — 입력·출력이 모두 터미널일 때만. 파이프·CI에서 기다리면 영원히 멈춘다
// readline에 output을 넘기지 않아 raw 모드로 바뀌지 않는다 → Ctrl+C는 평소처럼 프로세스를 끝낸다
export function enterWaiter(input: NodeJS.ReadableStream & { isTTY?: boolean }, output: { isTTY?: boolean }): (() => Promise<boolean>) | undefined {
  if (!input.isTTY || !output.isTTY) return undefined;
  return () => new Promise((resolve) => {
    const rl = createInterface({ input });
    rl.once("line", () => { resolve(true); rl.close(); });
    rl.once("close", () => resolve(false)); // Ctrl+D
  });
}
