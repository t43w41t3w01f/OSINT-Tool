// Matrix-Regen für den Bootscreen.
export function startRain(canvas) {
  const ctx = canvas.getContext('2d');
  const chars = 'アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789ABCDEF<>/\\|=+*'.split('');
  const size = 16;
  let cols = 0, drops = [], raf = 0, running = true;

  const resize = () => {
    canvas.width = innerWidth; canvas.height = innerHeight;
    cols = Math.ceil(canvas.width / size);
    drops = Array.from({ length: cols }, () => Math.random() * -50);
  };
  resize();
  addEventListener('resize', resize);

  let last = 0;
  const frame = (t) => {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (t - last < 45) return;
    last = t;
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = `${size}px monospace`;
    for (let i = 0; i < cols; i++) {
      const y = drops[i] * size;
      ctx.fillStyle = Math.random() > 0.96 ? '#ccffdd' : '#00ff66';
      ctx.fillText(chars[(Math.random() * chars.length) | 0], i * size, y);
      if (y > canvas.height && Math.random() > 0.975) drops[i] = 0;
      drops[i]++;
    }
  };
  raf = requestAnimationFrame(frame);
  return () => { running = false; cancelAnimationFrame(raf); removeEventListener('resize', resize); };
}
