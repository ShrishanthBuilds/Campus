import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppShell } from "../components/AppShell";
import "./globals.css";
import "./motion.css";
import "./depth.css";

export const metadata: Metadata = {
  title: "SmartCampus AI",
  description: "AI-powered college information and resource management",
};

const PREPAINT_TIER_AND_THEME_SCRIPT = `
(function () {
  try {
    var d = document.documentElement;
    var mem = navigator.deviceMemory || 4;
    var cores = navigator.hardwareConcurrency || 4;
    var conn = navigator.connection;
    var saveData = !!(conn && conn.saveData);
    var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    var tier = (reduce || saveData || mem <= 1 || cores <= 2) ? "low"
             : (mem <= 2 || cores === 3) ? "mid" : "high";
    var saved = localStorage.getItem("sc_perf");
    d.dataset.perf = reduce ? "low" : ((saved === "low" || saved === "mid" || saved === "high") ? saved : tier);
    d.dataset.motion = reduce ? "reduce" : "full";
    var savedTheme = localStorage.getItem("sc_theme");
    var sysDark = matchMedia("(prefers-color-scheme: dark)").matches;
    d.dataset.theme = (savedTheme === "light" || savedTheme === "dark") ? savedTheme : (sysDark ? "dark" : "light");
  } catch (e) {
    document.documentElement.dataset.perf = "low";
    document.documentElement.dataset.theme = "light";
  }
})();
`.trim();

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREPAINT_TIER_AND_THEME_SCRIPT }} />
      </head>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
