import {
  buildHeightField,
  buildScreenHeightGrid,
  generateContourPaths,
  planContourLevels,
  sampleHeightFieldBilinear,
  smoothHeightField,
  type ContourPath,
} from './contourGeometry';
import type { ContourWorkerRequest, ContourWorkerResponse } from './contourProtocol';

interface WorkerScope {
  onmessage: ((event: MessageEvent<ContourWorkerRequest>) => void) | null;
  postMessage: (message: ContourWorkerResponse) => void;
}

const scope = self as unknown as WorkerScope;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function contourColor(level: number): string {
  const tone = clamp(level / 3200, 0, 1);
  const green = Math.round(248 - tone * 48);
  const blue = Math.round(235 - tone * 70);
  return `rgba(255, ${green}, ${blue}, 0.82)`;
}

function buildPath2D(path: ContourPath): Path2D {
  const result = new Path2D();
  for (let index = 0; index < path.segments.length; index += 4) {
    result.moveTo(path.segments[index], path.segments[index + 1]);
    result.lineTo(path.segments[index + 2], path.segments[index + 3]);
  }
  return result;
}

function tangentAngle(
  heights: Float32Array,
  width: number,
  height: number,
  x: number,
  y: number,
): number {
  const px = clamp(Math.round(x), 1, width - 2);
  const py = clamp(Math.round(y), 1, height - 2);
  const left = sampleHeightFieldBilinear(heights, width, height, px - 1, py);
  const right = sampleHeightFieldBilinear(heights, width, height, px + 1, py);
  const top = sampleHeightFieldBilinear(heights, width, height, px, py - 1);
  const bottom = sampleHeightFieldBilinear(heights, width, height, px, py + 1);
  if (!Number.isFinite(left) || !Number.isFinite(right) || !Number.isFinite(top) || !Number.isFinite(bottom)) {
    return 0;
  }

  const gradientX = (right - left) / 2;
  const gradientY = (bottom - top) / 2;
  if (Math.abs(gradientX) < 1e-6 && Math.abs(gradientY) < 1e-6) return 0;

  let rotation = Math.atan2(gradientX, -gradientY);
  if (rotation > Math.PI / 2) rotation -= Math.PI;
  else if (rotation < -Math.PI / 2) rotation += Math.PI;
  return rotation;
}

interface LabelCandidate {
  x: number;
  y: number;
  rotation: number;
  level: number;
  text: string;
}

function collectLabelCandidates(
  paths: ContourPath[],
  heights: Float32Array,
  width: number,
  height: number,
): LabelCandidate[] {
  const candidates: LabelCandidate[] = [];
  for (const path of paths) {
    if (!path.isMajor || path.level <= 0) continue;
    const segmentCount = path.segments.length / 4;
    if (segmentCount < 1) continue;
    for (const fraction of [0.25, 0.5, 0.75]) {
      const segment = Math.min(segmentCount - 1, Math.max(0, Math.floor(segmentCount * fraction)));
      const offset = segment * 4;
      const x = (path.segments[offset] + path.segments[offset + 2]) / 2;
      const y = (path.segments[offset + 1] + path.segments[offset + 3]) / 2;
      candidates.push({
        x,
        y,
        rotation: tangentAngle(heights, width, height, x, y),
        level: path.level,
        text: `${Math.round(path.level)}m`,
      });
    }
  }
  return candidates;
}

