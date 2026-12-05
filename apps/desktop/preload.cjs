const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("smartcampusDesktop", {
  isDesktop: true,
  platform: process.platform,
});
