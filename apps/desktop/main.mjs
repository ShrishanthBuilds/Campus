/* global process, URL */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, Menu, nativeTheme, shell } from "electron";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const WEB_URL = process.env.SMARTCAMPUS_WEB_URL || "http://localhost:3000";
const ALLOWED_ORIGIN = new URL(WEB_URL).origin;

let mainWindow = null;

function buildAppMenu() {
  const navigateTo = (routePath) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    void mainWindow.loadURL(`${ALLOWED_ORIGIN}${routePath}`);
  };

  const template = [
    {
      label: "SmartCampus",
      submenu: [
        { label: "Home", accelerator: "CmdOrCtrl+1", click: () => navigateTo("/") },
        { label: "Notes", accelerator: "CmdOrCtrl+2", click: () => navigateTo("/notes") },
        { label: "Timetable", accelerator: "CmdOrCtrl+3", click: () => navigateTo("/timetable") },
        { label: "Events", accelerator: "CmdOrCtrl+4", click: () => navigateTo("/events") },
        { label: "AI Bot", accelerator: "CmdOrCtrl+5", click: () => navigateTo("/assistant") },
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
    title: "SmartCampus AI",
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0b1113" : "#f8fafc",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isInternalAppUrl(url)) {
      return { action: "allow" };
    }
    void shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("did-fail-load", (_event, errorCode, _desc, validatedURL) => {
    if (errorCode === -3) return; // Aborted navigation
    if (validatedURL.startsWith("file://")) return;
    void mainWindow?.loadFile(path.join(__dirname, "offline.html"), {
      query: { target: WEB_URL },
    });
  });

  void mainWindow.loadURL(WEB_URL);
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
