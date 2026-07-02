// ============================================================
//  Asuka Desktop Pet — Renderer
//  Canvas-drawn chibi Asuka Langley Soryu
//  支持加载外部图片替换 Canvas 绘制
// ============================================================

const canvas = document.getElementById('petCanvas');
const ctx = canvas.getContext('2d');
const bubble = document.getElementById('speech-bubble');

// ---- Image Loading ----
// 支持精灵图PNG（已去黑底），也兼容旧的白底/单图
// 程序会自动加载、去背景、缩放；如果没有图片则使用 Canvas 绘制
let asukaImage = null;
let useImage = false;
let imageLoaded = false;

let IMAGE_SCALE = 0.25;  // 图片缩放比例（帧208x276→渲染约52x69）
let IMAGE_ROTATE = 0;     // 旋转角度（度），正=顺时针
let isSpriteSheet = false; // 是否为精灵图（多帧）
let spriteFrames = [];     // 切分后的帧
let totalFrames = 10;      // 帧数（默认10帧走路动画）

// 去背景：同时处理黑底和白底
// 黑底阈值: r<20,g<20,b<20 → 透明（已由Python预处理，此处作兜底）
// 白底阈值: r>230,g>230,b>230 → 透明
function removeBackground(sourceImg) {
  const offCanvas = document.createElement('canvas');
  offCanvas.width = sourceImg.width;
  offCanvas.height = sourceImg.height;
  const offCtx = offCanvas.getContext('2d');
  offCtx.drawImage(sourceImg, 0, 0);

  const imageData = offCtx.getImageData(0, 0, offCanvas.width, offCanvas.height);
  const data = imageData.data;

  // 先统计边缘像素颜色来决定去黑底还是白底
  let edgeDark = 0, edgeBright = 0, edgeTotal = 0;
  const w = offCanvas.width, h = offCanvas.height;
  // 采样四边
  for (let x = 0; x < w; x += 5) {
    for (let y = 0; y < h; y += h - 1 > 0 ? h - 1 : 1) {
      const idx = (y * w + x) * 4;
      if (data[idx + 3] > 200) {
        edgeTotal++;
        if (data[idx] < 25 && data[idx + 1] < 25 && data[idx + 2] < 25) edgeDark++;
        if (data[idx] > 200 && data[idx + 1] > 200 && data[idx + 2] > 200) edgeBright++;
      }
      if (y === 0) break; // Only top edge for first row
    }
  }
  for (let y = 0; y < h; y += 5) {
    for (let x = 0; x < w; x += w - 1 > 0 ? w - 1 : 1) {
      const idx = (y * w + x) * 4;
      if (data[idx + 3] > 200) {
        edgeTotal++;
        if (data[idx] < 25 && data[idx + 1] < 25 && data[idx + 2] < 25) edgeDark++;
        if (data[idx] > 200 && data[idx + 1] > 200 && data[idx + 2] > 200) edgeBright++;
      }
      if (x === 0) break;
    }
  }

  const isBlackBg = edgeDark > edgeBright;
  console.log('   背景检测: ' + (isBlackBg ? '黑底 → 去除暗色' : '白底 → 去除亮色'));

  // 检查图片是否已有大量透明像素（Python预处理过）
  let alreadyTransparent = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 10) alreadyTransparent++;
  }
  const pctTransparent = alreadyTransparent / (data.length / 4);
  console.log('   图片透明度: ' + (pctTransparent * 100).toFixed(0) + '%');

  if (pctTransparent > 0.15) {
    // 已预处理过，跳过JS端背景去除
    console.log('   已预处理，跳过JS去背景');
  } else {
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (isBlackBg) {
        // 紧阈值：只去除真正的纯黑背景(~RGB 10)，角色暗部(~RGB 15-20偏红)不碰
        // 且要求颜色中性（R≈G≈B），保护偏红的角色暗部
        if (r < 12 && g < 12 && b < 12 && Math.abs(r-g) < 6 && Math.abs(r-b) < 6) {
          data[i + 3] = 0;
        }
      } else {
        if (r > 230 && g > 230 && b > 230) {
          data[i + 3] = 0;
        }
      }
    }
  }

  offCtx.putImageData(imageData, 0, 0);
  return { canvas: offCanvas, isSpriteSheet: isBlackBg };
}

