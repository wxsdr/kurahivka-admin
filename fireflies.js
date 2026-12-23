// Світлячки, як у лаунчері (Controls/Fireflies.cs). У прихованій вкладці та з вимкненими анімаціями не рухаються.
export function startFireflies(canvas, count = 26) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const context = canvas.getContext('2d');
  const wave = (from, to, seconds, time) => from + (to - from) * (1 - Math.cos(Math.PI * time / seconds)) / 2;
  const dots = Array.from({ length: count }, () => ({
    x: Math.random(), y: Math.random(), size: 6 + Math.random() * 10, dx: (Math.random() - .5) * 160, dy: -40 - Math.random() * 120,
    tx: 14 + Math.random() * 14, ty: 12 + Math.random() * 14, light: .25 + Math.random() * .5, tl: 2 + Math.random() * 4,
  }));
  const glow = document.createElement('canvas');
  glow.width = glow.height = 32;
  const paint = glow.getContext('2d');
  const gradient = paint.createRadialGradient(16, 16, 0, 16, 16, 16);
  [[0, 'ff'], [.18, 'ff'], [.5, '3c'], [1, '00']].forEach(([at, alpha]) => gradient.addColorStop(at, '#B794FF' + alpha));
  paint.fillStyle = gradient;
  paint.fillRect(0, 0, 32, 32);
  let last = 0;
  requestAnimationFrame(function draw(now) {
    requestAnimationFrame(draw);
    if (now - last < 32) return;
    last = now;
    const [width, height] = [innerWidth, innerHeight];
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    context.clearRect(0, 0, width, height);
    const time = now / 1000;
    for (const d of dots) {
      context.globalAlpha = wave(0, d.light, d.tl, time);
      context.drawImage(glow, d.x * width + wave(0, d.dx, d.tx, time), d.y * height + wave(0, d.dy, d.ty, time), d.size, d.size);
    }
  });
}
