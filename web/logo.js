/* SPDX-License-Identifier: GPL-3.0-or-later
   The spinning disc logo: a low-res pixel CD in plain silver, with bright light
   reflections that sweep around as it spins. Drawn on tiny canvases and
   scaled up with image-rendering: pixelated for the retro look. */
(() => {
  const RES = 32; // pixel grid size of the disc
  const slow = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Fills d (RES*RES*4 RGBA) with the disc turned to angle rot
  function paint(d, rot) {
    const c = (RES - 1) / 2, R = RES / 2;
    for (let y = 0; y < RES; y++) {
      for (let x = 0; x < RES; x++) {
        const i = (y * RES + x) * 4;
        const dx = x - c, dy = y - c;
        const r = Math.sqrt(dx * dx + dy * dy) / R;
        if (r > 1 || r < 0.16) { d[i + 3] = 0; continue; } // outside, and the centre hole
        let rgb, alpha = 255;
        if (r < 0.26) {                       // clear plastic hub
          rgb = [212, 216, 222]; alpha = r < 0.21 ? 110 : 205;
        } else if (r < 0.3) {                 // hub ring
          rgb = [238, 240, 244];
        } else {
          const a = Math.atan2(dy, dx) + rot; // the reflections turn with the disc
          const glint = Math.pow(Math.abs(Math.cos(a - 0.8)), 9);        // two bright opposite streaks
          const sheen = Math.pow(Math.abs(Math.cos(a + 0.75)), 3) * 0.35; // broad soft shine across
          const groove = Math.sin(r * 48) * 5;                             // fine track rings
          let l = r < 0.38
            ? 196 + glint * 50 + groove * 0.5                              // mirror band around the hub
            : 126 + (1 - r) * 20 + groove + sheen * 60 + glint * 112;
          l = Math.min(l, 250);
          rgb = [l - 8, l - 3, l + 6];        // a touch cool, like polished metal
          if (r > 0.95) rgb = rgb.map(v => v * 0.66); // outer edge
        }
        d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = alpha;
      }
    }
    // a limited palette for the retro feel
    for (let i = 0; i < d.length; i += 4) {
      d[i] = Math.max(0, Math.min(255, d[i])) & 0xf8; d[i + 1] = Math.max(0, Math.min(255, d[i + 1])) & 0xf8; d[i + 2] = Math.max(0, Math.min(255, d[i + 2])) & 0xf8;
    }
    return d;
  }

  const discs = [];
  function mount(canvas) {
    if (canvas._mounted) return;
    canvas._mounted = true;
    const size = +canvas.dataset.size || 40;
    canvas.width = RES; canvas.height = RES;
    canvas.style.width = size + 'px'; canvas.style.height = size + 'px';
    const ctx = canvas.getContext('2d');
    discs.push({ canvas, ctx, img: ctx.createImageData(RES, RES) });
  }

  let last = 0, rot = 0;
  function frame(t) {
    const dt = Math.min(t - last, 100); last = t;
    rot += dt * (slow ? 0.0003 : 0.0025);
    for (let i = discs.length - 1; i >= 0; i--) {
      const disc = discs[i];
      if (!disc.canvas.isConnected) { discs.splice(i, 1); continue; }
      paint(disc.img.data, rot);
      disc.ctx.putImageData(disc.img, 0, 0);
    }
    requestAnimationFrame(frame);
  }

  window.CDLogo = {
    mountAll(root = document) { root.querySelectorAll('canvas.logo-disc').forEach(mount); }
  };
  window.CDLogo.mountAll();
  requestAnimationFrame(frame);
})();