// 智能检测精灵图帧数：扫描透明垂直间隙
function detectFrameCount(processedCanvas) {
  const w = processedCanvas.width, h = processedCanvas.height;
  const ctx = processedCanvas.getContext('2d');
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;

  // 找透明列（>95%透明），这些是帧分隔线
  const transparentCols = [];
  for (let x = 0; x < w; x++) {
    let transparentCount = 0;
    for (let y = 0; y < h; y++) {
      if (data[(y * w + x) * 4 + 3] < 10) transparentCount++;
    }
    if (transparentCount > h * 0.95) {
      transparentCols.push(x);
    }
  }

  // 将连续透明列合并为间隙
  const gaps = [];
  if (transparentCols.length > 0) {
    let gapStart = transparentCols[0];
    for (let i = 1; i < transparentCols.length; i++) {
      if (transparentCols[i] - transparentCols[i - 1] > 1) {
        gaps.push({ start: gapStart, end: transparentCols[i - 1] });
        gapStart = transparentCols[i];
      }
    }
    gaps.push({ start: gapStart, end: transparentCols[transparentCols.length - 1] });
  }

  // 从透明间隙推断帧数
  if (gaps.length >= 1) {
    // 至少有一个明显的分隔间隙
    // Frame count = number of content blocks between gaps + edges
    const contentBlocks = [];
    let prevEnd = -1;
    for (const gap of gaps) {
      if (gap.start - prevEnd > 10) {
        contentBlocks.push({ start: prevEnd + 1, end: gap.start - 1 });
      }
      prevEnd = gap.end;
    }
    if (w - prevEnd > 10) {
      contentBlocks.push({ start: prevEnd + 1, end: w - 1 });
    }

    // 过滤太窄的块
    const validBlocks = contentBlocks.filter(b => b.end - b.start > 10);
    if (validBlocks.length >= 2) {
      // 采样块宽度来估算帧宽
      const widths = validBlocks.map(b => b.end - b.start + 1);
      const medianW = widths.sort((a, b) => a - b)[Math.floor(widths.length / 2)];

      // 如果块宽度一致，使用median作为帧宽来计算总帧数
      const isUniform = widths.every(wd => Math.abs(wd - medianW) < medianW * 0.2);
      if (isUniform) {
        return { totalFrames: validBlocks.length, frameW: medianW };
      }
    }
  }

  // 回退：基于宽高比的估算
  const ratio = w / h;
  if (ratio > 1.8) {
    // 水平精灵条：每个帧通常是竖向的（frameH > frameW）
    // 假设帧宽约 = h * 0.75（竖向角色）
    const estFrameW = h * 0.75;
    return { totalFrames: Math.max(2, Math.round(w / estFrameW)), frameW: estFrameW };
  }

  return { totalFrames: 1, frameW: w };
}

// 加载精灵图
const img = new Image();
img.onload = () => {
  const w = img.width, h = img.height;
  console.log('📷 加载图片: ' + w + 'x' + h);

  const processed = removeBackground(img);

  // 智能检测帧数
  const detection = detectFrameCount(processed.canvas);
  totalFrames = detection.totalFrames;
  let frameW = detection.frameW;

  if (totalFrames >= 4 && w > h * 2) {
    // 精灵图模式
    isSpriteSheet = true;
    // 校准帧宽：用总宽度除以帧数
    frameW = Math.floor(w / totalFrames);
    spriteFrames = [];
    for (let i = 0; i < totalFrames; i++) {
      const fc = document.createElement('canvas');
      fc.width = frameW;
      fc.height = h;
      const fctx = fc.getContext('2d');
      fctx.imageSmoothingEnabled = false;
      fctx.drawImage(processed.canvas, i * frameW, 0, frameW, h, 0, 0, frameW, h);
      spriteFrames.push(fc);
    }
    asukaImage = processed.canvas;
    console.log('✅ 精灵图: ' + totalFrames + '帧 @ ' + frameW + 'x' + h);
  } else if (totalFrames >= 2 && w > h * 1.8) {
    // 传统精灵图（方帧）
    isSpriteSheet = true;
    frameW = Math.floor(w / totalFrames);
    spriteFrames = [];
    for (let i = 0; i < totalFrames; i++) {
      const fc = document.createElement('canvas');
      fc.width = frameW;
      fc.height = h;
      const fctx = fc.getContext('2d');
      fctx.imageSmoothingEnabled = false;
      fctx.drawImage(processed.canvas, i * frameW, 0, frameW, h, 0, 0, frameW, h);
      spriteFrames.push(fc);
    }
    asukaImage = processed.canvas;
    console.log('✅ 精灵图: ' + totalFrames + '帧 (' + w + 'x' + h + ')');
  } else {
    // 单图模式 → 像素化 + 生成走路帧
    const pixelImg = pixelateImage(processed.canvas);
    const pixelIdle = generatePixelIdle(pixelImg);
    asukaImage = pixelIdle;
    isSpriteSheet = true;
    spriteFrames = generateWalkingFramesFromImage(pixelImg);
    totalFrames = 4;
    console.log('✅ 自动生成像素版 + 4帧走路动画 (' + w + 'x' + h + ' → ' + PIXEL_SIZE + 'px块)');
  }
  useImage = true;
  imageLoaded = true;
  console.log('   帧数: ' + totalFrames + ' | 缩放: ' + (IMAGE_SCALE * 100).toFixed(0) + '%');
};
img.onerror = () => {
  console.log('ℹ️  未找到 assets/asuka.png，使用 Canvas 绘制');
  useImage = false;
  imageLoaded = true;
};
img.src = 'assets/asuka.png';

// ---- 像素化图片 + 生成走路精灵帧 ----
// 把用户图片像素化，生成4帧走路动画
const PIXEL_SIZE = 4; // 像素块大小（越大越像素风）

function pixelateImage(sourceImg) {
  // 先缩小再放大，产生像素风
  const smallW = Math.floor(sourceImg.width / PIXEL_SIZE);
  const smallH = Math.floor(sourceImg.height / PIXEL_SIZE);

  // Step 1: 缩小到低分辨率
  const small = document.createElement('canvas');
  small.width = smallW;
  small.height = smallH;
  const sctx = small.getContext('2d');
  sctx.imageSmoothingEnabled = true;
  sctx.drawImage(sourceImg, 0, 0, smallW, smallH);

  // Step 2: 放大回原尺寸（最近邻插值 = 锐利像素）
  const big = document.createElement('canvas');
  big.width = sourceImg.width;
  big.height = sourceImg.height;
  const bctx = big.getContext('2d');
  bctx.imageSmoothingEnabled = false;
  bctx.drawImage(small, 0, 0, sourceImg.width, sourceImg.height);

  return big;
}

