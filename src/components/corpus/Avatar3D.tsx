import { useEffect, useRef, useState } from "react";
import type * as T from "three";

// Avatar 3D estilo anime, hecho con Three.js en código (no carga modelos externos).
// Sombreado de caricatura (tonos planos) con contorno negro. Se muestra de la cadera hacia
// arriba: ninguna zona de METADATOS está debajo de la cadera.
// Las zonas no son puntos: al pasar el mouse se ilumina la zona completa y una tarjeta dice su nombre.

export type Marca = "dom" | "base" | "ambas";

type Props = {
  /** Zona elegida para buscar (brilla en naranja). */
  seleccion?: string | null | undefined;
  /** Zonas de una seña: mano principal (naranja), de apoyo (azul) o ambas. */
  marcas?: Record<string, Marca> | undefined;
  /** Zonas que existen en los datos. */
  disponibles?: string[] | undefined;
  onSelect?: ((zona: string) => void) | undefined;
  /** Configuración manual (B-P, A, 5, L…) que el avatar forma con la mano principal. */
  forma?: string | null | undefined;
  className?: string;
};

// ---- Configuraciones manuales: flexión de cada dedo (0 = estirado, 1 = cerrado) ----
// Un número dobla las 3 falanges por igual; un arreglo da [nudillo, medio, punta].
type Flexion = number | [number, number, number];
type FormaMano = {
  /** índice, medio, anular, meñique */
  d: [Flexion, Flexion, Flexion, Flexion];
  /** separación entre dedos */
  sep?: number;
  /** pulgar: abierto hacia fuera, cruzado sobre la palma, doblado */
  p: [number, number, number];
  /** giro de la muñeca para verla de perfil (C, O) */
  giro?: number;
};
const PUÑO: Flexion = 1;
const FORMAS: Record<string, FormaMano> = {
  reposo: { d: [0.18, 0.22, 0.26, 0.3], sep: 0.1, p: [0.35, 0.15, 0.15] },
  "B-P": { d: [0, 0, 0, 0], sep: 0, p: [0.05, 0.3, 0.05] },
  "5": { d: [0, 0, 0, 0], sep: 1, p: [1, 0, 0] },
  A: { d: [PUÑO, PUÑO, PUÑO, PUÑO], p: [0, 0.05, 0] },
  S: { d: [PUÑO, PUÑO, PUÑO, PUÑO], p: [-0.1, 0.95, 0.45] },
  E: {
    d: [
      [0.35, 1.05, 1],
      [0.35, 1.05, 1],
      [0.35, 1.05, 1],
      [0.35, 1.05, 1],
    ],
    p: [-0.2, 0.9, 0.5],
  },
  M: { d: [[0.75, 0.9, 0.4], [0.75, 0.9, 0.4], [0.75, 0.9, 0.4], PUÑO], p: [-0.25, 0.85, 0.2] },
  N: { d: [[0.75, 0.9, 0.4], [0.75, 0.9, 0.4], PUÑO, PUÑO], p: [-0.25, 0.85, 0.2] },
  L: { d: [0, PUÑO, PUÑO, PUÑO], p: [1.1, 0, 0] },
  "1": { d: [0, PUÑO, PUÑO, PUÑO], p: [-0.05, 0.85, 0.35] },
  "1-I": { d: [0, PUÑO, PUÑO, 0], sep: 0.4, p: [-0.05, 0.85, 0.35] },
  D: { d: [0, 0.62, 0.66, 0.7], p: [0.1, 0.95, 0.35] },
  P: { d: [0, [0.2, 0, 0], PUÑO, PUÑO], sep: 0.5, p: [0.3, 0.6, 0.1] },
  Q: { d: [[0.3, 0.5, 0.2], PUÑO, PUÑO, PUÑO], p: [0.45, 0.6, 0.15] },
  C: {
    d: [
      [0.35, 0.45, 0.35],
      [0.35, 0.45, 0.35],
      [0.35, 0.45, 0.35],
      [0.35, 0.45, 0.35],
    ],
    p: [0.45, 0.6, 0.25],
    giro: -1.55,
  },
  O: {
    d: [
      [0.75, 0.95, 0.75],
      [0.75, 0.95, 0.75],
      [0.8, 0.95, 0.75],
      [0.85, 0.95, 0.75],
    ],
    p: [0.35, 0.85, 0.15],
    giro: -1.55,
  },
  F: { d: [[0.55, 0.7, 0.5], 0, 0, 0], sep: 0.7, p: [0.15, 1, 0.4] },
  "2": { d: [0, 0, PUÑO, PUÑO], sep: 1, p: [-0.05, 0.85, 0.35] },
  U: { d: [0, 0, PUÑO, PUÑO], sep: 0, p: [-0.05, 0.85, 0.35] },
  H: { d: [0, 0, PUÑO, PUÑO], sep: 0, p: [-0.05, 0.85, 0.35] },
  R: { d: [0, 0, PUÑO, PUÑO], sep: -0.6, p: [-0.05, 0.85, 0.35] },
  "3": { d: [0, 0, PUÑO, PUÑO], sep: 1, p: [1, 0, 0] },
  "4": { d: [0, 0, 0, 0], sep: 0.7, p: [-0.1, 1, 0.3] },
  "8": { d: [0, [0.75, 0.2, 0.1], 0, 0], sep: 0.7, p: [0.2, 0.9, 0.3] },
  Y: { d: [PUÑO, PUÑO, PUÑO, 0], sep: 0.6, p: [1.1, 0, 0] },
  I: { d: [PUÑO, PUÑO, PUÑO, 0], sep: 0.4, p: [-0.05, 0.85, 0.35] },
};
/** Busca la forma por familia: "B-P.12" → "B-P", "O.5" → "O". */
const formaDe = (c: string | null | undefined): FormaMano | null => {
  if (!c) return null;
  return FORMAS[c] ?? FORMAS[c.replace(/\.\d+$/, "")] ?? null;
};

