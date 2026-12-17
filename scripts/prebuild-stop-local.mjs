import { execSync } from "node:child_process";
import process from "node:process";

if (process.platform === "win32" && !process.env.CI && !process.env.RENDER) {
  try {
    execSync(
      'powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 3010,4010 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { taskkill /T /F /PID $_ 2>$null | Out-Null }"',
      { stdio: "ignore", timeout: 8000 },
    );
  } catch {
    // Best-effort cleanup so Next.js/API never serve stale manifests after rebuild
  }
}