// 生成模拟走路的4帧：上下偏移 + 轻微倾斜
function generateWalkingFramesFromImage(pixelImg) {
  const frames = [];
  const w = pixelImg.width;
  const h = pixelImg.height;

  // 走路4帧的参数
  const walkParams = [
    { offsetY: -PIXEL_SIZE, rotate: 3,  skew: 0.05 },
    { offsetY: 0,            rotate: 0,  skew: 0 },
    { offsetY: PIXEL_SIZE,   rotate: -3, skew: -0.05 },
    { offsetY: 0,            rotate: 0,  skew: 0 },
  ];

  for (let i = 0; i < 4; i++) {
    const fc = document.createElement('canvas');
    fc.width = w;
    fc.height = h;
    const fctx = fc.getContext('2d');
    fctx.imageSmoothingEnabled = false;

    const p = walkParams[i];
    fctx.save();
    fctx.translate(w / 2, h / 2);
    fctx.rotate(p.rotate * Math.PI / 180);
    fctx.transform(1, p.skew, 0, 1, 0, 0);
    fctx.drawImage(pixelImg, -w / 2, -h / 2 + p.offsetY, w, h);
    fctx.restore();

    frames.push(fc);
  }
  return frames;
}

// 像素版 idle 图（无变形）
function generatePixelIdle(pixelImg) {
  const idle = document.createElement('canvas');
  idle.width = pixelImg.width;
  idle.height = pixelImg.height;
  const ictx = idle.getContext('2d');
  ictx.imageSmoothingEnabled = false;
  ictx.drawImage(pixelImg, 0, 0);
  return idle;
}

const W = canvas.width;   // 200
const H = canvas.height;  // 260

// ---- State ----
let mouseX = W / 2;
let mouseY = H / 2;
let isDragging = false;
let dragStartX = 0;
let dragStartY = 0;
let winStartX = 0;
let winStartY = 0;

let time = 0;
let animFrame = 0;
let idleTimer = 0;
let actionTimer = 0;

// Animation state
let breathPhase = 0;        // breathing cycle
let blinkTimer = 0;
let isBlinking = false;
let blinkProgress = 0;
let bounceOffset = 0;       // jump/bounce
let bounceVel = 0;
let swayAngle = 0;          // gentle sway
let actionType = 'idle';    // 'idle' | 'jump' | 'spin' | 'surprised' | 'angry' | 'happy'
let actionProgress = 0;
let expressionType = 'normal'; // 'normal' | 'happy' | 'angry' | 'surprised' | 'blush'
let expressionTimer = 0;

// Walking system
let walkState = 'idle';       // 'idle' | 'walking'
let walkPhase = 0;            // 步行动画相位（用于帧索引）
let walkTargetX = 0;          // 目标屏幕 X
let walkTargetY = 0;          // 目标屏幕 Y
let walkDir = 1;              // 1=向右, -1=向左
let walkSpeed = 60;           // 走路速度（像素/秒）
let localWinX = 0;            // 本地记录的窗口X坐标
let localWinY = 0;            // 本地记录的窗口Y坐标
let walkFrameRate = 8;        // 走路帧率（帧/秒），每行5帧

// Speech
let speechTimer = 0;
let autoChatTimer = 0;   // 自动说话计时器

const PHRASES_IDLE = [
  '好无聊...',
  '真嗣那家伙在哪？',
  '今天也要加油哦~',
  '哼，反正我一个人就够了',
  'ちょっと...',
  '我可是天才！',
  '没人能比我更优秀！',
  '喂，你在干嘛？',
  '好想开EVA啊...',
  '这个桌面还不错嘛',
  'なによ、じっと見て...',
  '我可是精英驾驶员！',
  'ふん〜',
  'あ〜退屈だな',
  '二号机今天状态如何？',
  '我可是完美的！',
  '今天的我很可爱吧？',
  'ねえ、何か面白いことない？',
  '德国制造的质量就是不一样！',
  '你是我的专属指挥官哦~',
  'ばかみたい...',
  '理屈じゃないのよ！',
  '我觉得很温暖...',
  '我不需要任何人！…不过你可以留下',
  '这就是大人的世界吗？',
];

const PHRASES_CLICK = [
  'あんたバカぁ？',
  'Anta baka?',
  '你是笨蛋吗？',
  '戳我干嘛！',
  '呀！别碰那里！',
  '看什么看！',
  'ちょっと！不许随便碰我！',
  '哼！无礼的家伙！',
  '你手很闲嘛？',
  '私は特別なのよ！',
  '干嘛啦！',
  '你以为你在对谁动手？',
  '痛い！轻一点啦！',
  '不许戳了！这是命令！',
  '你是我的驾驶员吗？不是就别碰我！',
];

const PHRASES_DRAG = [
  '哇！带我去哪？',
  '飞起来了！',
  '慢一点啦！',
  '你要把我放哪？',
  'ここはどこ？',
  '这个位置...还行吧',
  '喂！不许随便移动我！',
  '你把我拖来这里干嘛？',
  'もう、勝手に動かさないで！',
];

// ---- Mouse / Touch Events ----
canvas.addEventListener('mousedown', (e) => {
  const rect = canvas.getBoundingClientRect();
  const sx = W / rect.width;
  const sy = H / rect.height;
  mouseX = (e.clientX - rect.left) * sx;
  mouseY = (e.clientY - rect.top) * sy;

  // 取消走路
  walkState = 'idle';

  isDragging = true;
  dragStartX = e.screenX;
  dragStartY = e.screenY;

  if (window.electronAPI) {
    const [wx, wy] = window.electronAPI.getWindowPosition();
    winStartX = wx;
    winStartY = wy;
    localWinX = wx;
    localWinY = wy;
    window.electronAPI.setDraggable(true);
  }

  document.body.style.cursor = 'grabbing';
  e.preventDefault();
});