type V3 = [number, number, number];
// La cabeza se modela a escala 1 y se reduce con CABEZA_K; sus zonas se escriben en
// coordenadas de la cabeza y se llevan al cuerpo con enCabeza().
const CABEZA_Y = 4.12;
const CABEZA_K = 0.68;
const enCabeza = (n: string, c: V3, r: V3): [string, V3, V3] => [
  n,
  [c[0] * CABEZA_K, CABEZA_Y + c[1] * CABEZA_K, c[2] * CABEZA_K],
  [r[0] * CABEZA_K, r[1] * CABEZA_K, r[2] * CABEZA_K],
];
const directo = (n: string, c: V3, r: V3): [string, V3, V3] => [n, c, r];
const lados = (n: string, c: V3, r: V3, f = enCabeza): [string, V3, V3][] => [
  f(n, c, r),
  f(n, [-c[0], c[1], c[2]], r),
];
// Cada zona es un elipsoide [centro, radios] (y hacia arriba, z al frente).
const ZONAS: [string, V3, V3][] = [
  enCabeza("Cabeza", [0, 0.44, -0.06], [0.54, 0.2, 0.54]),
  enCabeza("Frente", [0, 0.24, 0.42], [0.28, 0.09, 0.14]),
  ...lados("Ceja", [0.17, 0.15, 0.44], [0.11, 0.04, 0.08]),
  ...lados("Sien", [0.4, 0.1, 0.22], [0.08, 0.1, 0.12]),
  ...lados("Ojo", [0.165, -0.02, 0.44], [0.11, 0.075, 0.08]),
  ...lados("Oreja", [0.455, -0.02, -0.02], [0.07, 0.12, 0.1]),
  enCabeza("Nariz", [0, -0.15, 0.46], [0.05, 0.06, 0.06]),
  ...lados("Mejilla", [0.25, -0.17, 0.37], [0.1, 0.08, 0.09]),
  enCabeza("Boca", [0, -0.29, 0.41], [0.09, 0.045, 0.06]),
  enCabeza("Barbilla", [0, -0.45, 0.3], [0.13, 0.07, 0.1]),
  enCabeza("Cara", [0, -0.12, 0.38], [0.42, 0.42, 0.16]),
  directo("Cuello", [0, 3.66, 0.03], [0.09, 0.09, 0.11]),
  ...lados("Hombro", [0.41, 3.48, 0], [0.12, 0.1, 0.13], directo),
  directo("Pecho", [0, 3.26, 0.17], [0.31, 0.15, 0.11]),
  directo("Plexo", [0, 2.97, 0.17], [0.09, 0.06, 0.07]),
  directo("Abdomen", [0, 2.72, 0.16], [0.19, 0.12, 0.08]),
  directo("Cintura", [0, 2.49, 0.1], [0.34, 0.05, 0.22]),
  ...lados("Cadera", [0.24, 2.33, 0.08], [0.12, 0.09, 0.18], directo),
  directo("Espalda", [0, 3.1, -0.17], [0.34, 0.36, 0.09]),
  ...lados("Brazo", [0.5, 2.85, 0], [0.09, 0.6, 0.1], directo),
  ...lados("Muñeca", [0.55, 2.22, 0.03], [0.05, 0.035, 0.05], directo),
  ...lados("Mano", [0.56, 2.06, 0.035], [0.06, 0.12, 0.06], directo),
];
export const NOMBRES_ZONAS = [...new Set(ZONAS.map((z) => z[0]))];

const MAX_BRILLOS = 16;
const NARANJA = 0x2f7bff; // zona elegida y mano principal: azul fuerte
const AZUL = 0xe5e7eb; // mano de apoyo: blanco/gris
const HOVER = 0xa9c6ff;
const LINEA = 0x1a1420;

// Brillo de zona: se inyecta en los materiales. Cada brillo es un elipsoide con color e intensidad.
const VERT_DECL = "varying vec3 vZona;\nuniform mat4 uCuerpoInv;\n";
const VERT_BODY = "vZona = (uCuerpoInv * modelMatrix * vec4(transformed, 1.0)).xyz;\n";
const FRAG_DECL = `varying vec3 vZona;
uniform int uN;
uniform vec3 uC[${MAX_BRILLOS}];
uniform vec3 uR[${MAX_BRILLOS}];
uniform vec3 uCol[${MAX_BRILLOS}];
uniform float uI[${MAX_BRILLOS}];
`;
// Resplandor tenue: casi no tiñe la superficie; la luz sale del centro de la zona y se
// desvanece suavemente hacia la orilla, con un halo leve en el contorno.
const FRAG_TINTE = `
for (int i = 0; i < ${MAX_BRILLOS}; i++) {
  if (i >= uN) break;
  float d = length((vZona - uC[i]) / uR[i]);
  float suave = 1.0 - smoothstep(0.0, 1.05, d);
  diffuseColor.rgb = mix(diffuseColor.rgb, uCol[i], clamp(suave * 0.18 * uI[i], 0.0, 0.3));
}
`;
const FRAG_RIM = `
float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.4);
totalEmissiveRadiance += vec3(0.55, 0.7, 1.0) * rim * 0.32;
`;
const FRAG_BODY = `
for (int i = 0; i < ${MAX_BRILLOS}; i++) {
  if (i >= uN) break;
  float d = length((vZona - uC[i]) / uR[i]);
  float nucleo = pow(1.0 - smoothstep(0.0, 1.1, d), 2.0);
  float halo = smoothstep(0.6, 0.95, d) * (1.0 - smoothstep(0.95, 1.2, d));
  totalEmissiveRadiance += uCol[i] * (nucleo * 0.45 + halo * 0.18) * uI[i];
}
`;

