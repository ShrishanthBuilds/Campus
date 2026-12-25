/* global process, URL */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, Menu, nativeTheme, shell } from "electron";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const WEB_URL = process.env.SMARTCAMPUS_WEB_URL || "https://campusarc.netlify.app";
const ALLOWED_ORIGIN = new URL(WEB_URL).origin;
const PRIVACY_URL = `${ALLOWED_ORIGIN}/privacy`;
const TERMS_URL = `${ALLOWED_ORIGIN}/terms`;
const ICON_PATH = path.join(__dirname, "campus-crest.png");
const OFFLINE_PATH = path.join(__dirname, "offline.html");

let mainWindow = null;

function openExternalSafe(targetUrl) {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      void shell.openExternal(parsed.toString()).catch(() => {});
    }
  } catch {
    // Ignore malformed external URLs
  }
}

function buildAppMenu() {
  const navigateTo = (routePath) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    void mainWindow.loadURL(`${ALLOWED_ORIGIN}${routePath}`).catch(() => {});
  };

  const template = [
    {
      label: "CampusArc",
      submenu: [
        { label: "Home", accelerator: "CmdOrCtrl+1", click: () => navigateTo("/") },
        { label: "Classes", accelerator: "CmdOrCtrl+2", click: () => navigateTo("/classes") },
        { label: "Schedule", accelerator: "CmdOrCtrl+3", click: () => navigateTo("/schedule") },
        { label: "Notes", accelerator: "CmdOrCtrl+4", click: () => navigateTo("/notes") },
        { label: "Assignments", accelerator: "CmdOrCtrl+5", click: () => navigateTo("/assignments") },
        { label: "Events", click: () => navigateTo("/events") },
        { label: "Notifications", click: () => navigateTo("/notifications") },
        { label: "Profile", click: () => navigateTo("/profile") },
        { type: "separator" },
        { label: "Admin Users", click: () => navigateTo("/admin/users") },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        {
          label: "Back",
          accelerator: "Alt+Left",
          click: () => {
            if (mainWindow?.webContents.navigationHistory.canGoBack()) {
              mainWindow.webContents.navigationHistory.goBack();
            }
          },
        },
        {
          label: "Forward",
          accelerator: "Alt+Right",
          click: () => {
            if (mainWindow?.webContents.navigationHistory.canGoForward()) {
              mainWindow.webContents.navigationHistory.goForward();
            }
          },
        },
        { type: "separator" },
        { role: "reload" },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Help",
      submenu: [
        {
          label: "Open CampusArc in Browser",
          click: () => openExternalSafe(`${ALLOWED_ORIGIN}/`),
        },
        { type: "separator" },
        {
          label: "Privacy Policy",
          click: () => openExternalSafe(PRIVACY_URL),
        },
        {
          label: "Terms of Service",
          click: () => openExternalSafe(TERMS_URL),
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function isInternalAppUrl(targetUrl) {
  try {
    const parsed = new URL(targetUrl);
    if (parsed.origin === ALLOWED_ORIGIN) return true;
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") return true;
    if (parsed.hostname === "accounts.google.com") return true;
    return false;
  } catch {
    return false;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 920,
    minHeight: 620,
    title: "CampusArc",
    icon: ICON_PATH,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#070e10" : "#f3f7f6",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const syncWindowBackground = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setBackgroundColor(nativeTheme.shouldUseDarkColors ? "#070e10" : "#f3f7f6");
    }
  };
  nativeTheme.on("updated", syncWindowBackground);
  mainWindow.once("closed", () => {
    nativeTheme.removeListener("updated", syncWindowBackground);
  });

  mainWindow.once("ready-to-show", () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  });

  // Fallback so the window always becomes visible even if a page takes longer to paint
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
    }
  }, 4000);

  // Keep external navigation safely in the OS default browser
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith("file://")) return;
    if (!isInternalAppUrl(url)) {
      event.preventDefault();
      openExternalSafe(url);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isInternalAppUrl(url)) {
      return { action: "allow" };
    }
    openExternalSafe(url);
    return { action: "deny" };
  });

  // Only replace the page with offline.html when the MAIN FRAME fails to load
  mainWindow.webContents.on(
    "did-fail-load",
    (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame) return;
      if (errorCode === -3) return; // Aborted navigation
      if (validatedURL.startsWith("file://")) return;
      void mainWindow
        ?.loadFile(OFFLINE_PATH, {
          query: { target: WEB_URL, reason: errorDescription || "Network error" },
        })
        .catch(() => {});
    },
  );

  void mainWindow.loadURL(WEB_URL).catch(() => {});
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  void app.whenReady().then(() => {
    buildAppMenu();
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
