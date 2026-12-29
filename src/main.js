// 確保在 window onload 後啟動 3D 遊戲與動畫迴圈
window.onload = function () {
  try {
    window.game = new GameEngine3D();
    window.game.startLoop();
  } catch (err) {
    console.error('Failed to initialize 3D game:', err);
  }
};
