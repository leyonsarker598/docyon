import type { Stem3DKind, Object3DAnnotation } from "@/types/annotations";

export const STEM_3D_OPTIONS: ReadonlyArray<{
  value: Stem3DKind;
  label: string;
  topic: string;
}> = [
  { value: "cube", label: "Cube", topic: "Geometry" },
  { value: "cuboid", label: "Cuboid", topic: "Volume" },
  { value: "sphere", label: "Sphere", topic: "Astronomy" },
  { value: "cylinder", label: "Cylinder", topic: "Mechanics" },
  { value: "cone", label: "Cone", topic: "Conics" },
  { value: "pyramid", label: "Pyramid", topic: "Geometry" },
  { value: "prism", label: "Tri. Prism", topic: "Optics" },
  { value: "octahedron", label: "Octahedron", topic: "Chemistry" },
  { value: "torus", label: "Torus", topic: "Topology" },
  { value: "axes", label: "XYZ Axes", topic: "Vectors" },
];

type Vec3 = [number, number, number];

interface Face {
  indices: number[];
}

interface Mesh3D {
  vertices: Vec3[];
  faces: Face[];
}

function rotatePoint(
  [x, y, z]: Vec3,
  rxDeg: number,
  ryDeg: number,
  rzDeg: number
): Vec3 {
  const rx = (rxDeg * Math.PI) / 180;
  const ry = (ryDeg * Math.PI) / 180;
  const rz = (rzDeg * Math.PI) / 180;

  // Rotate around X
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const y1 = y * cx - z * sx;
  const z1 = y * sx + z * cx;
  const x1 = x;

  // Rotate around Y
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const x2 = x1 * cy + z1 * sy;
  const z2 = -x1 * sy + z1 * cy;
  const y2 = y1;

  // Rotate around Z
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  return [x2 * cz - y2 * sz, x2 * sz + y2 * cz, z2];
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  const n = parseInt(clean.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [15, 118, 110];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function shadeHex(hex: string, factor: number, alpha = 0.85): string {
  const [r, g, b] = hexToRgb(hex);
  const mix = (c: number) => {
    if (factor >= 1) return Math.round(Math.min(255, c + (255 - c) * (factor - 1)));
    return Math.round(Math.max(0, c * factor));
  };
  return `rgba(${mix(r)}, ${mix(g)}, ${mix(b)}, ${alpha})`;
}

function buildBoxMesh(hx: number, hy: number, hz: number): Mesh3D {
  const vertices: Vec3[] = [
    [-hx, -hy, -hz],
    [hx, -hy, -hz],
    [hx, hy, -hz],
    [-hx, hy, -hz],
    [-hx, -hy, hz],
    [hx, -hy, hz],
    [hx, hy, hz],
    [-hx, hy, hz],
  ];
  const faces: Face[] = [
    { indices: [0, 3, 2, 1] }, // back
    { indices: [4, 5, 6, 7] }, // front
    { indices: [0, 1, 5, 4] }, // top
    { indices: [3, 7, 6, 2] }, // bottom
    { indices: [0, 4, 7, 3] }, // left
    { indices: [1, 2, 6, 5] }, // right
  ];
  return { vertices, faces };
}

function buildCylinderMesh(r: number, h: number, segs = 28): Mesh3D {
  const vertices: Vec3[] = [];
  const faces: Face[] = [];
  const hy = h / 2;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    vertices.push([Math.cos(a) * r, -hy, Math.sin(a) * r]);
  }
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    vertices.push([Math.cos(a) * r, hy, Math.sin(a) * r]);
  }
  for (let i = 0; i < segs; i++) {
    const next = (i + 1) % segs;
    faces.push({ indices: [i, next, segs + next, segs + i] });
  }
  faces.push({ indices: Array.from({ length: segs }, (_, i) => i).reverse() });
  faces.push({ indices: Array.from({ length: segs }, (_, i) => segs + i) });
  return { vertices, faces };
}

function buildConeMesh(r: number, h: number, segs = 28): Mesh3D {
  const vertices: Vec3[] = [[0, -h / 2, 0]]; // apex
  const faces: Face[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    vertices.push([Math.cos(a) * r, h / 2, Math.sin(a) * r]);
  }
  for (let i = 0; i < segs; i++) {
    const next = ((i + 1) % segs) + 1;
    faces.push({ indices: [0, i + 1, next] });
  }
  faces.push({ indices: Array.from({ length: segs }, (_, i) => i + 1).reverse() });
  return { vertices, faces };
}

