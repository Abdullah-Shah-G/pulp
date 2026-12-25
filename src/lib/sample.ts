function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function ridge(
  context: CanvasRenderingContext2D,
  width: number,
  baseY: number,
  amplitude: number,
  color: string,
  seed: number,
  peaks: number,
): void {
  const random = mulberry32(seed);
  context.beginPath();
  context.moveTo(0, baseY + amplitude);
  context.lineTo(0, baseY);
  const steps = peaks * 5 + 3;
  for (let step = 1; step <= steps; step += 1) {
    const x = (width * step) / steps;
    const wave = Math.abs(Math.sin((step / steps) * Math.PI * peaks + seed * 0.37));
    const jitter = 0.55 + random() * 0.45;
    const y = baseY - wave * amplitude * jitter - random() * amplitude * 0.12;
    context.lineTo(x, y);
  }
  context.lineTo(width, baseY + amplitude);
  context.closePath();
  context.fillStyle = color;
  context.fill();
}

/**
 * Draw a deterministic dusk landscape (3000 × 2250) and return it as a JPEG
 * File. It gives visitors something to press without handing over a real photo
 * and gives screenshots a repeatable subject. The grain is deliberate: it makes
 * the sample heavy enough that compression savings are obvious.
 */
export async function createSamplePhoto(): Promise<File> {
  const width = 3000;
  const height = 2250;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not available in this browser.");

  const random = mulberry32(20261221);
  const horizon = Math.round(height * 0.56);

  // Sky
  const sky = context.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, "#08131f");
  sky.addColorStop(0.34, "#15364f");
  sky.addColorStop(0.66, "#7a4c63");
  sky.addColorStop(0.86, "#e0784c");
  sky.addColorStop(1, "#ffc27a");
  context.fillStyle = sky;
  context.fillRect(0, 0, width, horizon);

  // Faint stars in the upper sky
  for (let index = 0; index < 160; index += 1) {
    const x = random() * width;
    const y = random() * horizon * 0.5;
    const radius = 0.8 + random() * 1.8;
    context.fillStyle = `rgba(244, 241, 230, ${0.15 + random() * 0.55})`;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fill();
  }

  // Sun and its haze
  const sunX = Math.round(width * 0.67);
  const sunY = Math.round(horizon * 0.7);
  const sunRadius = Math.round(height * 0.095);
  const haze = context.createRadialGradient(sunX, sunY, sunRadius * 0.3, sunX, sunY, sunRadius * 4.4);
  haze.addColorStop(0, "rgba(255, 232, 184, 0.9)");
  haze.addColorStop(0.22, "rgba(255, 178, 104, 0.5)");
  haze.addColorStop(0.6, "rgba(224, 110, 84, 0.16)");
  haze.addColorStop(1, "rgba(224, 110, 84, 0)");
  context.fillStyle = haze;
  context.fillRect(0, 0, width, horizon);
  context.beginPath();
  context.arc(sunX, sunY, sunRadius, 0, Math.PI * 2);
  context.fillStyle = "#ffeccb";
  context.fill();

  // Cloud bands stretched across the horizon
  for (let index = 0; index < 16; index += 1) {
    const cx = random() * width;
    const cy = horizon * (0.2 + random() * 0.62);
    const span = width * (0.1 + random() * 0.3);
    const thickness = height * (0.01 + random() * 0.03);
    const tint = random() > 0.45 ? "255, 205, 164" : "22, 34, 56";
    const cloud = context.createRadialGradient(0, 0, 1, 0, 0, span);
    cloud.addColorStop(0, `rgba(${tint}, ${0.08 + random() * 0.14})`);
    cloud.addColorStop(1, `rgba(${tint}, 0)`);
    context.save();
    context.translate(cx, cy);
    context.scale(1, thickness / span);
    context.fillStyle = cloud;
    context.beginPath();
    context.arc(0, 0, span, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  // Mountain ridges behind the water
  ridge(context, width, horizon - height * 0.045, height * 0.2, "#3a4359", 7, 5);
  ridge(context, width, horizon - height * 0.01, height * 0.13, "#1d2736", 19, 7);
  ridge(context, width, horizon + height * 0.005, height * 0.06, "#0e1620", 31, 9);

  // Water
  const water = context.createLinearGradient(0, horizon, 0, height);
  water.addColorStop(0, "#3b3348");
  water.addColorStop(0.18, "#1d2b40");
  water.addColorStop(0.55, "#0d1a2a");
  water.addColorStop(1, "#060b12");
  context.fillStyle = water;
  context.fillRect(0, horizon, width, height - horizon);

  // Sun reflection: broken horizontal streaks that widen toward the shore
  for (let index = 0; index < 180; index += 1) {
    const progress = Math.pow(random(), 0.8);
    const y = horizon + progress * (height - horizon) * 0.96;
    const spread = (0.02 + progress * 0.11) * width;
    const x = sunX + (random() - 0.5) * spread * 2;
    const segment = (0.01 + random() * 0.055) * width * (0.5 + progress);
    const thickness = 2 + progress * 9 + random() * 4;
    const alpha = (0.5 - progress * 0.34) * (0.5 + random() * 0.5);
    context.fillStyle = random() > 0.25 ? `rgba(255, 196, 128, ${Math.max(0.04, alpha)})` : `rgba(255, 236, 206, ${Math.max(0.04, alpha)})`;
    context.beginPath();
    context.ellipse(x, y, segment, thickness, 0, 0, Math.PI * 2);
    context.fill();
  }

  // Cool ripples across the rest of the water
  for (let index = 0; index < 220; index += 1) {
    const y = horizon + random() * (height - horizon);
    const x = random() * width;
    const segment = width * (0.01 + random() * 0.05);
    const thickness = 1 + random() * 3;
    context.fillStyle = `rgba(142, 190, 214, ${0.03 + random() * 0.07})`;
    context.beginPath();
    context.ellipse(x, y, segment, thickness, 0, 0, Math.PI * 2);
    context.fill();
  }

  // Foreground headland on the right
  context.beginPath();
  context.moveTo(width, height * 0.62);
  context.quadraticCurveTo(width * 0.86, height * 0.68, width * 0.8, height * 0.8);
  context.quadraticCurveTo(width * 0.74, height * 0.93, width * 0.62, height);
  context.lineTo(width, height);
  context.closePath();
  context.fillStyle = "#05080b";
  context.fill();

  // Tiny warm windows on the headland
  const windowSpots: Array<[number, number]> = [
    [0.895, 0.78],
    [0.915, 0.79],
    [0.93, 0.812],
    [0.862, 0.842],
    [0.878, 0.85],
  ];
  for (const [wx, wy] of windowSpots) {
    context.fillStyle = "rgba(255, 196, 120, 0.9)";
    context.fillRect(Math.round(width * wx), Math.round(height * wy), 16, 11);
  }

  // Film grain
  for (let index = 0; index < 11000; index += 1) {
    const x = random() * width;
    const y = random() * height;
    const size = 1.5 + random() * 3.5;
    const light = random() > 0.5;
    context.fillStyle = light
      ? `rgba(244, 241, 230, ${0.03 + random() * 0.07})`
      : `rgba(4, 8, 12, ${0.04 + random() * 0.09})`;
    context.fillRect(x, y, size, size);
  }

  // Poster caption
  context.fillStyle = "rgba(244, 241, 230, 0.92)";
  context.font = "600 86px 'Instrument Sans', 'Helvetica Neue', Arial, sans-serif";
  context.fillText("DUSK STUDY 01", 110, height - 168);
  context.fillStyle = "rgba(255, 138, 92, 0.95)";
  context.fillRect(112, height - 132, 420, 6);
  context.fillStyle = "rgba(244, 241, 230, 0.72)";
  context.font = "500 38px 'DM Mono', ui-monospace, 'Courier New', monospace";
  context.fillText("3000 × 2250  ·  ALL FOR ONE SAMPLE", 112, height - 76);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.93));
  if (!blob) throw new Error("The browser could not render the sample photo.");
  return new File([blob], "dusk-sample.jpg", { type: "image/jpeg", lastModified: Date.now() });
}

