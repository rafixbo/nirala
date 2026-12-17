"use strict";
const { app, BrowserWindow, Notification } = require("electron");
const path = require("path");
function createWindow() {
  const win = new BrowserWindow({
    width: 1180, height: 820, autoHideMenuBar: true,
    icon: path.join(__dirname, "public", "icon-512.png"),
    webPreferences: { contextIsolation: true, nodeIntegration: false }
  });
  const fs = require("fs");
  const packaged = path.join(__dirname, "public", "index.html");
  const dev = path.join(__dirname, "..", "public", "index.html");
  win.loadFile(fs.existsSync(packaged) ? packaged : dev);
}
app.whenReady().then(createWindow);
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
