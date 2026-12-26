import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { AppShell } from "../components/AppShell";
import { SmartCampusQueryProvider } from "../lib/query-client";
import "./globals.css";
import "./motion.css";
import "./depth.css";
import "./theme-dark.css";
import "./theme-light.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://campusarc.netlify.app"),
  title: "CampusArc — AI-Powered Academic Collaboration",
  description:
    "CampusArc is an AI-powered college collaboration workspace for classes, schedules, notes, assignments, and campus events.",
  openGraph: {
    title: "CampusArc — AI-Powered Academic Collaboration",
    description:
      "AI-powered college collaboration workspace for classes, live schedules, notes, assignments, and campus events.",
    url: "https://campusarc.netlify.app",
    siteName: "CampusArc",
    type: "website",
    images: [
      {
        url: "/images/campus-crest.png",
        width: 512,
        height: 512,
        alt: "CampusArc crest",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: "CampusArc — AI-Powered Academic Collaboration",
    description:
      "AI-powered college collaboration workspace for classes, live schedules, notes, assignments, and campus events.",
    images: ["/images/campus-crest.png"],
  },
  icons: {
    icon: "/images/campus-crest.png",
    shortcut: "/images/campus-crest.png",
    apple: "/images/campus-crest.png",
  },
};

const PREPAINT_TIER_AND_THEME_SCRIPT = `
(function () {
  try {
    var d = document.documentElement;
    var mem = (typeof navigator.deviceMemory === "number" && navigator.deviceMemory > 0) ? navigator.deviceMemory : 4;
    var cores = (typeof navigator.hardwareConcurrency === "number" && navigator.hardwareConcurrency > 0) ? navigator.hardwareConcurrency : 4;
    var conn = navigator.connection;
    var saveData = !!(conn && conn.saveData);
    var reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var tier = (reduce || saveData || mem <= 1.5 || cores <= 2) ? "low"
             : (mem <= 4 || cores <= 4) ? "mid"
             : (mem >= 6 && cores > 4) ? "high" : "mid";
    var saved = null;
    try { saved = localStorage.getItem("sc_perf"); } catch (err) {}
    d.dataset.perf = reduce ? "low" : ((saved === "low" || saved === "mid" || saved === "high") ? saved : tier);
    d.dataset.motion = reduce ? "reduce" : "full";
    var savedTheme = null;
    try { savedTheme = localStorage.getItem("sc_theme"); } catch (err) {}
    d.dataset.theme = savedTheme === "light" ? "light" : "dark";
  } catch (e) {
    document.documentElement.dataset.perf = "low";
    document.documentElement.dataset.motion = "reduce";
    document.documentElement.dataset.theme = "dark";
  }
})();
`.trim();

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREPAINT_TIER_AND_THEME_SCRIPT }} />
      </head>
      <body className={`${plusJakartaSans.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning>
        <SmartCampusQueryProvider>
          <AppShell>{children}</AppShell>
        </SmartCampusQueryProvider>
      </body>
    </html>
  );
}