function buildPyramidMesh(): Mesh3D {
  const s = 0.78;
  const h = 0.85;
  return {
    vertices: [
      [0, -h, 0],
      [-s, h * 0.75, -s],
      [s, h * 0.75, -s],
      [s, h * 0.75, s],
      [-s, h * 0.75, s],
    ],
    faces: [
      { indices: [0, 1, 2] },
      { indices: [0, 2, 3] },
      { indices: [0, 3, 4] },
      { indices: [0, 4, 1] },
      { indices: [1, 4, 3, 2] },
    ],
  };
}

function buildTriPrismMesh(): Mesh3D {
  const r = 0.78;
  const hz = 0.85;
  const tri = (z: number): Vec3[] => [
    [0, -r, z],
    [-r * 0.92, r * 0.62, z],
    [r * 0.92, r * 0.62, z],
  ];
  return {
    vertices: [...tri(-hz), ...tri(hz)],
    faces: [
      { indices: [0, 2, 1] },
      { indices: [3, 4, 5] },
      { indices: [0, 1, 4, 3] },
      { indices: [1, 2, 5, 4] },
      { indices: [2, 0, 3, 5] },
    ],
  };
}

function buildOctahedronMesh(): Mesh3D {
  const s = 0.92;
  return {
    vertices: [
      [0, -s, 0],
      [s, 0, 0],
      [0, 0, s],
      [-s, 0, 0],
      [0, 0, -s],
      [0, s, 0],
    ],
    faces: [
      { indices: [0, 2, 1] },
      { indices: [0, 3, 2] },
      { indices: [0, 4, 3] },
      { indices: [0, 1, 4] },
      { indices: [5, 1, 2] },
      { indices: [5, 2, 3] },
      { indices: [5, 3, 4] },
      { indices: [5, 4, 1] },
    ],
  };
}

function buildTorusMesh(R = 0.62, r = 0.26, uSegs = 22, vSegs = 12): Mesh3D {
  const vertices: Vec3[] = [];
  const faces: Face[] = [];
  for (let u = 0; u < uSegs; u++) {
    const theta = (u / uSegs) * Math.PI * 2;
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    for (let v = 0; v < vSegs; v++) {
      const phi = (v / vSegs) * Math.PI * 2;
      const cp = Math.cos(phi);
      const sp = Math.sin(phi);
      vertices.push([(R + r * cp) * ct, r * sp, (R + r * cp) * st]);
    }
  }
  for (let u = 0; u < uSegs; u++) {
    const un = (u + 1) % uSegs;
    for (let v = 0; v < vSegs; v++) {
      const vn = (v + 1) % vSegs;
      faces.push({
        indices: [u * vSegs + v, un * vSegs + v, un * vSegs + vn, u * vSegs + vn],
      });
    }
  }
  return { vertices, faces };
}

function getMesh(shape: Stem3DKind): Mesh3D | null {
  switch (shape) {
    case "cube":
      return buildBoxMesh(0.68, 0.68, 0.68);
    case "cuboid":
      return buildBoxMesh(0.9, 0.48, 0.56);
    case "cylinder":
      return buildCylinderMesh(0.56, 1.25);
    case "cone":
      return buildConeMesh(0.62, 1.35);
    case "pyramid":
      return buildPyramidMesh();
    case "prism":
      return buildTriPrismMesh();
    case "octahedron":
      return buildOctahedronMesh();
    case "torus":
      return buildTorusMesh();
    default:
      return null;
  }
}

function project(
  p: Vec3,
  cx: number,
  cy: number,
  scale: number,
  fov = 3.8
): [number, number] {
  const dist = fov / (fov + p[2]);
  return [cx + p[0] * scale * dist, cy + p[1] * scale * dist];
}