window.addEventListener('mousemove', (e) => {
  if (!isDragging) return;
  const dx = e.screenX - dragStartX;
  const dy = e.screenY - dragStartY;

  if (window.electronAPI) {
    window.electronAPI.setWindowPosition(winStartX + dx, winStartY + dy);
  }
});

window.addEventListener('mouseup', () => {
  if (!isDragging) return;
  isDragging = false;
  document.body.style.cursor = 'grab';

  if (window.electronAPI) {
    window.electronAPI.setDraggable(false);
    // 同步本地窗口位置
    const [wx, wy] = window.electronAPI.getWindowPosition();
    localWinX = wx;
    localWinY = wy;
  }

  // Small bounce on release (only if on ground)
  if (isOnGround()) bounceVel = -2;
  actionType = 'drop';
  actionProgress = 0;
  sayRandom(PHRASES_DRAG);
});

// 检查是否在地面上（不在跳跃中）
function isOnGround() {
  return bounceOffset >= 0 && Math.abs(bounceVel) < 1;
}

canvas.addEventListener('click', (e) => {
  if (isDragging) return;
  // 只有在地上才能跳，否则只做表情反应
  const grounded = isOnGround();
  const reactions = grounded ? ['jump', 'surprised', 'happy', 'angry'] : ['surprised', 'happy', 'angry'];
  actionType = reactions[Math.floor(Math.random() * reactions.length)];
  actionProgress = 0;

  if (actionType === 'jump') bounceVel = -3.5;
  if (actionType === 'surprised') expressionType = 'surprised';
  if (actionType === 'happy') expressionType = 'happy';
  if (actionType === 'angry') expressionType = 'angry';
  expressionTimer = 80;

  // Say something
  sayRandom(PHRASES_CLICK);
});

canvas.addEventListener('dblclick', (e) => {
  if (isDragging) return;
  actionType = 'spin';
  actionProgress = 0;
  if (isOnGround()) bounceVel = -5; // 只有在地上才跳
  sayRandom(PHRASES_CLICK);
});

// Right-click menu
canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  showContextMenu(e.clientX, e.clientY);
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight' || e.key === 'r' || e.key === 'R') {
    IMAGE_ROTATE += 5;
    console.log('旋转:', IMAGE_ROTATE + '°');
  }
  if (e.key === 'ArrowLeft' || e.key === 'l' || e.key === 'L') {
    IMAGE_ROTATE -= 5;
    console.log('旋转:', IMAGE_ROTATE + '°');
  }
  if (e.key === 'ArrowUp' || e.key === '+') {
    IMAGE_SCALE += 0.05;
    console.log('缩放:', (IMAGE_SCALE * 100).toFixed(0) + '%');
  }
  if (e.key === 'ArrowDown' || e.key === '-') {
    IMAGE_SCALE = Math.max(0.05, IMAGE_SCALE - 0.05);
    console.log('缩放:', (IMAGE_SCALE * 100).toFixed(0) + '%');
  }
  if (e.key === '0') {
    IMAGE_ROTATE = 0;
    IMAGE_SCALE = 0.25;
    console.log('已重置: 缩放25%, 旋转0°');
  }
});

// Touch support
canvas.addEventListener('touchstart', (e) => {
  e.preventDefault();
  const touch = e.touches[0];
  const rect = canvas.getBoundingClientRect();
  mouseX = (touch.clientX - rect.left) * (W / rect.width);
  mouseY = (touch.clientY - rect.top) * (H / rect.height);

  isDragging = true;
  dragStartX = touch.screenX;
  dragStartY = touch.screenY;

  if (window.electronAPI) {
    const [wx, wy] = window.electronAPI.getWindowPosition();
    winStartX = wx;
    winStartY = wy;
    window.electronAPI.setDraggable(true);
  }
}, { passive: false });

window.addEventListener('touchmove', (e) => {
  if (!isDragging) return;
  const dx = e.touches[0].screenX - dragStartX;
  const dy = e.touches[0].screenY - dragStartY;
  if (window.electronAPI) {
    window.electronAPI.setWindowPosition(winStartX + dx, winStartY + dy);
  }
});

window.addEventListener('touchend', () => {
  if (!isDragging) return;
  isDragging = false;
  if (window.electronAPI) {
    window.electronAPI.setDraggable(false);
  }
  if (isOnGround()) bounceVel = -2;
  actionType = 'drop';
  actionProgress = 0;
});

// ---- Speech Bubble ----
function sayRandom(pool) {
  const phrases = pool || PHRASES_CLICK;
  const phrase = phrases[Math.floor(Math.random() * phrases.length)];
  bubble.textContent = phrase;
  bubble.classList.add('show');
  speechTimer = 150; // ~2.5 seconds at 60fps
}

function updateSpeech(dt) {
  if (speechTimer > 0) {
    speechTimer--;
    if (speechTimer === 0) {
      bubble.classList.remove('show');
    }
  }
  // 自动说话：每隔一段时间自言自语
  if (!isDragging && speechTimer <= 0) {
    autoChatTimer += dt * 60;
    if (autoChatTimer > 400 + Math.random() * 900) { // 约7~22秒
      autoChatTimer = 0;
      if (Math.random() < 0.35) {
        sayRandom(PHRASES_IDLE);
      }
    }
  }
}

// ---- Expression Timer ----
function updateExpression() {
  if (expressionTimer > 0) {
    expressionTimer--;
    if (expressionTimer === 0) {
      expressionType = 'normal';
    }
  }
}

