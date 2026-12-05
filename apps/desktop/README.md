# SmartCampus AI Desktop (`@smartcampus/desktop`)

Electron desktop wrapper for SmartCampus AI.

## Run Locally

1. Start the SmartCampus AI backend (`4000`), AI service (`8000`), and web app (`3000`).
2. Install Electron in `apps/desktop`:
   ```bash
   cd apps/desktop
   npm install
   npm start
   ```
   Or from the repository root:
   ```bash
   npm run desktop:start
   ```

Set `SMARTCAMPUS_WEB_URL` to point the desktop client to a custom deployment URL (defaults to `http://localhost:3000`).
