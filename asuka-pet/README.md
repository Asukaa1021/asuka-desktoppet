# Asuka Desktop Pet - 明日香桌面精灵

Q版明日香桌面精灵，使用 Electron + Canvas 制作。

## 🎮 操作

| 操作 | 效果 |
|------|------|
| **拖拽** | 移动明日香到任意位置 |
| **单击** | 互动反应（跳、惊讶、开心、生气）+ 随机台词 |
| **双击** | 转圈圈 + 跳起 |
| **右键** | 菜单（换台词、转圈、切换表情、退出） |

## 🖼️ 替换图片

1. 去 Pixiv 下载 Q 版明日香 PNG（透明背景最佳）
   - Pixiv 搜索: https://www.pixiv.net/tags/惣流・アスカ・ラングレー/artworks
   - 关键词: アスカ ちび デスクトップマスコット 透過
2. 将图片保存为 `assets/asuka.png`
3. 重启程序即可自动加载

> 如果没有图片，程序会自动使用 Canvas 绘制的 Q 版明日香

## 🚀 启动

双击 `启动明日香.bat`

或命令行:

```bash
cd asuka-pet
npx electron .
```

## ❌ 退出

- 右键明日香 → 选择「退出」
- 或在任务管理器结束 Electron 进程

## 🛠️ 技术栈

- Electron (透明无边框窗口，始终置顶)
- Canvas 2D API (Q版明日香绘制)
- 纯 JavaScript (无框架)
