const { app, BrowserWindow, Tray, Menu, screen, ipcMain } = require('electron');
const path = require('path');

let mainWindow = null;
let tray = null;

function createWindow() {
  const { width: screenWidth, height: screenHeight } = screen.getPrimaryDisplay().workAreaSize;

  mainWindow = new BrowserWindow({
    width: 200,
    height: 260,
    x: screenWidth - 220,
    y: screenHeight - 300,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.loadFile('index.html');

  // Prevent window from being focused/activated when clicked (for drag)
  mainWindow.setFocusable(false);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createTray() {
  // Simple tray for quit option
  try {
    const { nativeImage } = require('electron');
    // Create a tiny icon programmatically
    const icon = nativeImage.createEmpty();
    tray = new Tray(icon);
    tray.setToolTip('明日香桌面精灵');

    const contextMenu = Menu.buildFromTemplate([
      {
        label: '显示/隐藏',
        click: () => {
          if (mainWindow) {
            mainWindow.isVisible() ? mainWindow.hide() : mainWindow.show();
          }
        },
      },
      { type: 'separator' },
      {
        label: '退出',
        click: () => {
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(contextMenu);
  } catch (e) {
    // Tray icon creation may fail without a proper icon file, that's okay
    console.log('Tray creation skipped (no icon available)');
  }
}

// IPC handlers
ipcMain.on('set-draggable', (event, isDragging) => {
  if (mainWindow) {
    mainWindow.setFocusable(isDragging);
    if (!isDragging) {
      mainWindow.setFocusable(false);
    }
  }
});

ipcMain.on('move-window', (event, { deltaX, deltaY }) => {
  if (mainWindow) {
    const [x, y] = mainWindow.getPosition();
    mainWindow.setPosition(x + deltaX, y + deltaY);
  }
});

ipcMain.on('set-window-position', (event, { x, y }) => {
  if (mainWindow) {
    mainWindow.setPosition(Math.round(x), Math.round(y));
  }
});

ipcMain.on('get-window-position', (event) => {
  if (mainWindow) {
    event.returnValue = mainWindow.getPosition();
  }
});

ipcMain.on('close-window', () => {
  if (mainWindow) {
    mainWindow.close();
  }
});

ipcMain.on('show-context-menu', (event, { x, y, scale, rotate }) => {
  if (!mainWindow) return;

  const template = [
    {
      label: '🎀 换句话',
      click: () => mainWindow.webContents.send('menu-action', 'say'),
    },
    {
      label: '🔄 转圈圈',
      click: () => mainWindow.webContents.send('menu-action', 'spin'),
    },
    { type: 'separator' },
    {
      label: '🚶 去散步',
      click: () => mainWindow.webContents.send('menu-action', 'walk'),
    },
    { type: 'separator' },
    {
      label: '↻ 右转 5°',
      click: () => mainWindow.webContents.send('menu-action', 'rotateRight'),
    },
    {
      label: '↺ 左转 5°',
      click: () => mainWindow.webContents.send('menu-action', 'rotateLeft'),
    },
    {
      label: '➕ 放大',
      click: () => mainWindow.webContents.send('menu-action', 'zoomIn'),
    },
    {
      label: '➖ 缩小',
      click: () => mainWindow.webContents.send('menu-action', 'zoomOut'),
    },
    {
      label: `缩放 ${Math.round(scale * 100)}%  |  旋转 ${rotate}°`,
      enabled: false,
    },
    { type: 'separator' },
    {
      label: '❌ 退出',
      click: () => mainWindow.close(),
    },
  ];

  const menu = Menu.buildFromTemplate(template);

  // 把窗口坐标转为屏幕坐标
  const [wx, wy] = mainWindow.getPosition();
  menu.popup({
    window: mainWindow,
    x: Math.round(x),
    y: Math.round(y),
    callback: () => {
      // 菜单关闭后恢复 unfocusable 状态
      mainWindow.setFocusable(false);
    },
  });
});

app.whenReady().then(() => {
  createWindow();
  // createTray(); // Disabled - needs real icon file
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});
