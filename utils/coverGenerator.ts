/**
 * Generates clean, high-entropy procedural cover PNG images in-browser
 * so users can immediately test or hide payloads without picking a photo.
 * High-frequency organic gradients + subtle film grain also provide natural
 * statistical cover for LSB steganography.
 */

export async function generateCoverImage(
  width = 1280,
  height = 800,
  variant?: number
): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is unavailable.');

  const seed = variant ?? Math.floor(Math.random() * 10000);
  const palettes = [
    ['#0b1315', '#134e4a', '#065f46', '#1c1917', '#b45309'],
    ['#090d16', '#1e293b', '#334155', '#0f766e', '#d97706'],
    ['#111318', '#1f2937', '#3f3f46', '#047857', '#78350f'],
    ['#0c0f0e', '#14532d', '#166534', '#27272a', '#a16207'],
  ];
  const pal = palettes[seed % palettes.length];

  // Base atmospheric gradient
  const baseGrad = ctx.createLinearGradient(0, 0, width, height);
  baseGrad.addColorStop(0, pal[0]);
  baseGrad.addColorStop(0.55, pal[1]);
  baseGrad.addColorStop(1, pal[3]);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, width, height);

  // Soft layered radial light fields (organic photographic look)
  const rng = (() => {
    let s = (seed + 1337) >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  })();

  for (let i = 0; i < 6; i++) {
    const cx = rng() * width;
    const cy = rng() * height;
    const r = (0.28 + rng() * 0.42) * Math.max(width, height);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    const color = pal[1 + Math.floor(rng() * (pal.length - 1))];
    g.addColorStop(0, color + '88');
    g.addColorStop(0.5, color + '28');
    g.addColorStop(1, 'transparent');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  }

  // Subtle architectural topographic lines
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1.25;
  for (let row = 0; row < 28; row++) {
    const yBase = (row / 27) * height;
    const phase = rng() * Math.PI * 2;
    const amp = 18 + rng() * 44;
    ctx.beginPath();
    for (let x = 0; x <= width; x += 24) {
      const y =
        yBase +
        Math.sin(x * 0.004 + phase) * amp +
        Math.cos(x * 0.011 - phase * 0.5) * (amp * 0.35);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Natural film grain (raises natural cover entropy and masks LSB noise)
  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;
  const grainBuf = new Uint8Array(Math.min(d.length, 65536));
  crypto.getRandomValues(grainBuf);
  let gi = 0;
  for (let i = 0; i < d.length; i += 4) {
    const noise = ((grainBuf[gi & 65535] % 11) - 5) | 0;
    gi++;
    d[i] = Math.max(0, Math.min(255, d[i] + noise));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + noise));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + noise));
    d[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to generate cover image.'))), 'image/png');
  });

  return new File([blob], `hidex-cover-${seed % 999}.png`, { type: 'image/png' });
}