// ---- Context Menu (使用 Electron 原生菜单，不受窗口大小限制) ----
function showContextMenu(x, y) {
  if (window.electronAPI) {
    // 获取窗口位置，把 canvas 坐标转为窗口内坐标
    const rect = canvas.getBoundingClientRect();
    const sx = rect.width / W;
    const sy = rect.height / H;
    const menuX = x - rect.left;
    const menuY = y - rect.top;

    window.electronAPI.showContextMenu(menuX, menuY, IMAGE_SCALE, IMAGE_ROTATE);
  }
}

// 监听原生菜单的动作
if (window.electronAPI) {
  window.electronAPI.onMenuAction((action) => {
    switch (action) {
      case 'say':
        sayRandom(PHRASES_IDLE);
        break;
      case 'spin':
        actionType = 'spin';
        actionProgress = 0;
        if (isOnGround()) bounceVel = -4;
        break;
      case 'rotateRight':
        IMAGE_ROTATE += 5;
        break;
      case 'rotateLeft':
        IMAGE_ROTATE -= 5;
        break;
      case 'zoomIn':
        IMAGE_SCALE += 0.05;
        break;
      case 'zoomOut':
        IMAGE_SCALE = Math.max(0.05, IMAGE_SCALE - 0.05);
        break;
      case 'walk':
        startWalking();
        break;
    }
  });
}

// ============================================================
//  DRAWING — Q版 明日香 (Chibi Asuka)
// ============================================================

