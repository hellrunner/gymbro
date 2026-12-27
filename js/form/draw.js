// Скелет поверх видео и на ключевых кадрах. Лицо и кисти не рисуем.
const BONES = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [27, 29], [28, 30],
];
const COLORS = { eccentric: "#6ba1f5", concentric: "#46b981" };

/** map(x, y) переводит точки кадра в точки холста. */
export function drawSkeleton(ctx, frame, map, phase, width) {
  const seen = (i) => frame[i * 4 + 3] >= 0.5;
  const point = (i) => map(frame[i * 4], frame[i * 4 + 1]);
  ctx.lineCap = "round";
  const bones = BONES.filter(([a, b]) => seen(a) && seen(b));
  for (const [style, size] of [["rgba(0,0,0,.45)", width * 2], [COLORS[phase] ?? "#ffffff", width]]) {
    ctx.strokeStyle = style;
    ctx.lineWidth = size;
    ctx.beginPath();
    for (const [a, b] of bones) {
      ctx.moveTo(...point(a));
      ctx.lineTo(...point(b));
    }
    ctx.stroke();
  }
  ctx.fillStyle = "#ffffff";
  for (const i of new Set(bones.flat())) {
    ctx.beginPath();
    ctx.arc(...point(i), width, 0, 2 * Math.PI);
    ctx.fill();
  }
}

/** Как кадр видео лежит в элементе при object-fit cover/contain. */
export function fitMap(video, width, height, mirrored) {
  const fit = getComputedStyle(video).objectFit;
  const vw = video.videoWidth, vh = video.videoHeight;
  const sx = width / vw, sy = height / vh;
  let [kx, ky] = [sx, sy];
  if (fit === "cover") kx = ky = Math.max(sx, sy);
  else if (fit === "contain") kx = ky = Math.min(sx, sy);
  const dx = (width - vw * kx) / 2, dy = (height - vh * ky) / 2;
  return (x, y) => {
    const px = x * kx + dx;
    return [mirrored ? width - px : px, y * ky + dy];
  };
}