/**
 * Four lightweight local pictures (960 × 640 JPEGs) for the collage tool's
 * "try it" button. Each is a different palette and composition so the layout
 * choice is obvious without downloading stock photos.
 */
export async function createSampleCollageImages(): Promise<File[]> {
  const width = 960;
  const height = 640;
  const cards: Array<{ name: string; draw: (context: CanvasRenderingContext2D, random: () => number) => void }> = [
    {
      name: "allforone-sample-collage-1.jpg",
      draw: (context, random) => {
        const sky = context.createLinearGradient(0, 0, 0, height);
        sky.addColorStop(0, "#1a2c4f");
        sky.addColorStop(0.55, "#b84f6a");
        sky.addColorStop(1, "#ffb45c");
        context.fillStyle = sky;
        context.fillRect(0, 0, width, height);
        context.fillStyle = "#ffe7b8";
        context.beginPath();
        context.arc(width * 0.68, height * 0.58, 112, 0, Math.PI * 2);
        context.fill();
        for (let layer = 0; layer < 3; layer += 1) {
          const base = height * (0.68 + layer * 0.1);
          context.fillStyle = ["#4c3550", "#2d2640", "#14182a"][layer] as string;
          context.beginPath();
          context.moveTo(0, height);
          for (let step = 0; step <= 12; step += 1) {
            const x = (width * step) / 12;
            const y = base - Math.abs(Math.sin(step * 0.9 + layer * 1.7)) * (70 - layer * 14) - random() * 14;
            context.lineTo(x, y);
          }
          context.lineTo(width, height);
          context.closePath();
          context.fill();
        }
      },
    },
    {
      name: "allforone-sample-collage-2.jpg",
      draw: (context, random) => {
        const sky = context.createLinearGradient(0, 0, width, height);
        sky.addColorStop(0, "#071a2a");
        sky.addColorStop(0.6, "#0f3d4a");
        sky.addColorStop(1, "#1d7a72");
        context.fillStyle = sky;
        context.fillRect(0, 0, width, height);
        for (let index = 0; index < 90; index += 1) {
          context.fillStyle = `rgba(244, 241, 230, ${0.2 + random() * 0.6})`;
          context.beginPath();
          context.arc(random() * width, random() * height * 0.62, 1 + random() * 2.2, 0, Math.PI * 2);
          context.fill();
        }
        context.fillStyle = "#dff7ee";
        context.beginPath();
        context.arc(width * 0.26, height * 0.32, 74, 0, Math.PI * 2);
        context.fill();
        for (let index = 0; index < 7; index += 1) {
          const y = height * (0.64 + index * 0.05);
          context.strokeStyle = `rgba(110, 231, 200, ${0.32 - index * 0.03})`;
          context.lineWidth = 4;
          context.beginPath();
          for (let x = 0; x <= width; x += 24) {
            const wave = Math.sin((x + index * 70) / 80) * (6 + index * 1.5);
            if (x === 0) context.moveTo(x, y + wave);
            else context.lineTo(x, y + wave);
          }
          context.stroke();
        }
      },
    },
    {
      name: "allforone-sample-collage-3.jpg",
      draw: (context, random) => {
        const sky = context.createLinearGradient(0, 0, 0, height);
        sky.addColorStop(0, "#0d2c1f");
        sky.addColorStop(0.55, "#3e8f5b");
        sky.addColorStop(1, "#f2c66d");
        context.fillStyle = sky;
        context.fillRect(0, 0, width, height);
        context.fillStyle = "rgba(255, 249, 214, 0.85)";
        context.beginPath();
        context.arc(width * 0.78, height * 0.22, 86, 0, Math.PI * 2);
        context.fill();
        for (let layer = 0; layer < 4; layer += 1) {
          context.fillStyle = ["#2f6b45", "#225138", "#173b2b", "#0d251e"][layer] as string;
          context.beginPath();
          const base = height * (0.5 + layer * 0.13);
          context.moveTo(0, height);
          for (let step = 0; step <= 14; step += 1) {
            const x = (width * step) / 14;
            const y = base - Math.sin((step / 14) * Math.PI * (1.5 + layer * 0.4) + random() * 0.3) * (110 - layer * 18);
            context.lineTo(x, y);
          }
          context.lineTo(width, height);
          context.closePath();
          context.fill();
        }
      },
    },
    {
      name: "allforone-sample-collage-4.jpg",
      draw: (context, random) => {
        const sea = context.createLinearGradient(0, 0, width, height);
        sea.addColorStop(0, "#0d1b2a");
        sea.addColorStop(0.5, "#1b3a5c");
        sea.addColorStop(1, "#4a8fa8");
        context.fillStyle = sea;
        context.fillRect(0, 0, width, height);
        const palettes = ["#ff5a36", "#f4f1e6", "#6ee7c8", "#ffb454"];
        for (let index = 0; index < 9; index += 1) {
          const radius = 48 + random() * 110;
          const x = width * (0.12 + random() * 0.76);
          const y = height * (0.14 + random() * 0.72);
          context.strokeStyle = palettes[index % palettes.length] as string;
          context.globalAlpha = 0.45 + random() * 0.45;
          context.lineWidth = 8 + random() * 10;
          context.beginPath();
          context.arc(x, y, radius, 0, Math.PI * 2);
          context.stroke();
        }
        context.globalAlpha = 1;
        context.fillStyle = "rgba(12, 16, 15, 0.35)";
        context.fillRect(0, height - 86, width, 86);
        context.fillStyle = "#f4f1e6";
        context.font = "700 34px 'Instrument Sans', 'Helvetica Neue', Arial, sans-serif";
        context.fillText("COLLAGE SAMPLE 04", 34, height - 32);
      },
    },
  ];

  const files: File[] = [];
  for (const [index, card] of cards.entries()) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas is not available in this browser.");
    card.draw(context, mulberry32(20261224 + index * 97));
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    if (!blob) throw new Error("The browser could not render a sample collage image.");
    files.push(new File([blob], card.name, { type: "image/jpeg", lastModified: Date.now() }));
  }
  return files;
}
