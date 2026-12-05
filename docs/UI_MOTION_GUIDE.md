# SmartCampus AI — UI Motion & 3D Architecture Guide

SmartCampus AI ships a layered CSS 3D + selective WebGL 3D experience on the Web/Desktop client and native Flutter 3D motion on Mobile, tuned around a **4 GB RAM baseline device** (300–500 MB browser tab memory budget).

## Performance Tiers & Detection

Web runtime tier detection lives in `apps/web/src/lib/perf-tier.ts`:

- **Low (`low`)**: Reduced motion enabled (`prefers-reduced-motion: reduce`), `navigator.connection.saveData`, very constrained CPU/memory hardware, WebGL unavailable, or manual **Lite** override. Disables continuous ambient animations, 3D tilt, backdrop blur, and WebGL canvases; replaces WebGL regions with lightweight CSS gradient posters (`Poster3D.tsx`). Essential loading indicators (`.sc-spinner`, `.sc-skeleton`) remain active.
- **Balanced (`mid`)**: 4-core / 4 GB class laptops and phones, or automatic runtime downgrade when frame budget is exceeded. Enables CSS 3D cards, staggered scroll reveals, counters, View Transitions, and conservative DPR (`<= 1.5`) WebGL scenes.
- **Full (`high`)**: Capable GPU/CPU hardware or manual **Full** override. Enables translucent glass surfaces (`.sc-glass`), full tilt/highlight depth, and crisp WebGL scenes (`home`, `signin`, `assistant`).

An inline pre-paint script in `apps/web/src/app/layout.tsx` sets `data-perf`, `data-motion`, and `data-theme` on `<html>` before hydration to prevent theme flashes or layout shift. Users can override both **Visual effects** (`Auto / Full / Lite`, mapped to `auto / high / low` + `mid`) and **Dark mode** (`Auto / Light / Dark`) in `/settings`.

## Budgets & Kill Switch

- **Kill Switch**: Set `NEXT_PUBLIC_ENABLE_3D="false"` (documented in `.env.example` and `docs/ENVIRONMENT_VARIABLES.md`) to prevent `LazySceneHost` from dynamically importing `three` anywhere in the app.
- **Bundle Budgets**:
  - Initial shared web JS `<= 190 KB` gzip
  - Lazy Three.js chunk `<= 250 KB` gzip (excluded from initial load of non-3D routes)
- **Runtime Budgets**:
  - Strictly **1 active WebGL context** site-wide at any moment (`SceneHost` mounts/unmounts via `LazySceneHost`, calling full geometry/material/renderer disposal and `forceContextLoss()`).
  - Mounted WebGL canvases only exist on `/`, `/signin`, and `/assistant`.
  - Automated FPS/frame-time watchdogs downgrade Web (`mid`) and Mobile (`lite`) automatically if sustained slow frames occur, showing a subtle notice.

## Web Motion & 3D Primitives

- Stylesheets: `apps/web/src/app/motion.css` (keyframes, transitions, dark tokens, tier gating) and `apps/web/src/app/depth.css` (`.sc-tilt`, `.sc-tt-current`, `.sc-tt-day`, `.sc-folder-stack`, `.sc-cal-flip`, `.sc-today-ring`, `.sc-chat-bubble`, `.sc-typing-dots`, `.sc-poster`).
- Hooks:
  - `apps/web/src/lib/useReveal.ts` — one-shot `IntersectionObserver` scroll reveals with `<= 8` staggered items.
  - `apps/web/src/lib/useTilt.ts` — pointer-driven CSS perspective tilt using `transform` only (disabled on coarse pointers, `low` tier, and admin dashboards).
  - `apps/web/src/lib/useCountUp.ts` — numeric ease-out counter for stat badges.
  - `apps/web/src/lib/useParallax.ts` — `requestAnimationFrame`-throttled scroll parallax clamped cleanly.
- Components:
  - `apps/web/src/components/TiltCard.tsx` and `AnimatedCounter.tsx`.
  - `apps/web/src/components/three/Poster3D.tsx`, `core.ts`, `SceneHost.tsx`, `LazySceneHost.tsx`, and scene modules under `apps/web/src/components/three/scenes/` (`home.ts`, `signin.ts`, `assistant.ts`).

### Adding New Animated UI Safely

1. Never bundle `three` statically into layout/shared components; route 3D scenes only through `LazySceneHost`.
2. Animate only compositor-friendly CSS properties (`transform`, `opacity`). Avoid animating layout geometry (`width`, `height`, `top`, `left`).
3. Gate pointer-tilt and blur behind `[data-perf]` attributes (`depth.css` / `motion.css`) and keep data-dense admin tables (`AdminHomeDashboard.tsx`, `admin/users`) free of continuous tilt/blur.
4. Keep every existing route, prop, and API behavior unchanged.

## Desktop (Electron) & Mobile (Flutter)

- **Desktop (`apps/desktop/main.mjs`)**: Renders the upgraded web UI inside Electron (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`) with system-aware `backgroundColor` (`nativeTheme.shouldUseDarkColors`) so startup matches dark/light themes cleanly.
- **Mobile (`apps/mobile/lib/src/ui/`)**: Native Flutter 3D transforms and animations with zero extra packages:
  - `effects_controller.dart` (`EffectsMode`: `auto`, `full`, `lite`, persisted locally, plus `EffectsWatchdog` using `SchedulerBinding.instance.addTimingsCallback`).
  - `motion_widgets.dart` (`FadeSlideIn`, `PressScale`, `ShimmerBox`, `CountUpText`).
  - `tilt_card.dart` (`TiltCard` with `Matrix4` perspective rotation, glossy highlight, spring-back release, and `RepaintBoundary`).
  - `floating_shapes.dart` (`FloatingShapes` layered canvas gradient banner).
  - `page_transitions.dart` (`CardSwingPageRoute` 3D card-swing push transition).
  - `ai_orb.dart` (`AiOrbWidget` dual-ring radial orb for thinking/idle states).
  - Users can switch **Effects** (`Auto / Full / Lite`) under **Profile & WhatsApp**.

## Testing & Verification

- **Web unit tests**: `npm run verify:ci` (runs Prettier, ESLint, TypeScript, and workspace Vitest suites including `perf-tier.test.ts`, `motion-hooks.test.tsx`, and `LazySceneHost.test.tsx`).
- **Web production build**: `npm run build --workspace @smartcampus/web` (inspect `apps/web/.next/static/chunks/*.js` gzip sizes).
- **Flutter analysis & widget tests**:
  ```powershell
  cd apps/mobile
  flutter analyze
  flutter test
  ```
- **End-to-End Playwright checks**: `apps/web/e2e/` smoke tests cover sign-in, timetable, notes, and live performance checks.