export function Avatar3D({
  seleccion = null,
  marcas,
  disponibles,
  onSelect,
  forma = null,
  className,
}: Props) {
  const caja = useRef<HTMLDivElement>(null);
  const estado = useRef({ seleccion, marcas, disponibles, onSelect, forma });
  estado.current = { seleccion, marcas, disponibles, onSelect, forma };
  const [hover, setHover] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [cara, setCara] = useState(false);
  const enfoque = useRef(false);
  enfoque.current = cara;

  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    let vivo = true;
    let limpiar = () => {};

    (async () => {
      const THREE = await import("three");
      const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
      if (!vivo) return;

      let renderer: T.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      } catch {
        setError(true);
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      el.appendChild(renderer.domElement);
      renderer.domElement.style.touchAction = "none";

      const escena = new THREE.Scene();
      const camara = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
      camara.position.set(0, 3.15, 6);

      // Luz: un foco cálido desde arriba más luz difusa que suaviza las sombras.
      escena.add(new THREE.AmbientLight(0xe8eeff, 0.6));
      const foco = new THREE.SpotLight(0xfff6ea, 38, 0, 0.6, 1, 2);
      foco.position.set(1.2, 8, 5);
      foco.target.position.set(0, 3, 0);
      escena.add(foco, foco.target);
      const clave = new THREE.DirectionalLight(0xffffff, 0.55);
      clave.position.set(0.6, 1.2, 3);
      escena.add(clave);

      // ---------- Materiales de caricatura (todos llevan el brillo de zona) ----------
      const tonos = new THREE.DataTexture(
        new Uint8Array([
          150, 150, 150, 255, 182, 182, 182, 255, 210, 210, 210, 255, 236, 236, 236, 255, 255, 255,
          255, 255,
        ]),
        5,
        1,
      );
      tonos.minFilter = tonos.magFilter = THREE.NearestFilter;
      tonos.needsUpdate = true;
      const cuerpoInv = new THREE.Matrix4();
      const U = {
        uCuerpoInv: { value: cuerpoInv },
        uN: { value: 0 },
        uC: { value: Array.from({ length: MAX_BRILLOS }, () => new THREE.Vector3()) },
        uR: { value: Array.from({ length: MAX_BRILLOS }, () => new THREE.Vector3(1, 1, 1)) },
        uCol: { value: Array.from({ length: MAX_BRILLOS }, () => new THREE.Color()) },
        uI: { value: new Array<number>(MAX_BRILLOS).fill(0) },
      };
      const materiales: T.Material[] = [];
      const toon = (color: number) => {
        const m = new THREE.MeshToonMaterial({ color, gradientMap: tonos });
        m.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, U);
          sh.vertexShader =
            VERT_DECL +
            sh.vertexShader.replace(
              "#include <begin_vertex>",
              "#include <begin_vertex>\n" + VERT_BODY,
            );
          sh.fragmentShader =
            FRAG_DECL +
            sh.fragmentShader
              .replace("#include <color_fragment>", "#include <color_fragment>\n" + FRAG_TINTE)
              .replace(
                "#include <emissivemap_fragment>",
                "#include <emissivemap_fragment>\n" + FRAG_BODY + FRAG_RIM,
              );
        };
        materiales.push(m);
        return m;
      };
      const piel = toon(0xf6d3bd);
      const pielSombra = toon(0xedc2a8);
      const pelo = toon(0x17171c);
      const playera = toon(0x1552c4);
      const resorte = toon(0x0e3a8c);
      const mezclilla = toon(0x70757e);
      const linea = new THREE.MeshBasicMaterial({ color: LINEA, side: THREE.BackSide });

      const cuerpo = new THREE.Group();
      escena.add(cuerpo);
      const tocables: T.Mesh[] = [];
      // Agrega una pieza con su contorno negro (una copia un poco más grande vista por dentro).
      const pon = (
        g: T.BufferGeometry,
        m: T.Material,
        x = 0,
        y = 0,
        z = 0,
        padre: T.Object3D = cuerpo,
        contorno = 0.02,
      ) => {
        const mesh = new THREE.Mesh(g, m);
        mesh.position.set(x, y, z);
        padre.add(mesh);
        if (contorno > 0) {
          const borde = new THREE.Mesh(g, linea);
          borde.scale.setScalar(1 + contorno);
          mesh.add(borde);
        }
        if (materiales.includes(m)) tocables.push(mesh);
        return mesh;
      };
      const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
      const tramo = (a: T.Vector3, b: T.Vector3, ra: number, rb: number, m: T.Material) => {
        const largo = a.distanceTo(b);
        const t = pon(
          new THREE.CylinderGeometry(rb, ra, largo, 32, 1, true),
          m,
          0,
          0,
          0,
          cuerpo,
          0.06,
        );
        t.position.copy(a).add(b).multiplyScalar(0.5);
        t.quaternion.setFromUnitVectors(v(0, 1, 0), b.clone().sub(a).normalize());
        pon(new THREE.SphereGeometry(ra, 32, 16), m, a.x, a.y, a.z, cuerpo, 0.035);
        pon(new THREE.SphereGeometry(rb, 32, 16), m, b.x, b.y, b.z, cuerpo, 0.035);
        return t;
      };
      const torno = (perfil: [number, number][], m: T.Material, sx: number, sz: number) => {
        const g = new THREE.LatheGeometry(
          perfil.map(([r, y]) => new THREE.Vector2(r, y)),
          64,
        );
        // centrar la pieza para que su contorno crezca alrededor de ella y no hacia arriba
        const ys = perfil.map(([, y]) => y);
        const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
        g.translate(0, -cy, 0);
        const t = pon(g, m, 0, cy, 0, cuerpo, 0);
        t.scale.set(sx, 1, sz);
        return t;
      };
      // Calcomanía dibujada en un canvas (ojos, cejas, nariz y boca)
      const lienzo = (w: number, h: number, dibujar: (c: CanvasRenderingContext2D) => void) => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        dibujar(c.getContext("2d")!);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
        return t;
      };
      const calco = (
        tex: T.Texture,
        w: number,
        h: number,
        x: number,
        y: number,
        z: number,
        padre: T.Object3D,
        ry = 0,
        rz = 0,
      ) => {
        const m = new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
        );
        m.position.set(x, y, z);
        m.rotation.set(0, ry, rz);
        m.renderOrder = 2;
        padre.add(m);
        return m;
      };

      // ---------- Cabeza anime (varón): frente amplia, mandíbula marcada ----------
      const gCabeza = new THREE.SphereGeometry(0.5, 96, 72);
      const pos = gCabeza.attributes["position"] as T.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i),
          y = pos.getY(i),
          z = pos.getZ(i);
        if (y < 0) {
          const t = -y / 0.5;
          x *= 1 - 0.27 * t ** 1.4;
          z *= 1 - 0.15 * t;
          y *= 1.12;
        }
        if (z > 0) z *= 0.92;
        pos.setXYZ(i, x * 0.93, y, z);
      }
      gCabeza.computeVertexNormals();
      const cabeza = new THREE.Group();
      cabeza.position.set(0, CABEZA_Y, 0);
      cabeza.scale.setScalar(CABEZA_K);
      cuerpo.add(cabeza);
      pon(gCabeza, piel, 0, 0, 0, cabeza, 0.025);
      for (const s of [-1, 1]) {
        const oreja = pon(
          new THREE.SphereGeometry(0.075, 24, 16),
          piel,
          0.455 * s,
          -0.02,
          -0.02,
          cabeza,
        );
        oreja.scale.set(0.45, 1.2, 0.8);
      }

      // Ojos de varón: más rectos, delineado superior firme sin pestaña levantada, un brillo
      const ojoTex = (lado: number) =>
        lienzo(256, 256, (c) => {
          c.save();
          if (lado < 0) {
            c.translate(256, 0);
            c.scale(-1, 1);
          }
          const borde = () => {
            c.beginPath();
            c.moveTo(34, 138);
            c.quadraticCurveTo(110, 82, 222, 112);
            c.quadraticCurveTo(200, 186, 128, 190);
            c.quadraticCurveTo(64, 188, 34, 138);
          };
          borde();
          c.fillStyle = "#fffdfa";
          c.fill();
          c.save();
          borde();
          c.clip();
          const gr = c.createLinearGradient(0, 86, 0, 200);
          gr.addColorStop(0, "#24130a");
          gr.addColorStop(0.55, "#5e341a");
          gr.addColorStop(1, "#a86c38");
          c.beginPath();
          c.ellipse(132, 146, 46, 56, 0, 0, Math.PI * 2);
          c.fillStyle = gr;
          c.fill();
          c.beginPath();
          c.ellipse(132, 150, 20, 26, 0, 0, Math.PI * 2);
          c.fillStyle = "#140a04";
          c.fill();
          c.fillStyle = "#ffffff";
          c.beginPath();
          c.ellipse(116, 126, 11, 13, -0.3, 0, Math.PI * 2);
          c.fill();
          c.restore();
          c.lineCap = "round";
          c.lineJoin = "round";
          c.strokeStyle = "#1a1420";
          c.lineWidth = 11;
          c.beginPath();
          c.moveTo(34, 138);
          c.quadraticCurveTo(110, 82, 224, 112);
          c.stroke();
          c.lineWidth = 3.5;
          c.beginPath();
          c.moveTo(96, 189);
          c.quadraticCurveTo(160, 190, 198, 168);
          c.stroke();
          c.restore();
        });
      const ojos: T.Mesh[] = [];
      for (const s of [-1, 1])
        ojos.push(calco(ojoTex(s), 0.25, 0.25, 0.165 * s, -0.02, 0.432, cabeza, 0.32 * s));
      // Cejas gruesas y rectas
      const cejaTex = lienzo(256, 64, (c) => {
        c.strokeStyle = "#1a1420";
        c.lineWidth = 18;
        c.lineCap = "round";
        c.beginPath();
        c.moveTo(26, 42);
        c.quadraticCurveTo(120, 20, 230, 30);
        c.stroke();
      });
      for (const s of [-1, 1]) {
        const ce = calco(cejaTex, 0.23, 0.058, 0.17 * s, 0.155, 0.437, cabeza, 0.3 * s, -0.06 * s);
        if (s < 0) ce.scale.x = -1;
      }
      // Nariz: un trazo; boca: línea casi recta
      calco(
        lienzo(64, 64, (c) => {
          c.strokeStyle = "rgba(160,96,78,.95)";
          c.lineWidth = 6;
          c.lineCap = "round";
          c.beginPath();
          c.moveTo(30, 16);
          c.lineTo(37, 44);
          c.lineTo(28, 46);
          c.stroke();
        }),
        0.05,
        0.05,
        0.005,
        -0.15,
        0.462,
        cabeza,
      );
      calco(
        lienzo(128, 64, (c) => {
          c.strokeStyle = "#7a3b34";
          c.lineWidth = 7;
          c.lineCap = "round";
          c.beginPath();
          c.moveTo(26, 30);
          c.quadraticCurveTo(64, 40, 102, 30);
          c.stroke();
        }),
        0.12,
        0.06,
        0,
        -0.29,
        0.41,
        cabeza,
      );

      // Cabello negro corto en mechones de punta
      const cap = pon(
        new THREE.SphereGeometry(0.535, 64, 40, 0, Math.PI * 2, 0, Math.PI * 0.4),
        pelo,
        0,
        0.07,
        -0.02,
        cabeza,
        0.025,
      );
      cap.scale.set(0.97, 1.02, 1);
      pon(
        new THREE.SphereGeometry(0.535, 64, 40, Math.PI, Math.PI, 0, Math.PI * 0.56),
        pelo,
        0,
        0.04,
        -0.03,
        cabeza,
        0.025,
      );
      const mechon = (
        x: number,
        y: number,
        z: number,
        largo: number,
        ancho: number,
        rz: number,
        rx = 0.35,
      ) => {
        const m = pon(new THREE.ConeGeometry(ancho, largo, 4, 1), pelo, x, y, z, cabeza, 0.04);
        m.rotation.set(Math.PI + rx, 0, rz);
        m.scale.z = 0.45;
        return m;
      };
      mechon(-0.25, 0.32, 0.42, 0.26, 0.1, -0.35);
      mechon(-0.1, 0.33, 0.48, 0.28, 0.11, -0.15);
      mechon(0.05, 0.33, 0.49, 0.27, 0.11, 0.05);
      mechon(0.19, 0.32, 0.45, 0.25, 0.1, 0.3);
      mechon(0.32, 0.28, 0.36, 0.22, 0.09, 0.45);
      mechon(-0.44, 0.12, 0.12, 0.3, 0.09, -0.1, 0.05);
      mechon(0.44, 0.12, 0.12, 0.3, 0.09, 0.1, 0.05);
      // volumen arriba y atrás
      for (const [x, y, z, rz, rx] of [
        [-0.2, 0.52, -0.05, 0.6, -0.4],
        [0.05, 0.58, -0.1, 0.1, -0.6],
        [0.25, 0.5, -0.08, -0.5, -0.4],
        [0, 0.42, -0.38, 0, -1.4],
      ] as const) {
        const m = pon(new THREE.ConeGeometry(0.1, 0.26, 4), pelo, x, y, z, cabeza, 0.04);
        m.rotation.set(rx, 0, rz);
        m.scale.z = 0.5;
      }

      // ---------- Cuerpo de la cadera hacia arriba ----------
      tramo(v(0, 3.55, 0), v(0, 3.86, 0.005), 0.072, 0.066, pielSombra); // cuello
      const torso = torno(
        [
          [0, 2.4],
          [0.27, 2.41],
          [0.272, 2.6],
          [0.272, 2.8],
          [0.288, 3.0],
          [0.315, 3.18],
          [0.335, 3.33],
          [0.345, 3.45],
          [0.315, 3.53],
          [0.2, 3.6],
          [0.09, 3.64],
          [0, 3.65],
        ],
        playera,
        1.22,
        0.62,
      );
      const cuelloPlayera = pon(
        new THREE.TorusGeometry(0.085, 0.016, 12, 48),
        resorte,
        0,
        3.625,
        0.012,
      );
      cuelloPlayera.rotation.x = Math.PI / 2 - 0.25;
      cuelloPlayera.scale.set(1.12, 1, 1);
      const dobladillo = pon(
        new THREE.TorusGeometry(0.272, 0.01, 8, 64),
        resorte,
        0,
        2.41,
        0,
        cuerpo,
        0,
      );
      dobladillo.rotation.x = Math.PI / 2;
      dobladillo.scale.set(1.22, 0.62, 1);
      // Mezclilla: cadera y el inicio de las piernas (la vista termina antes)
      torno(
        [
          [0, 1.9],
          [0.25, 1.9],
          [0.3, 2.28],
          [0.27, 2.47],
          [0, 2.49],
        ],
        mezclilla,
        1.1,
        0.66,
      );
      type Brazo = {
        s: number;
        hombro: T.Group;
        codo: T.Group;
        muneca: T.Group;
        dedos: T.Group[][];
        pulgar: T.Group[];
      };
      const brazos: Brazo[] = [];
      for (const s of [-1, 1]) {
        tramo(v(0.15 * s, 2.24, 0), v(0.14 * s, 1.3, 0.01), 0.15, 0.11, mezclilla);
        // ---- Brazo articulado: hombro → codo → muñeca → mano con dedos de 3 falanges ----
        const hueso = (
          padre: T.Object3D,
          y0: number,
          largo: number,
          ra: number,
          rb: number,
          m: T.Material,
        ) => {
          pon(
            new THREE.CylinderGeometry(ra, rb, largo, 24, 1, true),
            m,
            0,
            y0 - largo / 2,
            0,
            padre,
            0.035,
          );
          pon(new THREE.SphereGeometry(ra, 24, 16), m, 0, y0, 0, padre, 0.035);
          pon(new THREE.SphereGeometry(rb, 24, 16), m, 0, y0 - largo, 0, padre, 0.035);
        };
        const L1 = 0.64;
        const L2 = 0.57;
        const hombro = new THREE.Group();
        hombro.position.set(0.4 * s, 3.45, 0);
        cuerpo.add(hombro);
        hueso(hombro, 0, 0.36, 0.1, 0.088, playera); // manga corta
        hueso(hombro, -0.3, L1 - 0.3, 0.062, 0.054, piel);
        const codo = new THREE.Group();
        codo.position.y = -L1;
        hombro.add(codo);
        hueso(codo, 0, L2, 0.054, 0.042, piel);
        const muneca = new THREE.Group();
        muneca.position.y = -L2;
        codo.add(muneca);
        // Mano: palma (frente = +z) y dedos que nacen de ella, unidos por articulaciones
        const mano = new THREE.Group();
        mano.scale.setScalar(1.2);
        muneca.add(mano);
        const palma = pon(new THREE.SphereGeometry(0.07, 32, 24), piel, 0, -0.085, 0, mano, 0.04);
        palma.scale.set(0.98, 1.08, 0.42);
        const falanges = (
          padre: T.Object3D,
          x: number,
          y: number,
          z: number,
          largos: number[],
          r: number,
        ) => {
          const juntas: T.Group[] = [];
          let actual: T.Object3D = padre;
          largos.forEach((l, n) => {
            const g = new THREE.Group();
            if (n === 0) g.position.set(x, y, z);
            else g.position.y = -largos[n - 1]!;
            actual.add(g);
            pon(new THREE.CapsuleGeometry(r * (1 - n * 0.07), l, 6, 14), piel, 0, -l / 2, 0, g, 0);
            juntas.push(g);
            actual = g;
          });
          return juntas;
        };
        const dedos = [
          [0.039, -0.145, [0.052, 0.034, 0.027]],
          [0.013, -0.15, [0.058, 0.037, 0.028]],
          [-0.013, -0.148, [0.053, 0.035, 0.027]],
          [-0.037, -0.14, [0.041, 0.027, 0.023]],
        ].map(([x, y, l]) =>
          falanges(mano, (x as number) * s, y as number, 0, l as number[], 0.0148),
        );
        const pulgar = falanges(mano, 0.05 * s, -0.04, 0.01, [0.045, 0.036, 0.029], 0.0175);
        brazos.push({ s, hombro, codo, muneca, dedos, pulgar });
      }
      // Poses del brazo como cuaterniones (en el espacio del cuerpo): reposo y "seña".
      const Q = (x: number, y: number, z: number) =>
        new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
      const abajo = v(0, -1, 0);
      const reposo = (s: number) => ({
        hombro: Q(0, 0, s * 0.16),
        codo: Q(-0.12, 0, 0),
        muneca: Q(0, -s * Math.PI * 0.5, 0),
      });
      // Seña: la mano principal sube frente al pecho con la palma hacia quien mira.
      const deSena = (s: number) => {
        const S = v(0.4 * s, 3.45, 0);
        const W = v(0.14 * s, 3.04, 0.5);
        const L1 = 0.64;
        const L2 = 0.57;
        const eje = W.clone().sub(S);
        const d = Math.min(eje.length(), L1 + L2 - 0.01);
        eje.normalize();
        const x = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
        const h = Math.sqrt(Math.max(L1 * L1 - x * x, 0));
        const polo = v(0.12 * s, -1, 0.15);
        polo.addScaledVector(eje, -polo.dot(eje)).normalize();
        const E = S.clone().addScaledVector(eje, x).addScaledVector(polo, h);
        const qH = new THREE.Quaternion().setFromUnitVectors(abajo, E.clone().sub(S).normalize());
        const dirAnte = W.clone().sub(E).normalize().applyQuaternion(qH.clone().invert());
        const qC = new THREE.Quaternion().setFromUnitVectors(abajo, dirAnte);
        // Mano: dedos hacia arriba, palma al frente, un poco girada hacia el centro.
        const padreInv = qH.clone().multiply(qC).invert();
        const muneca = (giro = 0) =>
          padreInv.clone().multiply(Q(-0.12, s * (0.28 + giro), Math.PI));
        return { hombro: qH, codo: qC, muneca: muneca(), munecaCon: muneca };
      };
      const poses = brazos.map((b) => ({ reposo: reposo(b.s), sena: deSena(b.s) }));
      brazos.forEach((b, i) => {
        b.hombro.quaternion.copy(poses[i]!.reposo.hombro);
        b.codo.quaternion.copy(poses[i]!.reposo.codo);
        b.muneca.quaternion.copy(poses[i]!.reposo.muneca);
      });
      const flex = (f: Flexion): [number, number, number] =>
        typeof f === "number" ? [f, f, f] : f;
      const ESPARCE = [0.16, 0.05, -0.06, -0.17];
      const ponForma = (b: Brazo, f: FormaMano, k: number) => {
        b.dedos.forEach((cadena, n) => {
          const c = flex(f.d[n]!);
          const giros = [-1.5 * c[0], -1.6 * c[1], -1.1 * c[2]];
          cadena.forEach((g, j) => {
            g.rotation.x += (giros[j]! - g.rotation.x) * k;
            if (j === 0) g.rotation.z += (ESPARCE[n]! * (f.sep ?? 0.2) * b.s - g.rotation.z) * k;
          });
        });
        const [abre, cruza, dobla] = f.p;
        const [p0, p1, p2] = b.pulgar as [T.Group, T.Group, T.Group];
        const meta0: V3 = [
          -0.25 - cruza * 0.75,
          -b.s * cruza * 0.35,
          b.s * (0.18 + abre * 0.55 - cruza * 0.55),
        ];
        p0.rotation.x += (meta0[0] - p0.rotation.x) * k;
        p0.rotation.y += (meta0[1] - p0.rotation.y) * k;
        p0.rotation.z += (meta0[2] - p0.rotation.z) * k;
        p1.rotation.x += (-dobla * 0.9 - p1.rotation.x) * k;
        p2.rotation.x += (-dobla * 1.1 - p2.rotation.x) * k;
      };
      for (const b of brazos) ponForma(b, FORMAS["reposo"]!, 1);

      // ---------- Controles y selección ----------
      const controles = new OrbitControls(camara, renderer.domElement);
      controles.target.set(0, 3.05, 0);
      controles.enablePan = false;
      controles.enableDamping = true;
      controles.minDistance = 1.6;
      controles.maxDistance = 6.6;
      controles.minPolarAngle = Math.PI * 0.36;
      controles.maxPolarAngle = Math.PI * 0.56;
      controles.update();

      const CUERPO = { target: v(0, 3.05, 0), dist: 6 };
      const CARA = { target: v(0, 4.12, 0), dist: 2.1 };
      let metaPrevia = CUERPO;
      let animando = false;

      const ray = new THREE.Raycaster();
      const puntero = new THREE.Vector2();
      let sobre: string | null = null;
      const zonaEn = (ev: PointerEvent) => {
        const r = renderer.domElement.getBoundingClientRect();
        puntero.set(
          ((ev.clientX - r.left) / r.width) * 2 - 1,
          -((ev.clientY - r.top) / r.height) * 2 + 1,
        );
        ray.setFromCamera(puntero, camara);
        const hit = ray.intersectObjects(tocables, false)[0];
        if (!hit) return null;
        const p = cuerpo.worldToLocal(hit.point.clone());
        let mejor: string | null = null;
        let dMin = 1;
        for (const [n, c, rad] of ZONAS) {
          const d = Math.hypot((p.x - c[0]) / rad[0], (p.y - c[1]) / rad[1], (p.z - c[2]) / rad[2]);
          if (d < dMin) {
            dMin = d;
            mejor = n;
          }
        }
        return mejor;
      };
      const mover = (ev: PointerEvent) => {
        const z = zonaEn(ev);
        if (z !== sobre) {
          sobre = z;
          setHover(z);
          renderer.domElement.style.cursor = z && estado.current.onSelect ? "pointer" : "grab";
        }
      };
      const salir = () => {
        sobre = null;
        setHover(null);
      };
      let inicio = { x: 0, y: 0 };
      const bajar = (ev: PointerEvent) => (inicio = { x: ev.clientX, y: ev.clientY });
      const soltar = (ev: PointerEvent) => {
        if (Math.hypot(ev.clientX - inicio.x, ev.clientY - inicio.y) > 6) return; // fue un giro
        const z = zonaEn(ev);
        if (z) estado.current.onSelect?.(z);
      };
      renderer.domElement.addEventListener("pointermove", mover);
      renderer.domElement.addEventListener("pointerleave", salir);
      renderer.domElement.addEventListener("pointerdown", bajar);
      renderer.domElement.addEventListener("pointerup", soltar);

      const ajustar = () => {
        const w = el.clientWidth,
          h = el.clientHeight;
        renderer.setSize(w, h, false);
        renderer.domElement.style.width = "100%";
        renderer.domElement.style.height = "100%";
        camara.aspect = w / Math.max(h, 1);
        camara.updateProjectionMatrix();
      };
      const ro = new ResizeObserver(ajustar);
      ro.observe(el);
      ajustar();

      // Llena los uniformes de brillo con las zonas que toca iluminar.
      const ponBrillos = (lista: { n: string; color: number; i: number }[]) => {
        let k = 0;
        for (const { n, color, i } of lista) {
          for (const [nombre, c, r] of ZONAS) {
            if (nombre !== n || k >= MAX_BRILLOS) continue;
            U.uC.value[k]!.set(c[0], c[1], c[2]);
            U.uR.value[k]!.set(r[0], r[1], r[2]);
            U.uCol.value[k]!.setHex(color);
            U.uI.value[k] = i;
            k++;
          }
        }
        U.uN.value = k;
      };

      const reloj = new THREE.Clock();
      const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      let cuadro = 0;
      let proximoParpadeo = 2.5;
      const pintar = () => {
        cuadro = requestAnimationFrame(pintar);
        const dt = Math.min(reloj.getDelta(), 0.1);
        const t = reloj.elapsedTime;
        const k = 1 - Math.exp(-dt * 7);
        const { seleccion: sel, marcas: mk } = estado.current;
        const pulso = quieto ? 1 : 0.9 + Math.sin(t * 2.2) * 0.1;
        const lista: { n: string; color: number; i: number }[] = [];
        if (mk) {
          for (const [n, m] of Object.entries(mk)) {
            if (m !== "base") lista.push({ n, color: NARANJA, i: 1.25 * pulso });
            if (m !== "dom") lista.push({ n, color: AZUL, i: 1.25 * pulso });
          }
        }
        if (sel) lista.push({ n: sel, color: NARANJA, i: 1.35 * pulso });
        if (sobre && sobre !== sel && !mk?.[sobre]) lista.push({ n: sobre, color: HOVER, i: 0.75 });
        ponBrillos(lista);

        if (!quieto) {
          // respiración, balanceo suave y parpadeo
          torso.scale.y = 1 + Math.sin(t * 1.6) * 0.006;
          cabeza.rotation.y = Math.sin(t * 0.5) * 0.06;
          cabeza.rotation.x = Math.sin(t * 0.37) * 0.025;
          if (!sobre) cuerpo.rotation.y = Math.sin(t * 0.35) * 0.1;
          const fase = t - proximoParpadeo;
          const cierre = fase > 0 && fase < 0.16 ? Math.sin((fase / 0.16) * Math.PI) : 0;
          if (fase >= 0.16) proximoParpadeo = t + 2.5 + Math.random() * 3;
          for (const o of ojos) o.scale.y = 1 - cierre * 0.92;
        }
        // La mano principal (derecha del avatar) forma la configuración elegida.
        const fm = formaDe(estado.current.forma);
        const kb = quieto ? 1 : 1 - Math.exp(-dt * 5);
        brazos.forEach((b, i) => {
          const activa = !!fm && b.s < 0;
          const meta = activa ? poses[i]!.sena : poses[i]!.reposo;
          b.hombro.quaternion.slerp(meta.hombro, kb);
          b.codo.quaternion.slerp(meta.codo, kb);
          b.muneca.quaternion.slerp(
            activa && fm.giro ? poses[i]!.sena.munecaCon(fm.giro) : meta.muneca,
            kb,
          );
          ponForma(b, activa ? fm : FORMAS["reposo"]!, kb);
        });
        cuerpo.updateMatrixWorld();
        cuerpoInv.copy(cuerpo.matrixWorld).invert();
        // Acercar a la cara o volver al cuerpo, con transición suave.
        const meta = enfoque.current ? CARA : CUERPO;
        if (meta !== metaPrevia) {
          metaPrevia = meta;
          animando = true;
        }
        if (animando) {
          controles.target.lerp(meta.target, k);
          const dir = camara.position.clone().sub(controles.target);
          if (meta === CARA) dir.y *= 1 - k;
          dir.normalize();
          const dist = THREE.MathUtils.lerp(
            camara.position.distanceTo(controles.target),
            meta.dist,
            k,
          );
          camara.position.copy(controles.target).addScaledVector(dir, dist);
          if (controles.target.distanceTo(meta.target) < 0.01 && Math.abs(dist - meta.dist) < 0.02)
            animando = false;
        }
        controles.update();
        renderer.render(escena, camara);
      };
      pintar();

      limpiar = () => {
        cancelAnimationFrame(cuadro);
        ro.disconnect();
        controles.dispose();
        renderer.domElement.removeEventListener("pointermove", mover);
        renderer.domElement.removeEventListener("pointerleave", salir);
        renderer.domElement.removeEventListener("pointerdown", bajar);
        renderer.domElement.removeEventListener("pointerup", soltar);
        escena.traverse((o) => {
          const m = o as T.Mesh;
          m.geometry?.dispose();
          (m.material as T.Material | undefined)?.dispose?.();
        });
        tonos.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    })();

    return () => {
      vivo = false;
      limpiar();
    };
  }, []);

  return (
    <div className={"relative " + (className ?? "")}>
      <div
        ref={caja}
        className="absolute inset-0 bg-[radial-gradient(ellipse_55%_70%_at_50%_30%,rgba(80,140,255,0.2),transparent_70%)]"
        role="img"
        aria-label="Avatar 3D. Pasa el mouse por el cuerpo para ver cada zona y tócala para elegirla, o usa la lista de abajo."
      />
      <button
        type="button"
        onClick={() => setCara((c) => !c)}
        aria-pressed={cara}
        className="absolute right-4 top-4 rounded-md bg-hero-soft px-3 py-1.5 text-xs font-semibold text-hero-foreground ring-1 ring-hero-soft backdrop-blur hover:bg-white/20"
      >
        {cara ? "Ver cuerpo completo" : "Acercar a la cara"}
      </button>
      {hover && (
        <span className="pointer-events-none absolute left-4 top-4 rounded-md bg-accent px-3 py-1.5 font-display text-sm font-semibold text-accent-foreground shadow-lg">
          {hover}
        </span>
      )}
      {error && (
        <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-hero-muted">
          Este navegador no puede mostrar 3D. Usa la lista de zonas.
        </p>
      )}
    </div>
  );
}