function drawAsuka(ox, oy, scale, sway, expression) {
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);

  // Sway rotation around body center
  const bodyCX = 0;
  const bodyCY = 30;
  ctx.translate(bodyCX, bodyCY);
  ctx.rotate(sway * 0.03);
  ctx.translate(-bodyCX, -bodyCY);

  // ---- BODY / Plugsuit ----
  // Neck
  ctx.fillStyle = '#fce4d6';
  ctx.beginPath();
  ctx.roundRect(-6, 38, 12, 8, 3);
  ctx.fill();

  // Main body (red plugsuit)
  ctx.fillStyle = '#d42a2a';
  ctx.beginPath();
  ctx.moveTo(-18, 44);
  ctx.lineTo(-16, 82);
  ctx.quadraticCurveTo(0, 88, 16, 82);
  ctx.lineTo(18, 44);
  ctx.quadraticCurveTo(0, 42, -18, 44);
  ctx.fill();

  // Plugsuit darker side panels
  ctx.fillStyle = '#a01e1e';
  ctx.beginPath();
  ctx.moveTo(-18, 44);
  ctx.lineTo(-14, 82);
  ctx.quadraticCurveTo(-8, 85, 0, 86);
  ctx.lineTo(0, 44);
  ctx.quadraticCurveTo(-8, 43, -18, 44);
  ctx.fill();

  // Plugsuit chest panel (lighter red)
  ctx.fillStyle = '#e84545';
  ctx.beginPath();
  ctx.roundRect(-10, 44, 20, 16, 5);
  ctx.fill();

  // White collar
  ctx.fillStyle = '#f0f0f0';
  ctx.beginPath();
  ctx.moveTo(-16, 42);
  ctx.quadraticCurveTo(-10, 38, 0, 40);
  ctx.quadraticCurveTo(10, 38, 16, 42);
  ctx.lineTo(12, 46);
  ctx.quadraticCurveTo(0, 48, -12, 46);
  ctx.closePath();
  ctx.fill();

  // Collar red trim
  ctx.strokeStyle = '#d42a2a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-15, 42);
  ctx.quadraticCurveTo(-10, 39, 0, 41);
  ctx.quadraticCurveTo(10, 39, 15, 42);
  ctx.stroke();

  // Plugsuit waist detail
  ctx.fillStyle = '#222';
  ctx.beginPath();
  ctx.roundRect(-14, 72, 28, 4, 1.5);
  ctx.fill();

  // ---- LEGS ----
  ctx.fillStyle = '#b81e1e';
  // Left leg
  ctx.beginPath();
  ctx.roundRect(-12, 82, 10, 22, 4);
  ctx.fill();
  // Right leg
  ctx.beginPath();
  ctx.roundRect(2, 82, 10, 22, 4);
  ctx.fill();

  // Shoes (dark)
  ctx.fillStyle = '#333';
  ctx.beginPath();
  ctx.roundRect(-13, 100, 12, 8, 3);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(1, 100, 12, 8, 3);
  ctx.fill();

  // ---- ARMS ----
  ctx.fillStyle = '#d42a2a';
  // Left arm
  ctx.save();
  ctx.translate(-18, 46);
  ctx.rotate(-0.3 + sway * 0.02);
  ctx.beginPath();
  ctx.roundRect(-4, 0, 8, 26, 3.5);
  ctx.fill();
  // Glove
  ctx.fillStyle = '#333';
  ctx.beginPath();
  ctx.roundRect(-4, 22, 8, 8, 3);
  ctx.fill();
  ctx.restore();

  // Right arm
  ctx.save();
  ctx.translate(18, 46);
  ctx.rotate(0.3 - sway * 0.02);
  ctx.fillStyle = '#d42a2a';
  ctx.beginPath();
  ctx.roundRect(-4, 0, 8, 26, 3.5);
  ctx.fill();
  ctx.fillStyle = '#333';
  ctx.beginPath();
  ctx.roundRect(-4, 22, 8, 8, 3);
  ctx.fill();
  ctx.restore();

  // ---- HEAD ----
  // Face (chibi = BIG head)
  ctx.fillStyle = '#fce4d6';
  ctx.beginPath();
  ctx.arc(0, 10, 30, 0, Math.PI * 2);
  ctx.fill();

  // ---- HAIR (back layer) ----
  ctx.fillStyle = '#e87830';
  ctx.beginPath();
  ctx.arc(0, 6, 31, Math.PI, 0);
  ctx.fill();

  // Hair back (behind head)
  ctx.fillStyle = '#d46525';
  ctx.beginPath();
  ctx.moveTo(-28, 12);
  ctx.quadraticCurveTo(-30, 40, -18, 48);
  ctx.lineTo(-8, 46);
  ctx.quadraticCurveTo(-20, 40, -24, 12);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(28, 12);
  ctx.quadraticCurveTo(30, 40, 18, 48);
  ctx.lineTo(8, 46);
  ctx.quadraticCurveTo(20, 40, 24, 12);
  ctx.fill();

  // ---- TWIN TAILS ----
  // Left twin tail
  ctx.fillStyle = '#e07028';
  ctx.save();
  ctx.translate(-26, 2);
  ctx.rotate(-0.5 + sway * 0.06);
  ctx.beginPath();
  ctx.moveTo(-4, -10);
  ctx.quadraticCurveTo(-14, 0, -18, 20);
  ctx.quadraticCurveTo(-22, 40, -12, 50);
  ctx.quadraticCurveTo(-2, 55, 4, 32);
  ctx.quadraticCurveTo(4, 10, 0, -8);
  ctx.fill();
  // Twin tail band (left)
  ctx.fillStyle = '#c02020';
  ctx.beginPath();
  ctx.roundRect(-8, -4, 12, 5, 2);
  ctx.fill();
  ctx.restore();

  // Right twin tail
  ctx.fillStyle = '#e07028';
  ctx.save();
  ctx.translate(26, 2);
  ctx.rotate(0.5 - sway * 0.06);
  ctx.beginPath();
  ctx.moveTo(4, -10);
  ctx.quadraticCurveTo(14, 0, 18, 20);
  ctx.quadraticCurveTo(22, 40, 12, 50);
  ctx.quadraticCurveTo(2, 55, -4, 32);
  ctx.quadraticCurveTo(-4, 10, 0, -8);
  ctx.fill();
  // Twin tail band (right)
  ctx.fillStyle = '#c02020';
  ctx.beginPath();
  ctx.roundRect(-4, -4, 12, 5, 2);
  ctx.fill();
  ctx.restore();

  // ---- A10 HAIR CLIPS (iconic red horn-like hair clips) ----
  ctx.fillStyle = '#e83030';
  // Left clip
  ctx.save();
  ctx.translate(-22, -22);
  ctx.rotate(-0.6);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-8, -14);
  ctx.lineTo(3, -16);
  ctx.lineTo(5, -2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#b02020';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.restore();

  // Right clip
  ctx.save();
  ctx.translate(22, -22);
  ctx.rotate(0.6);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(8, -14);
  ctx.lineTo(-3, -16);
  ctx.lineTo(-5, -2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#b02020';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.restore();

  // ---- HAIR (front bangs) ----
  ctx.fillStyle = '#e87830';
  ctx.beginPath();
  ctx.moveTo(-30, 8);
  ctx.quadraticCurveTo(-25, -18, -10, -24);
  ctx.quadraticCurveTo(0, -28, 10, -24);
  ctx.quadraticCurveTo(25, -18, 30, 8);
  ctx.quadraticCurveTo(24, -6, 16, -12);
  ctx.quadraticCurveTo(0, -18, -16, -12);
  ctx.quadraticCurveTo(-24, -6, -30, 8);
  ctx.fill();

  // Bangs detail lines
  ctx.strokeStyle = '#c06020';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(-12, -22);
  ctx.quadraticCurveTo(-6, -12, -8, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(12, -22);
  ctx.quadraticCurveTo(6, -12, 8, 0);
  ctx.stroke();

  // ---- FACE ----
  // Eyes (big blue chibi eyes)
  drawEye(-11, 8, expression);
  drawEye(11, 8, expression);

  // Eyebrows
  ctx.strokeStyle = '#c05020';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-18, -3);
  ctx.lineTo(-5, -2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(18, -3);
  ctx.lineTo(5, -2);
  ctx.stroke();

  // Nose (tiny)
  ctx.fillStyle = '#e8b898';
  ctx.beginPath();
  ctx.arc(0, 15, 2, 0, Math.PI * 2);
  ctx.fill();

  // Mouth
  drawMouth(expression);

  // Blush
  ctx.fillStyle = 'rgba(255, 150, 150, 0.35)';
  ctx.beginPath();
  ctx.ellipse(-17, 14, 6, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(17, 14, 6, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawEye(cx, cy, expression) {
  // Eye white
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 7, 8.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Iris (blue)
  const irisGrad = ctx.createRadialGradient(cx - 1, cy + 1, 1, cx, cy, 6);
  irisGrad.addColorStop(0, '#4499dd');
  irisGrad.addColorStop(0.6, '#2266aa');
  irisGrad.addColorStop(1, '#114488');
  ctx.fillStyle = irisGrad;
  ctx.beginPath();
  ctx.arc(cx, cy + 1, 5.5, 0, Math.PI * 2);
  ctx.fill();

  // Pupil
  ctx.fillStyle = '#111';
  ctx.beginPath();
  ctx.arc(cx, cy + 1, 2.8, 0, Math.PI * 2);
  ctx.fill();

  // Highlight
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(cx - 2, cy - 3, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx + 3, cy + 1, 1, 0, Math.PI * 2);
  ctx.fill();

  // Expression modifications
  if (expression === 'angry') {
    // Angry = narrowed eyes
    ctx.fillStyle = '#fce4d6';
    ctx.beginPath();
    ctx.rect(cx - 8, cy - 5, 16, 5);
    ctx.fill();
    // Angry eyebrow overlay
    ctx.strokeStyle = '#a03020';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy - 6);
    ctx.lineTo(cx + 5, cy - 3);
    ctx.stroke();
  }

  if (expression === 'happy') {
    // Happy = slightly closed (arched lower lid)
    ctx.fillStyle = '#fce4d6';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 7, 9, 4, 0, 0, Math.PI);
    ctx.fill();
  }

  if (expression === 'surprised') {
    // Bigger eyes
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Blink
  if (isBlinking && blinkProgress > 0.5) {
    const t = Math.min(1, (blinkProgress - 0.5) * 8);
    ctx.fillStyle = '#fce4d6';
    ctx.beginPath();
    ctx.rect(cx - 9, cy - t * 9, 18, t * 18);
    ctx.fill();
    // Eyelash line
    ctx.strokeStyle = '#c09070';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 9, cy - t * 9 + t * 5);
    ctx.lineTo(cx + 9, cy - t * 9 + t * 5);
    ctx.stroke();
  }
}

function drawMouth(expression) {
  ctx.strokeStyle = '#b87060';
  ctx.lineWidth = 1.2;

  switch (expression) {
    case 'happy':
      ctx.beginPath();
      ctx.arc(0, 19, 5, 0.1, Math.PI - 0.1);
      ctx.stroke();
      break;
    case 'angry':
      ctx.beginPath();
      ctx.arc(0, 24, 4, Math.PI + 0.2, -0.2);
      ctx.stroke();
      // Little fang
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(3, 20);
      ctx.lineTo(6, 22);
      ctx.lineTo(5, 19);
      ctx.fill();
      break;
    case 'surprised':
      ctx.fillStyle = '#c07060';
      ctx.beginPath();
      ctx.arc(0, 21, 3.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    default: // normal
      ctx.beginPath();
      ctx.arc(0, 20, 3, 0.05, Math.PI - 0.05);
      ctx.stroke();
      break;
  }
}

// ============================================================
//  WALKING SYSTEM
// ============================================================

function getScreenBounds() {
  // 通过 IPC 获取屏幕尺寸（只在首次调用）
  return { w: window.screen.width, h: window.screen.height };
}

function initWinPos() {
  if (window.electronAPI && localWinX === 0 && localWinY === 0) {
    const [wx, wy] = window.electronAPI.getWindowPosition();
    localWinX = wx;
    localWinY = wy;
  }
}

function startWalking() {
  if (isDragging || walkState === 'walking') return;
  if (!isOnGround()) return;

  // 每次走路前从 Electron 刷新真实窗口位置
  if (window.electronAPI) {
    const [wx, wy] = window.electronAPI.getWindowPosition();
    if (wx !== undefined) { localWinX = wx; localWinY = wy; }
  }

  const bounds = getScreenBounds();
  // 随机目标位置（留边距）
  const margin = 80;
  walkTargetX = margin + Math.random() * (bounds.w - margin * 2);
  walkTargetY = margin + Math.random() * (bounds.h - margin * 2 - 100);

  walkDir = walkTargetX > localWinX ? 1 : -1;
  walkState = 'walking';
  walkPhase = 0;
}

function updateWalking(dt) {
  if (isDragging) {
    walkState = 'idle';
    return;
  }

  const dx = walkTargetX - localWinX;
  const dy = walkTargetY - localWinY;
  const dist = Math.sqrt(dx * dx + dy * dy);

  if (dist < 8) {
    // 到达目标
    walkState = 'idle';
    walkPhase = 0;
    return;
  }

  // 更新朝向
  walkDir = dx > 0 ? 1 : -1;

  // 推进动画相位（基于帧率）
  walkPhase += dt * walkFrameRate;

  // 移动窗口
  const step = walkSpeed * dt;
  const ratio = Math.min(1, step / dist);
  localWinX += dx * ratio;
  localWinY += dy * ratio;

  // 边界检查
  const bounds = getScreenBounds();
  localWinX = Math.max(0, Math.min(bounds.w - W, localWinX));
  localWinY = Math.max(0, Math.min(bounds.h - H, localWinY));

  // 更新窗口位置（每帧）
  if (window.electronAPI) {
    window.electronAPI.setWindowPosition(localWinX, localWinY);
  }
}

// ============================================================
//  ANIMATION LOOP
// ============================================================

function update(dt) {
  time += dt;

  // Breathing
  breathPhase += dt * 0.04;

  // Blinking
  blinkTimer += dt;
  if (!isBlinking && blinkTimer > 2.5 + Math.random() * 4) {
    isBlinking = true;
    blinkProgress = 0;
    blinkTimer = 0;
  }
  if (isBlinking) {
    blinkProgress += dt * 8;
    if (blinkProgress > 1) {
      isBlinking = false;
      blinkProgress = 0;
      blinkTimer = Math.random() * 1;
    }
  }

  // Bounce physics
  if (bounceVel !== 0) {
    bounceOffset += bounceVel;
    bounceVel += 0.3; // gravity
    if (bounceOffset >= 0) {
      bounceOffset = 0;
      bounceVel *= -0.4; // damped bounce
      if (Math.abs(bounceVel) < 0.5) {
        bounceVel = 0;
        bounceOffset = 0;
      }
    }
  }

  // Action progress
  if (actionType !== 'idle') {
    actionProgress += dt * 0.08;
    if (actionProgress > 1) {
      actionType = 'idle';
      actionProgress = 0;
    }
  }

  // Idle timer for random actions
  idleTimer += dt;
  if (idleTimer > 5 + Math.random() * 8 && walkState !== 'walking') {
    idleTimer = 0;
    // 随机选择：走路、伸懒腰、换表情
    const roll = Math.random();
    if (roll < 0.55) {
      // 55% 概率开始走路（主力行为）
      startWalking();
    } else if (roll < 0.78) {
      // 伸懒腰（小跳）
      if (isOnGround()) bounceVel = -2;
      actionType = 'jump';
      actionProgress = 0;
    } else {
      // 换表情
      const exps = ['normal', 'surprised', 'happy', 'angry', 'blush'];
      expressionType = exps[Math.floor(Math.random() * exps.length)];
      expressionTimer = 60;
    }
  }

  // Walking update
  if (walkState === 'walking') {
    updateWalking(dt);
  }

  // Sway
  swayAngle = Math.sin(time * 0.03) * 2 + Math.sin(time * 0.07) * 1.5;

  // Expressions
  updateExpression();
  updateSpeech(dt);
}

function render() {
  ctx.clearRect(0, 0, W, H);

  // ---- Calculate animation offsets ----
  let scale = 1;
  let ox = W / 2;
  let oy = 110; // base Y position

  // Breathing scale
  const breathScale = 1 + Math.sin(breathPhase) * 0.015;

  // Bounce
  oy += bounceOffset;

  // Action effects
  if (actionType === 'spin') {
    scale = 1 - Math.abs(Math.sin(actionProgress * Math.PI)) * 0.15;
  }

  if (actionType === 'jump') {
    scale = 1 + Math.sin(actionProgress * Math.PI) * 0.1;
  }

  if (actionType === 'drop') {
    scale = 1 + Math.sin(actionProgress * Math.PI) * 0.05;
  }

  // ---- Draw ----
  const finalScale = scale * breathScale;

  if (useImage && asukaImage) {
    // ---- Determine which image to draw ----
    let drawSrc = asukaImage;
    let frameW = asukaImage.width;
    let frameH = asukaImage.height;

    // 精灵图帧选择
    if (isSpriteSheet && spriteFrames.length > 0) {
      let frameIdx = 0;
      const framesPerDir = Math.min(5, spriteFrames.length); // 走路用5帧
      if (walkState === 'walking') {
        frameIdx = Math.floor(walkPhase) % framesPerDir;
      } else {
        frameIdx = 0; // 站立用第0帧
      }
      drawSrc = spriteFrames[frameIdx];
      frameW = drawSrc.width;
      frameH = drawSrc.height;
    }

    const imgScale = finalScale * IMAGE_SCALE;
    const dw = frameW * imgScale;
    const dh = frameH * imgScale;

    ctx.save();
    ctx.translate(ox, oy);

    // Spin animation
    if (actionType === 'spin') {
      ctx.rotate(actionProgress * Math.PI * 2);
    }

    // 手动旋转
    ctx.rotate(IMAGE_ROTATE * Math.PI / 180);

    // 朝左时镜像翻转（走路+站立都翻）
    if (walkDir === -1) {
      ctx.scale(-1, 1);
    }

    // 像素风：关闭平滑，保持锐利
    const prevSmoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(drawSrc, -dw / 2, -dh / 2, dw, dh);
    ctx.imageSmoothingEnabled = prevSmoothing;
    ctx.restore();
  } else {
    // ---- Canvas drawn Asuka ----
    drawAsuka(ox, oy, finalScale, swayAngle, expressionType);
  }

  // ---- Shadow on ground (固定在脚底位置，不跟随跳跃) ----
  let feetOffset;
  if (useImage && asukaImage && spriteFrames.length > 0) {
    feetOffset = (spriteFrames[0].height * finalScale * IMAGE_SCALE) / 2;
  } else if (useImage && asukaImage) {
    feetOffset = (asukaImage.height * finalScale * IMAGE_SCALE) / 2;
  } else {
    feetOffset = 95 * finalScale;
  }
  const groundY = oy - bounceOffset + feetOffset; // 减去跳跃偏移，影子留在地面
  const jumpHeight = Math.abs(bounceOffset);
  const shadowAlpha = Math.max(0.02, 0.18 - jumpHeight * 0.015);
  const shadowScaleX = 18 * finalScale * Math.max(0.4, 1 - jumpHeight * 0.04);
  const shadowScaleY = 5 * finalScale * Math.max(0.3, 1 - jumpHeight * 0.05);

  if (shadowAlpha > 0.02) {
    ctx.fillStyle = `rgba(0,0,0,${shadowAlpha})`;
    ctx.beginPath();
    ctx.ellipse(W / 2, groundY, shadowScaleX, shadowScaleY, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---- FPS counter (debug, hidden by default) ----
  // const fps = Math.round(1 / Math.max(dt, 0.001));
  // ctx.fillStyle = '#999'; ctx.font = '10px monospace'; ctx.fillText(fps + 'fps', 5, H - 5);
}

let lastTime = performance.now();
let dt = 0.016;

function gameLoop(timestamp) {
  dt = Math.min(0.1, (timestamp - lastTime) / 1000);
  lastTime = timestamp;

  update(dt);
  render();
  animFrame = requestAnimationFrame(gameLoop);
}

// ---- Start ----
animFrame = requestAnimationFrame(gameLoop);

console.log('🦾 明日香桌面精灵已启动！');
console.log('  - 拖拽移动');
console.log('  - 单击互动');
console.log('  - 双击转圈');
console.log('  - 右键菜单');