function drawLabels(
  context: OffscreenCanvasRenderingContext2D,
  candidates: LabelCandidate[],
  cssWidth: number,
  cssHeight: number,
): void {
  const centerX = cssWidth / 2;
  const centerY = cssHeight / 2;
  const placed: Array<{ x: number; y: number }> = [];
  const labeledLevels = new Set<number>();
  const minDistance = 360;
  const edgePadding = 48;

  const sorted = [...candidates].sort(
    (a, b) => Math.hypot(a.x - centerX, a.y - centerY) - Math.hypot(b.x - centerX, b.y - centerY),
  );

  context.save();
  context.font = '600 11px ui-sans-serif, system-ui, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.lineWidth = 2;
  context.strokeStyle = 'rgba(15, 23, 42, 0.9)';
  context.fillStyle = 'rgba(255, 251, 235, 0.98)';

  for (const candidate of sorted) {
    if (labeledLevels.has(candidate.level)) continue;
    if (
      candidate.x < edgePadding ||
      candidate.y < edgePadding ||
      candidate.x > cssWidth - edgePadding ||
      candidate.y > cssHeight - edgePadding
    ) {
      continue;
    }
    if (placed.some((point) => Math.hypot(point.x - candidate.x, point.y - candidate.y) < minDistance)) {
      continue;
    }

    context.save();
    context.translate(candidate.x, candidate.y);
    context.rotate(candidate.rotation);
    context.strokeText(candidate.text, 0, 0);
    context.fillText(candidate.text, 0, 0);
    context.restore();

    placed.push({ x: candidate.x, y: candidate.y });
    labeledLevels.add(candidate.level);
  }

  context.restore();
}

async function render(request: ContourWorkerRequest): Promise<ContourWorkerResponse> {
  const heightField = buildHeightField(
    request.imageData,
    request.imageWidth,
    request.imageHeight,
  );
  const screenHeights = smoothHeightField(
    buildScreenHeightGrid(
      heightField,
      request.imageWidth,
      request.imageHeight,
      request.originX,
      request.originY,
      request.scale,
      request.cssWidth,
      request.cssHeight,
    ),
    request.cssWidth,
    request.cssHeight,
    request.mapZoom <= 13 ? 2 : 1,
  );
  const plan = planContourLevels(
    screenHeights,
    request.cssWidth,
    request.cssHeight,
    request.baseInterval,
    request.previousInterval,
  );
  const paths = generateContourPaths(
    screenHeights,
    request.cssWidth,
    request.cssHeight,
    plan,
  );
  const built = paths.map((path) => ({ path, geometry: buildPath2D(path) }));

  const pixelWidth = Math.max(1, Math.round(request.cssWidth * request.dpr));
  const pixelHeight = Math.max(1, Math.round(request.cssHeight * request.dpr));
  const canvas = new OffscreenCanvas(pixelWidth, pixelHeight);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('OffscreenCanvas 2D context unavailable');

  context.setTransform(request.dpr, 0, 0, request.dpr, 0, 0);
  context.clearRect(0, 0, request.cssWidth, request.cssHeight);
  context.lineCap = 'round';
  context.lineJoin = 'round';

  for (const { path, geometry } of built) {
    context.save();
    context.strokeStyle = 'rgba(15, 23, 42, 0.62)';
    context.lineWidth = path.isMajor ? 3 : 2.2;
    context.stroke(geometry);
    context.restore();
  }

  for (const { path, geometry } of built) {
    context.save();
    context.strokeStyle = path.isMajor ? '#FBBF24' : contourColor(path.level);
    context.lineWidth = path.isMajor ? 1.8 : 1.1;
    context.stroke(geometry);
    context.restore();
  }

  drawLabels(
    context,
    collectLabelCandidates(paths, screenHeights, request.cssWidth, request.cssHeight),
    request.cssWidth,
    request.cssHeight,
  );

  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return {
    type: 'rendered',
    id: request.id,
    blob,
    interval: plan.interval,
    majorInterval: plan.majorInterval,
    minHeight: plan.minHeight,
    maxHeight: plan.maxHeight,
  };
}

scope.onmessage = (event: MessageEvent<ContourWorkerRequest>) => {
  const request = event.data;
  if (request.type !== 'render') return;
  void render(request)
    .then((response) => scope.postMessage(response))
    .catch((error: unknown) => {
      scope.postMessage({
        type: 'error',
        id: request.id,
        message: error instanceof Error ? error.message : String(error),
      });
    });
};
