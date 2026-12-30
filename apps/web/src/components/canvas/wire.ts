type Point = { x: number; y: number };
interface Obstacle { left: number; right: number; top: number; bottom: number }

export function wirePath(from: Point, to: Point, cards: Obstacle[], scale: number) {
  const { x: x1, y: y1 } = from;
  const { x: x2, y: y2 } = to;
  const dx = Math.abs(x2 - x1) * 0.5;
  const direct = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
  const gap = 20 * scale;
  if (x2 <= x1 + 2 * gap) return direct;
  // Long follow-up edges often skip a whole column. Find a clear horizontal
  // lane close to the middle of the link, keeping the end ports horizontal.
  const between = cards.filter((box) => box.left > x1 && box.right < x2);
  const hits = between.some((box) =>
    box.bottom + gap > Math.min(y1, y2) && box.top - gap < Math.max(y1, y2));
  if (!hits) return direct;
  const center = (y1 + y2) / 2;
  const lanes = between.flatMap((box) => [box.top - gap, box.bottom + gap]);
  const near = lanes.filter((y) => between.every((box) => y <= box.top - gap || y >= box.bottom + gap))
    .sort((a, b) => Math.abs(center - a) - Math.abs(center - b))[0];
  if (near == null) return direct;
  const a = x1 + Math.min(3 * gap, Math.min(...between.map((box) => box.left - x1)) * 0.85);
  const b = x2 - Math.min(3 * gap, Math.min(...between.map((box) => x2 - box.right)) * 0.85);
  return `M${x1},${y1} C${a},${y1} ${x1},${near} ${a},${near} H${b} C${x2},${near} ${b},${y2} ${x2},${y2}`;
}