function drawAxes3D(
  ctx: CanvasRenderingContext2D,
  ann: Object3DAnnotation,
  cx: number,
  cy: number,
  scale: number,
  strokeBase: number
) {
  const axisLen = 0.88;
  const axes: Array<{ end: Vec3; label: string; color: string }> = [
    { end: [axisLen, 0, 0], label: "X", color: "#dc2626" },
    { end: [0, -axisLen, 0], label: "Y", color: "#16a34a" },
    { end: [0, 0, axisLen], label: "Z", color: "#2563eb" },
  ];
  const origin = project(rotatePoint([0, 0, 0], ann.rotX, ann.rotY, ann.rotZ), cx, cy, scale);

  ctx.save();
  ctx.lineWidth = Math.max(1.5, strokeBase * 1.4);
  ctx.lineCap = "round";

  for (const axis of axes) {
    const negRot = rotatePoint([-axis.end[0] * 0.65, -axis.end[1] * 0.65, -axis.end[2] * 0.65], ann.rotX, ann.rotY, ann.rotZ);
    const posRot = rotatePoint(axis.end, ann.rotX, ann.rotY, ann.rotZ);
    const negP = project(negRot, cx, cy, scale);
    const posP = project(posRot, cx, cy, scale);

    // Dashed negative axis
    ctx.strokeStyle = axis.color;
    ctx.globalAlpha = 0.35;
    ctx.setLineDash([strokeBase * 2.5, strokeBase * 2]);
    ctx.beginPath();
    ctx.moveTo(origin[0], origin[1]);
    ctx.lineTo(negP[0], negP[1]);
    ctx.stroke();

    // Solid positive axis
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.moveTo(origin[0], origin[1]);
    ctx.lineTo(posP[0], posP[1]);
    ctx.stroke();

    // Arrowhead
    const angle = Math.atan2(posP[1] - origin[1], posP[0] - origin[0]);
    const head = Math.max(7, strokeBase * 4.5);
    ctx.fillStyle = axis.color;
    ctx.beginPath();
    ctx.moveTo(posP[0], posP[1]);
    ctx.lineTo(
      posP[0] - head * Math.cos(angle - Math.PI / 6),
      posP[1] - head * Math.sin(angle - Math.PI / 6)
    );
    ctx.lineTo(
      posP[0] - head * Math.cos(angle + Math.PI / 6),
      posP[1] - head * Math.sin(angle + Math.PI / 6)
    );
    ctx.closePath();
    ctx.fill();

    // Label
    const labelP = project(
      rotatePoint([axis.end[0] * 1.18, axis.end[1] * 1.18, axis.end[2] * 1.18], ann.rotX, ann.rotY, ann.rotZ),
      cx,
      cy,
      scale
    );
    ctx.font = `700 ${Math.max(11, scale * 0.19)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(axis.label, labelP[0], labelP[1]);
  }

  // Origin dot
  ctx.fillStyle = "#18181b";
  ctx.beginPath();
  ctx.arc(origin[0], origin[1], Math.max(2.5, strokeBase * 1.8), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSphere3D(
  ctx: CanvasRenderingContext2D,
  ann: Object3DAnnotation,
  cx: number,
  cy: number,
  scale: number,
  strokeBase: number
) {
  const r = scale * 0.82;
  const baseColor = ann.color || "#0f766e";

  ctx.save();
  // Shaded body (skipped in pure wireframe mode)
  if (!ann.wireframe) {
    const grad = ctx.createRadialGradient(
      cx - r * 0.34,
      cy - r * 0.34,
      r * 0.08,
      cx,
      cy,
      r
    );
    grad.addColorStop(0, shadeHex(baseColor, 1.72, 0.96));
    grad.addColorStop(0.55, shadeHex(baseColor, 1.0, 0.88));
    grad.addColorStop(1, shadeHex(baseColor, 0.42, 0.92));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Outline circle
  ctx.strokeStyle = shadeHex(baseColor, 0.55, 0.92);
  ctx.lineWidth = Math.max(1.2, strokeBase * 1.1);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  // Latitude & longitude wireframe curves
  const rings = 3;
  const drawCurve = (pts3d: Vec3[]) => {
    const transformed = pts3d.map((p) => rotatePoint(p, ann.rotX, ann.rotY, ann.rotZ));
    for (let i = 0; i < transformed.length - 1; i++) {
      const p0 = transformed[i];
      const p1 = transformed[i + 1];
      const isBack = (p0[2] + p1[2]) / 2 > 0;
      if (isBack && !ann.wireframe && !ann.showHiddenEdges) continue;
      const a = project(p0, cx, cy, scale);
      const b = project(p1, cx, cy, scale);
      ctx.beginPath();
      if (isBack) {
        ctx.setLineDash([strokeBase * 2.2, strokeBase * 2.2]);
        ctx.strokeStyle = shadeHex(baseColor, 0.55, 0.35);
      } else {
        ctx.setLineDash([]);
        ctx.strokeStyle = ann.wireframe
          ? shadeHex(baseColor, 0.65, 0.85)
          : "rgba(255,255,255,0.52)";
      }
      ctx.lineWidth = Math.max(0.8, strokeBase * 0.75);
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
  };

  const steps = 40;
  for (let ri = -1; ri <= 1; ri++) {
    const lat = (ri * Math.PI) / 6;
    const rad = Math.cos(lat) * 0.82;
    const y = Math.sin(lat) * 0.82;
    const pts: Vec3[] = [];
    for (let s = 0; s <= steps; s++) {
      const ang = (s / steps) * Math.PI * 2;
      pts.push([Math.cos(ang) * rad, y, Math.sin(ang) * rad]);
    }
    drawCurve(pts);
  }
  for (let mi = 0; mi < rings; mi++) {
    const lon = (mi * Math.PI) / rings;
    const pts: Vec3[] = [];
    for (let s = 0; s <= steps; s++) {
      const ang = (s / steps) * Math.PI * 2;
      pts.push([
        Math.sin(ang) * Math.cos(lon) * 0.82,
        Math.cos(ang) * 0.82,
        Math.sin(ang) * Math.sin(lon) * 0.82,
      ]);
    }
    drawCurve(pts);
  }

  ctx.restore();
}

/**
 * Renders a procedural 3D STEM object onto a 2D canvas context with perspective,
 * painter's-algorithm face sorting, directional shading, and optional wireframe / hidden edges.
 */
export function drawStem3DObject(
  ctx: CanvasRenderingContext2D,
  ann: Object3DAnnotation,
  canvasW: number,
  canvasH: number,
  scaleFactor = 1
) {
  const x = ann.position.x * canvasW;
  const y = ann.position.y * canvasH;
  const w = Math.max(16, ann.width * canvasW);
  const h = Math.max(16, ann.height * canvasH);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const scale = Math.min(w, h) * 0.45;
  const strokeBase = Math.max(0.8, 1.15 * scaleFactor);

  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, ann.opacity ?? 1));

  if (ann.shape === "axes") {
    drawAxes3D(ctx, ann, cx, cy, scale, strokeBase);
    ctx.restore();
    return;
  }

  if (ann.shape === "sphere") {
    drawSphere3D(ctx, ann, cx, cy, scale, strokeBase);
    ctx.restore();
    return;
  }

  const mesh = getMesh(ann.shape);
  if (!mesh) {
    ctx.restore();
    return;
  }

  const baseColor = ann.color || "#0f766e";
  const lightDir = normalize([-0.55, -0.7, -0.8]);

  const rotated = mesh.vertices.map((v) =>
    rotatePoint(v, ann.rotX, ann.rotY, ann.rotZ)
  );
  const projected = rotated.map((v) => project(v, cx, cy, scale));

  // Optional crisp hidden/back edges pass for geometric teaching clarity
  const smoothShape = ann.shape === "cylinder" || ann.shape === "cone" || ann.shape === "torus";
  const showBackEdges =
    !ann.wireframe && ann.showHiddenEdges && !smoothShape;

  const faceEntries = mesh.faces.map((face) => {
    const pts = face.indices.map((idx) => rotated[idx]);
    const avgZ = pts.reduce((acc, p) => acc + p[2], 0) / pts.length;
    const e1 = sub(pts[1], pts[0]);
    const e2 = sub(pts[2], pts[0]);
    const normal = normalize(cross(e1, e2));
    const facing = normal[2];
    const lit = Math.abs(dot(normal, lightDir));
    return { face, avgZ, facing, lit };
  });

  // Sort back-to-front (higher z = further away in our camera convention)
  faceEntries.sort((a, b) => b.avgZ - a.avgZ);

  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  for (const { face, lit } of faceEntries) {
    const first = projected[face.indices[0]];
    ctx.beginPath();
    ctx.moveTo(first[0], first[1]);
    for (let i = 1; i < face.indices.length; i++) {
      const pt = projected[face.indices[i]];
      ctx.lineTo(pt[0], pt[1]);
    }
    ctx.closePath();

    if (ann.wireframe) {
      ctx.fillStyle = shadeHex(baseColor, 1.45, 0.08);
      ctx.fill();
      ctx.strokeStyle = shadeHex(baseColor, 0.72, 0.86);
      ctx.lineWidth = Math.max(0.8, strokeBase * (smoothShape ? 0.65 : 1.1));
      ctx.stroke();
    } else {
      const shadeFactor = 0.55 + lit * 0.72;
      ctx.fillStyle = shadeHex(baseColor, shadeFactor, 0.9);
      ctx.fill();
      ctx.strokeStyle = smoothShape
        ? shadeHex(baseColor, shadeFactor * 0.92, 0.42)
        : shadeHex(baseColor, 0.38, 0.78);
      ctx.lineWidth = Math.max(0.7, strokeBase * (smoothShape ? 0.5 : 1.15));
      ctx.stroke();
    }
  }

  if (showBackEdges) {
    ctx.save();
    ctx.setLineDash([strokeBase * 2.5, strokeBase * 2.5]);
    ctx.strokeStyle = "rgba(24, 24, 27, 0.32)";
    ctx.lineWidth = Math.max(0.7, strokeBase * 0.85);
    const drawn = new Set<string>();
    for (const { face } of faceEntries) {
      for (let i = 0; i < face.indices.length; i++) {
        const a = face.indices[i];
        const b = face.indices[(i + 1) % face.indices.length];
        const key = a < b ? `${a}-${b}` : `${b}-${a}`;
        if (drawn.has(key)) continue;
        drawn.add(key);
        const pa = projected[a];
        const pb = projected[b];
        ctx.beginPath();
        ctx.moveTo(pa[0], pa[1]);
        ctx.lineTo(pb[0], pb[1]);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  ctx.restore();
}
