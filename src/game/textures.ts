import type { ArenaType } from './types';

export interface ArenaTextures {
  woodPattern: CanvasPattern | null;
  surfaceCanvas: HTMLCanvasElement;
  arena: ArenaType;
  width: number;
  height: number;
  isSquare: boolean;
}

function createWoodCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  ctx.fillStyle = '#3B2416';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle walnut grain streaks
  let seed = 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 90; i++) {
    const y = rand() * 256;
    const h = 1 + rand() * 4;
    const alpha = 0.05 + rand() * 0.1;
    ctx.fillStyle = rand() > 0.45 ? `rgba(18, 9, 4, ${alpha})` : `rgba(120, 74, 42, ${alpha * 0.8})`;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 256; x += 32) {
      const wave = Math.sin((x / 256) * Math.PI * 2 + i * 0.3) * (1.2 + rand() * 1.4);
      ctx.lineTo(x, y + wave);
    }
    ctx.lineTo(256, y + h);
    ctx.lineTo(0, y + h);
    ctx.closePath();
    ctx.fill();
  }

  return c;
}

export function buildArenaTextures(
  targetCtx: CanvasRenderingContext2D,
  arena: ArenaType,
  width: number,
  height: number,
  isSquare: boolean
): ArenaTextures {
  const woodCanvas = createWoodCanvas();
  const woodPattern = targetCtx.createPattern(woodCanvas, 'repeat');

  const surfaceCanvas = document.createElement('canvas');
  surfaceCanvas.width = Math.max(1, Math.round(width));
  surfaceCanvas.height = Math.max(1, Math.round(height));
  const ctx = surfaceCanvas.getContext('2d');

  if (ctx) {
    let seed = arena === 'soccer' ? 101 : 202;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    if (arena === 'soccer') {
      // Lush mowed stadium turf
      ctx.fillStyle = '#156035';
      ctx.fillRect(0, 0, width, height);

      const stripeCount = isSquare ? 8 : 10;
      if (isSquare) {
        // Checkerboard mowed turf for 4-player square stadium
        const cellW = width / stripeCount;
        const cellH = height / stripeCount;
        for (let r = 0; r < stripeCount; r++) {
          for (let col = 0; col < stripeCount; col++) {
            ctx.fillStyle = (r + col) % 2 === 0 ? 'rgba(255, 255, 255, 0.038)' : 'rgba(0, 0, 0, 0.05)';
            ctx.fillRect(col * cellW, r * cellH, cellW + 0.5, cellH + 0.5);
          }
        }
      } else {
        const stripeH = height / stripeCount;
        for (let i = 0; i < stripeCount; i++) {
          ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 255, 255, 0.042)' : 'rgba(0, 0, 0, 0.045)';
          ctx.fillRect(0, i * stripeH, width, stripeH + 0.5);
        }
      }

      // Fine organic turf speckle grain
      const speckles = Math.min(3500, Math.round((width * height) / 140));
      for (let i = 0; i < speckles; i++) {
        const x = rand() * width;
        const y = rand() * height;
        ctx.fillStyle = rand() > 0.5 ? 'rgba(190, 245, 200, 0.045)' : 'rgba(8, 36, 18, 0.075)';
        ctx.fillRect(x, y, 2, 1.5);
      }

      // Subtle stadium overhead spotlight falloff
      const grad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        Math.min(width, height) * 0.08,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.68
      );
      grad.addColorStop(0, 'rgba(255, 250, 220, 0.085)');
      grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.0)');
      grad.addColorStop(1, 'rgba(4, 20, 10, 0.34)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    } else {
      // Crisp air hockey ice-slate rink surface
      ctx.fillStyle = '#E4ECF3';
      ctx.fillRect(0, 0, width, height);

      // Subtle overhead gloss gradient
      const iceGrad = ctx.createLinearGradient(0, 0, width * 0.25, height);
      iceGrad.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
      iceGrad.addColorStop(0.45, 'rgba(218, 232, 244, 0.15)');
      iceGrad.addColorStop(1, 'rgba(165, 190, 214, 0.28)');
      ctx.fillStyle = iceGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle air-table micro-perforation dot matrix
      const step = Math.max(14, Math.round(Math.min(width, height) / 30));
      ctx.fillStyle = 'rgba(71, 85, 105, 0.13)';
      for (let y = step * 0.5; y < height; y += step) {
        for (let x = step * 0.5; x < width; x += step) {
          ctx.beginPath();
          ctx.arc(x, y, 1.05, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Delicate brushed skate / puck scratches
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 65; i++) {
        const sx = rand() * width;
        const sy = rand() * height;
        const len = 18 + rand() * 55;
        const ang = rand() * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(
          sx + Math.cos(ang + 0.35) * len * 0.5,
          sy + Math.sin(ang + 0.35) * len * 0.5,
          sx + Math.cos(ang) * len,
          sy + Math.sin(ang) * len
        );
        ctx.stroke();
      }

      // Soft edge vignette so puck & paddles pop vividly
      const edgeGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        Math.min(width, height) * 0.18,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.72
      );
      edgeGrad.addColorStop(0, 'rgba(255, 255, 255, 0.0)');
      edgeGrad.addColorStop(1, 'rgba(51, 78, 104, 0.16)');
      ctx.fillStyle = edgeGrad;
      ctx.fillRect(0, 0, width, height);
    }
  }

  return {
    woodPattern,
    surfaceCanvas,
    arena,
    width,
    height,
    isSquare,
  };
}
