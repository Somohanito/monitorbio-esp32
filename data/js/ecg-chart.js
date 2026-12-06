/**
 * Renderiza la señal de ECG en un <canvas> imitando el barrido de un monitor
 * clínico real: la traza se dibuja de izquierda a derecha y, al llegar al
 * borde, un "cursor" en blanco borra el trazo antiguo mientras vuelve a
 * empezar por la izquierda (en vez de hacer scroll continuo).
 */
class EcgChart {
  constructor(canvasEl) {
    this.canvas = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.buffer = [];
    this.writeX = 0;
    this.maxSamplesOnScreen = 500; // ~2s a 250Hz
    this._resize();
    window.addEventListener('resize', () => this._resize());
  }

  _resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.width = rect.width;
    this.height = rect.height;
    this._drawGrid();
  }

  _drawGrid() {
    this.gridCanvas = this.gridCanvas || document.createElement('canvas');
  }

  pushSamples(samples) {
    for (const s of samples) {
      this.buffer[this.writeX] = s;
      this.writeX = (this.writeX + 1) % this.maxSamplesOnScreen;
    }
  }

  render() {
    const ctx = this.ctx;
    const w = this.width, h = this.height;
    ctx.clearRect(0, 0, w, h);

    // --- grilla sutil tipo papel milimétrico clínico ---
    ctx.strokeStyle = 'rgba(80, 100, 120, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 24) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y < h; y += 24) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

    if (this.buffer.length < 2) return;

    const n = this.maxSamplesOnScreen;
    const stepX = w / n;

    ctx.lineWidth = 2;
    ctx.strokeStyle = '#35f2a0';
    ctx.shadowColor = 'rgba(53,242,160,0.5)';
    ctx.shadowBlur = 4;
    ctx.beginPath();

    for (let i = 0; i < n; i++) {
      const val = this.buffer[i];
      if (val === undefined) continue;
      const x = i * stepX;
      const y = h - (val / 4095) * h;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    // --- cursor de barrido (borra ~12px por delante de la escritura) ---
    const cursorX = this.writeX * stepX;
    ctx.fillStyle = '#05070a';
    ctx.fillRect(cursorX, 0, 14, h);
  }
}
