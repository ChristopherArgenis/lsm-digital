import { useEffect, useRef, useState } from "react";
import type * as T from "three";

// Avatar 3D hecho con Three.js a partir de formas modeladas en código (no carga modelos externos).
// Las zonas del cuerpo de METADATOS no son puntos: al pasar el mouse se ilumina la zona completa
// sobre la piel o la ropa (un brillo suave con borde), y una tarjeta dice su nombre.

export type Marca = "dom" | "base" | "ambas";

type Props = {
  /** Zona elegida para buscar (brilla en naranja). */
  seleccion?: string | null | undefined;
  /** Zonas de una seña: mano principal (naranja), de apoyo (azul) o ambas. */
  marcas?: Record<string, Marca> | undefined;
  /** Zonas que existen en los datos. */
  disponibles?: string[] | undefined;
  onSelect?: ((zona: string) => void) | undefined;
  className?: string;
};

type V3 = [number, number, number];
// Cada zona es un elipsoide [centro, radios] en el espacio del cuerpo (y hacia arriba, z al frente).
// Las zonas con lado (ojo, mejilla, hombro…) aparecen dos veces con el mismo nombre.
// La cabeza se modela a escala 1 y luego se reduce (CABEZA_K) para tener proporciones de adulto;
// sus zonas se escriben en coordenadas de la cabeza y se llevan al cuerpo con enCabeza().
const CABEZA_Y = 3.97;
const CABEZA_K = 0.5;
const enCabeza = (n: string, c: V3, r: V3): [string, V3, V3] => [
  n,
  [c[0] * CABEZA_K, CABEZA_Y + c[1] * CABEZA_K, c[2] * CABEZA_K],
  [r[0] * CABEZA_K, r[1] * CABEZA_K, r[2] * CABEZA_K],
];
const lados = (n: string, c: V3, r: V3, f = enCabeza): [string, V3, V3][] => [
  f(n, c, r),
  f(n, [-c[0], c[1], c[2]], r),
];
const directo = (n: string, c: V3, r: V3): [string, V3, V3] => [n, c, r];
const ZONAS: [string, V3, V3][] = [
  enCabeza("Cabeza", [0, 0.44, -0.04], [0.54, 0.26, 0.54]),
  enCabeza("Frente", [0, 0.25, 0.4], [0.27, 0.09, 0.13]),
  ...lados("Ceja", [0.15, 0.14, 0.42], [0.095, 0.035, 0.07]),
  ...lados("Sien", [0.36, 0.11, 0.24], [0.08, 0.09, 0.11]),
  ...lados("Ojo", [0.15, 0.05, 0.42], [0.08, 0.05, 0.07]),
  ...lados("Oreja", [0.42, -0.01, -0.01], [0.07, 0.14, 0.11]),
  enCabeza("Nariz", [0, -0.05, 0.47], [0.06, 0.09, 0.07]),
  ...lados("Mejilla", [0.25, -0.1, 0.37], [0.1, 0.08, 0.09]),
  enCabeza("Boca", [0, -0.2, 0.42], [0.1, 0.045, 0.06]),
  enCabeza("Barbilla", [0, -0.36, 0.33], [0.12, 0.07, 0.09]),
  enCabeza("Cara", [0, -0.05, 0.36], [0.38, 0.38, 0.16]),
  directo("Cuello", [0, 3.67, 0.03], [0.09, 0.08, 0.11]),
  ...lados("Hombro", [0.41, 3.48, 0], [0.12, 0.1, 0.13], directo),
  directo("Pecho", [0, 3.26, 0.17], [0.31, 0.15, 0.11]),
  directo("Plexo", [0, 2.97, 0.17], [0.09, 0.06, 0.07]),
  directo("Abdomen", [0, 2.72, 0.16], [0.19, 0.12, 0.08]),
  directo("Cintura", [0, 2.49, 0.1], [0.34, 0.045, 0.22]),
  ...lados("Cadera", [0.24, 2.33, 0.08], [0.12, 0.09, 0.18], directo),
  directo("Espalda", [0, 3.1, -0.17], [0.34, 0.36, 0.09]),
  ...lados("Brazo", [0.5, 2.85, 0], [0.09, 0.6, 0.1], directo),
  ...lados("Muñeca", [0.55, 2.22, 0.03], [0.05, 0.035, 0.05], directo),
  ...lados("Mano", [0.56, 2.06, 0.035], [0.06, 0.12, 0.06], directo),
];
export const NOMBRES_ZONAS = [...new Set(ZONAS.map((z) => z[0]))];

const MAX_BRILLOS = 16;
const NARANJA = 0xff7a00;
const AZUL = 0x3b82f6;
const HOVER = 0xff9a3c;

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
const FRAG_TINTE = `
for (int i = 0; i < ${MAX_BRILLOS}; i++) {
  if (i >= uN) break;
  float d = length((vZona - uC[i]) / uR[i]);
  float relleno = 1.0 - smoothstep(0.55, 1.0, d);
  diffuseColor.rgb = mix(diffuseColor.rgb, uCol[i], clamp(relleno * 0.75 * uI[i], 0.0, 0.9));
}
`;
const FRAG_BODY = `
for (int i = 0; i < ${MAX_BRILLOS}; i++) {
  if (i >= uN) break;
  float d = length((vZona - uC[i]) / uR[i]);
  float relleno = 1.0 - smoothstep(0.55, 1.0, d);
  float borde = smoothstep(0.84, 0.98, d) * (1.0 - smoothstep(0.98, 1.07, d));
  totalEmissiveRadiance += uCol[i] * (relleno * 0.22 + borde * 1.4) * uI[i];
}
`;

export function Avatar3D({ seleccion = null, marcas, disponibles, onSelect, className }: Props) {
  const caja = useRef<HTMLDivElement>(null);
  const estado = useRef({ seleccion, marcas, disponibles, onSelect });
  estado.current = { seleccion, marcas, disponibles, onSelect };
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
      const { RoomEnvironment } =
        await import("three/examples/jsm/environments/RoomEnvironment.js");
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
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      el.appendChild(renderer.domElement);
      renderer.domElement.style.touchAction = "none";

      const escena = new THREE.Scene();
      const pmrem = new THREE.PMREMGenerator(renderer);
      const entorno = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      escena.environment = entorno;
      escena.environmentIntensity = 0.45;

      const camara = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
      camara.position.set(0, 2.3, 8.9);

      // Luz de foco cálida desde arriba (con penumbra suave) + luz difusa de relleno y contraluz.
      escena.add(new THREE.HemisphereLight(0xf4f1ff, 0x1a2140, 0.55));
      const foco = new THREE.SpotLight(0xfff0da, 200, 0, 0.3, 0.9, 2);
      foco.position.set(1.2, 9, 4.5);
      foco.target.position.set(0, 2, 0);
      escena.add(foco.target);
      foco.castShadow = true;
      foco.shadow.mapSize.set(2048, 2048);
      foco.shadow.bias = -0.0004;
      foco.shadow.radius = 5;
      escena.add(foco);
      const relleno = new THREE.DirectionalLight(0xcfdcff, 0.45);
      relleno.position.set(-4, 3, 3);
      escena.add(relleno);
      const contra = new THREE.DirectionalLight(0xffe2c0, 1.2);
      contra.position.set(-1.5, 5, -5);
      escena.add(contra);

      // ---------- Materiales (todos llevan el brillo de zona) ----------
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
      const mat = (p: T.MeshPhysicalMaterialParameters) => {
        const m = new THREE.MeshPhysicalMaterial(p);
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
                "#include <emissivemap_fragment>\n" + FRAG_BODY,
              );
        };
        materiales.push(m);
        return m;
      };
      const piel = mat({
        color: 0xe6b394,
        roughness: 0.52,
        sheen: 0.5,
        sheenColor: new THREE.Color(0xffcdb2),
        sheenRoughness: 0.5,
        clearcoat: 0.06,
        clearcoatRoughness: 0.6,
      });
      const labios = mat({
        color: 0xc27a6e,
        roughness: 0.42,
        clearcoat: 0.2,
        clearcoatRoughness: 0.4,
      });
      const pelo = mat({
        color: 0xa4441c,
        roughness: 0.55,
        sheen: 1,
        sheenColor: new THREE.Color(0xff9a5a),
        sheenRoughness: 0.3,
      });
      const ceja = mat({ color: 0x7a3418, roughness: 0.8 });
      // Tejido del chaleco: trenzas verticales dibujadas en un canvas
      const lienzo = document.createElement("canvas");
      lienzo.width = 128;
      lienzo.height = 128;
      const g2 = lienzo.getContext("2d")!;
      g2.fillStyle = "#a59379";
      g2.fillRect(0, 0, 128, 128);
      for (let x = 0; x < 128; x += 32) {
        g2.fillStyle = "#8c7b62";
        g2.fillRect(x, 0, 4, 128);
        for (let y = 0; y < 128; y += 16) {
          g2.strokeStyle = "#bba98d";
          g2.lineWidth = 5;
          g2.beginPath();
          g2.moveTo(x + 9, y);
          g2.bezierCurveTo(x + 9, y + 8, x + 25, y + 8, x + 25, y + 16);
          g2.stroke();
          g2.strokeStyle = "#7f6e57";
          g2.lineWidth = 3;
          g2.beginPath();
          g2.moveTo(x + 25, y);
          g2.bezierCurveTo(x + 25, y + 8, x + 9, y + 8, x + 9, y + 16);
          g2.stroke();
        }
      }
      const tejido = new THREE.CanvasTexture(lienzo);
      tejido.colorSpace = THREE.SRGBColorSpace;
      tejido.wrapS = tejido.wrapT = THREE.RepeatWrapping;
      tejido.repeat.set(9, 5);
      tejido.anisotropy = 4;
      const chaleco = mat({
        map: tejido,
        roughness: 0.95,
        sheen: 0.6,
        sheenColor: new THREE.Color(0xd8c7a8),
      });
      const camisa = mat({
        color: 0xe6e9ef,
        roughness: 0.75,
        sheen: 0.4,
        sheenColor: new THREE.Color(0xffffff),
      });
      const pantalon = mat({
        color: 0x7c8291,
        roughness: 0.85,
        sheen: 0.3,
        sheenColor: new THREE.Color(0xc9cfdc),
      });
      const cinturon = mat({ color: 0x1f2430, roughness: 0.5, clearcoat: 0.3 });
      const hebilla = mat({ color: 0xc9a13b, roughness: 0.3, metalness: 0.9 });
      const zapato = mat({ color: 0xf0eee8, roughness: 0.45, clearcoat: 0.4 });
      const suela = mat({ color: 0x8b8479, roughness: 0.9 });
      const esclera = new THREE.MeshPhysicalMaterial({
        color: 0xf8f4ef,
        roughness: 0.15,
        clearcoat: 1,
      });
      const iris = new THREE.MeshPhysicalMaterial({
        color: 0x3f6f9a,
        roughness: 0.3,
        clearcoat: 1,
      });
      const pupila = new THREE.MeshBasicMaterial({ color: 0x0b0806 });
      const brilloOjo = new THREE.MeshBasicMaterial({ color: 0xffffff });

      const cuerpo = new THREE.Group();
      escena.add(cuerpo);
      const tocables: T.Mesh[] = [];
      const pon = (
        g: T.BufferGeometry,
        m: T.Material,
        x = 0,
        y = 0,
        z = 0,
        padre: T.Object3D = cuerpo,
      ) => {
        const mesh = new THREE.Mesh(g, m);
        mesh.position.set(x, y, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        padre.add(mesh);
        if (materiales.includes(m)) tocables.push(mesh);
        return mesh;
      };
      const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
      // Cilindro con radios distintos entre dos puntos (extremidades), con juntas redondas.
      const tramo = (a: T.Vector3, b: T.Vector3, ra: number, rb: number, m: T.Material) => {
        const largo = a.distanceTo(b);
        const g = new THREE.CylinderGeometry(rb, ra, largo, 32, 1, true);
        const t = pon(g, m);
        t.position.copy(a).add(b).multiplyScalar(0.5);
        t.quaternion.setFromUnitVectors(v(0, 1, 0), b.clone().sub(a).normalize());
        pon(new THREE.SphereGeometry(ra, 32, 16), m, a.x, a.y, a.z);
        pon(new THREE.SphereGeometry(rb, 32, 16), m, b.x, b.y, b.z);
        return t;
      };
      const torno = (perfil: [number, number][], m: T.Material, sx: number, sz: number) => {
        const g = new THREE.LatheGeometry(
          perfil.map(([r, y]) => new THREE.Vector2(r, y)),
          64,
        );
        const t = pon(g, m);
        t.scale.set(sx, 1, sz);
        return t;
      };

      // ---------- Cabeza ----------
      const gCabeza = new THREE.SphereGeometry(0.44, 96, 72);
      const pos = gCabeza.attributes["position"] as T.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        let x = pos.getX(i),
          z = pos.getZ(i);
        if (y < 0) {
          const t = -y / 0.44;
          x *= 1 - 0.22 * t * t; // mandíbula más angosta
          z *= 1 - 0.08 * t;
        }
        if (z < 0) z *= 0.94;
        if (z > 0 && y > 0.05) z *= 0.97; // frente un poco plana
        // pómulos
        const pom =
          Math.exp(-((y + 0.05) ** 2) / 0.006) * Math.exp(-((Math.abs(x) - 0.24) ** 2) / 0.006);
        x *= 1 + 0.04 * pom;
        z *= 1 + 0.03 * pom;
        pos.setXYZ(i, x * 0.94, y * (y < 0 ? 1.08 : 1.2), z);
      }
      gCabeza.computeVertexNormals();
      const cabeza = new THREE.Group();
      cabeza.position.set(0, CABEZA_Y, 0);
      cabeza.scale.setScalar(CABEZA_K);
      cuerpo.add(cabeza);
      pon(gCabeza, piel, 0, 0, 0, cabeza);

      // Nariz: puente + punta + aletas
      const nariz = pon(new THREE.SphereGeometry(0.04, 32, 24), piel, 0, -0.072, 0.44, cabeza);
      nariz.scale.set(1, 1.1, 1.1);
      const puente = pon(
        new THREE.CylinderGeometry(0.017, 0.027, 0.14, 20),
        piel,
        0,
        0.0,
        0.432,
        cabeza,
      );
      puente.rotation.x = -0.32;
      for (const s of [-1, 1]) {
        const aleta = pon(
          new THREE.SphereGeometry(0.022, 20, 16),
          piel,
          0.03 * s,
          -0.085,
          0.42,
          cabeza,
        );
        aleta.scale.set(1, 0.8, 1);
        const fosa = pon(
          new THREE.SphereGeometry(0.009, 12, 8),
          new THREE.MeshBasicMaterial({ color: 0x3b2116 }),
          0.018 * s,
          -0.099,
          0.445,
          cabeza,
        );
        fosa.scale.set(1.2, 0.6, 1);
      }

      // Labios
      const labioSup = pon(
        new THREE.CapsuleGeometry(0.019, 0.075, 8, 24),
        labios,
        0,
        -0.19,
        0.412,
        cabeza,
      );
      labioSup.rotation.z = Math.PI / 2;
      labioSup.scale.set(1, 1, 0.75);
      const labioInf = pon(
        new THREE.CapsuleGeometry(0.023, 0.065, 8, 24),
        labios,
        0,
        -0.218,
        0.405,
        cabeza,
      );
      labioInf.rotation.z = Math.PI / 2;
      labioInf.scale.set(1, 1, 0.8);

      // Ojos (con párpado que parpadea), cejas y pestañas
      const ojos: T.Group[] = [];
      for (const s of [-1, 1]) {
        const ojo = new THREE.Group();
        ojo.position.set(0.145 * s, 0.045, 0.362);
        cabeza.add(ojo);
        const bola = pon(new THREE.SphereGeometry(0.06, 40, 32), esclera, 0, 0, 0, ojo);
        bola.castShadow = false;
        pon(new THREE.CircleGeometry(0.031, 40), iris, 0, 0, 0.0605, ojo).castShadow = false;
        pon(new THREE.CircleGeometry(0.014, 32), pupila, 0, 0, 0.0612, ojo).castShadow = false;
        pon(new THREE.CircleGeometry(0.0085, 16), brilloOjo, 0.011, 0.014, 0.0656, ojo).castShadow =
          false;
        // párpado superior: casquete de piel que baja al parpadear
        const parpado = pon(
          new THREE.SphereGeometry(0.0675, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.36),
          piel,
          0,
          0,
          0,
          ojo,
        );
        parpado.rotation.x = -0.22;
        parpado.userData["parpado"] = true;
        ojos.push(ojo);
        const pest = pon(
          new THREE.TorusGeometry(0.066, 0.005, 8, 32, Math.PI * 0.85),
          ceja,
          0,
          0.004,
          0.012,
          ojo,
        );
        pest.rotation.set(-0.15, 0, Math.PI * 0.075);
        // ceja: tubo curvo
        const curva = new THREE.CatmullRomCurve3([
          v(0.065 * s, 0.135, 0.405),
          v(0.145 * s, 0.162, 0.405),
          v(0.225 * s, 0.135, 0.35),
        ]);
        pon(new THREE.TubeGeometry(curva, 24, 0.0095, 10, false), ceja, 0, 0, 0, cabeza);
      }

      // Orejas
      for (const s of [-1, 1]) {
        const oreja = pon(
          new THREE.TorusGeometry(0.06, 0.028, 16, 32),
          piel,
          0.405 * s,
          -0.01,
          -0.01,
          cabeza,
        );
        oreja.scale.set(0.55, 1.35, 1);
        oreja.rotation.y = s * 1.25;
        const lobulo = pon(
          new THREE.SphereGeometry(0.045, 24, 16),
          piel,
          0.405 * s,
          -0.01,
          -0.01,
          cabeza,
        );
        lobulo.scale.set(0.4, 1.4, 0.9);
      }

      // Cabello: casquete con volumen, nuca y fleco de lado
      const cap = pon(
        new THREE.SphereGeometry(0.47, 72, 36, 0, Math.PI * 2, 0, Math.PI * 0.4),
        pelo,
        0,
        0.05,
        -0.01,
        cabeza,
      );
      cap.scale.set(0.98, 1.24, 1.04);
      const copete = pon(new THREE.SphereGeometry(0.3, 48, 32), pelo, 0.05, 0.43, 0.08, cabeza);
      copete.scale.set(1.25, 0.55, 1.1);
      copete.rotation.z = -0.15;
      const nuca = pon(
        new THREE.SphereGeometry(0.47, 64, 40, Math.PI, Math.PI, 0, Math.PI * 0.62),
        pelo,
        0,
        0.02,
        -0.02,
        cabeza,
      );
      nuca.scale.set(0.99, 1.2, 1.04);
      for (const s of [-1, 1]) {
        const lado = pon(
          new THREE.SphereGeometry(0.16, 32, 24),
          pelo,
          0.35 * s,
          0.16,
          0.03,
          cabeza,
        );
        lado.scale.set(0.5, 1, 1.25);
      }

      // ---------- Cuerpo (proporciones de adulto: ~7.5 cabezas de alto) ----------
      tramo(v(0, 3.55, 0), v(0, 3.8, 0.005), 0.08, 0.072, piel); // cuello
      const torso = torno(
        [
          [0, 2.45],
          [0.25, 2.46],
          [0.255, 2.6],
          [0.26, 2.8],
          [0.28, 3.0],
          [0.31, 3.18],
          [0.33, 3.33],
          [0.34, 3.45],
          [0.31, 3.53],
          [0.2, 3.6],
          [0.09, 3.64],
          [0, 3.65],
        ],
        camisa,
        1.22,
        0.62,
      );
      // Chaleco tejido encima (abierto arriba) y su resorte
      const chalecoMesh = torno(
        [
          [0.268, 2.47],
          [0.27, 2.6],
          [0.275, 2.8],
          [0.294, 3.0],
          [0.324, 3.18],
          [0.344, 3.33],
          [0.354, 3.45],
        ],
        chaleco,
        1.22,
        0.62,
      );
      const resorte = pon(new THREE.TorusGeometry(0.27, 0.016, 10, 64), chaleco, 0, 2.5, 0);
      resorte.rotation.x = Math.PI / 2;
      resorte.scale.set(1.22, 0.62, 1);
      // Escote en V: la camisa se ve por delante, con su orilla tejida
      const v1 = new THREE.Shape();
      v1.moveTo(-0.115, 3.47);
      v1.lineTo(0.115, 3.47);
      v1.lineTo(0, 3.18);
      v1.closePath();
      pon(new THREE.ShapeGeometry(v1), camisa, 0, 0, 0.226);
      for (const s of [-1, 1]) {
        const orilla = tramo(v(0.115 * s, 3.47, 0.224), v(0, 3.18, 0.226), 0.012, 0.012, chaleco);
        orilla.scale.z = 0.6;
        // Cuello de la camisa: dos solapas
        const solapa = pon(
          new THREE.BoxGeometry(0.055, 0.075, 0.01),
          camisa,
          0.042 * s,
          3.65,
          0.088,
        );
        solapa.rotation.set(-0.5, s * 0.35, s * -0.7);
      }
      const cuelloCamisa = pon(
        new THREE.TorusGeometry(0.075, 0.018, 12, 40),
        camisa,
        0,
        3.66,
        0.005,
      );
      cuelloCamisa.rotation.x = Math.PI / 2 - 0.2;
      // Pantalón: cadera y cinturón con hebilla
      const cadera = torno(
        [
          [0, 2.1],
          [0.22, 2.12],
          [0.3, 2.28],
          [0.265, 2.47],
          [0, 2.49],
        ],
        pantalon,
        1.1,
        0.66,
      );
      const cinto = pon(new THREE.TorusGeometry(0.266, 0.02, 10, 64), cinturon, 0, 2.49, 0);
      cinto.rotation.x = Math.PI / 2;
      cinto.scale.set(1.1, 0.65, 1.2);
      pon(new THREE.BoxGeometry(0.06, 0.04, 0.015), hebilla, 0, 2.49, 0.178);

      for (const s of [-1, 1]) {
        // Mangas largas blancas con puño
        const hombro = v(0.4 * s, 3.45, 0);
        const codo = v(0.5 * s, 2.82, 0.0);
        const muneca = v(0.55 * s, 2.25, 0.03);
        tramo(hombro, codo, 0.09, 0.073, camisa);
        tramo(codo, muneca, 0.07, 0.054, camisa);
        const puno = pon(
          new THREE.CylinderGeometry(0.052, 0.052, 0.05, 24),
          camisa,
          0.55 * s,
          2.26,
          0.03,
        );
        puno.rotation.z = s * 0.1;
        tramo(v(0.55 * s, 2.25, 0.03), v(0.555 * s, 2.19, 0.03), 0.04, 0.037, piel);
        // Mano con dedos (a escala de adulto)
        const mano = new THREE.Group();
        mano.position.set(0.56 * s, 2.11, 0.035);
        mano.rotation.set(0.05, s * 0.35, s * 0.06);
        mano.scale.setScalar(0.7);
        cuerpo.add(mano);
        const palma = pon(new THREE.SphereGeometry(0.07, 32, 24), piel, 0, 0, 0, mano);
        palma.scale.set(0.95, 1.25, 0.48);
        for (let f = 0; f < 4; f++) {
          const largo = [0.07, 0.085, 0.08, 0.062][f]!;
          const dedo = pon(
            new THREE.CapsuleGeometry(0.0155, largo, 6, 16),
            piel,
            (-0.039 + f * 0.026) * s,
            -0.105 - largo / 2,
            0.006,
            mano,
          );
          dedo.rotation.x = 0.22 + f * 0.04;
        }
        const pulgar = pon(
          new THREE.CapsuleGeometry(0.018, 0.06, 6, 16),
          piel,
          -0.06 * s,
          -0.04,
          0.035,
          mano,
        );
        pulgar.rotation.set(0.6, 0, s * 0.55);
        // Piernas: pantalón recto
        tramo(v(0.14 * s, 2.24, 0), v(0.13 * s, 1.18, 0.01), 0.145, 0.102, pantalon);
        tramo(v(0.13 * s, 1.18, 0.01), v(0.128 * s, 0.16, 0), 0.102, 0.09, pantalon);
        // Zapatos blancos
        const z1 = pon(new THREE.SphereGeometry(0.095, 40, 24), zapato, 0.128 * s, 0.075, 0.07);
        z1.scale.set(0.85, 0.62, 1.9);
        const planta = pon(
          new THREE.CylinderGeometry(0.085, 0.085, 0.025, 32),
          suela,
          0.12 * s,
          0.013,
          0.07,
        );
        planta.scale.set(0.88, 1, 1.95);
      }

      // Piso: el círculo de luz del foco se desvanece hacia la orilla
      const lienzoPiso = document.createElement("canvas");
      lienzoPiso.width = lienzoPiso.height = 256;
      const gp = lienzoPiso.getContext("2d")!;
      const grad = gp.createRadialGradient(128, 128, 20, 128, 128, 128);
      grad.addColorStop(0, "#fff");
      grad.addColorStop(0.55, "#888");
      grad.addColorStop(1, "#000");
      gp.fillStyle = grad;
      gp.fillRect(0, 0, 256, 256);
      const piso = new THREE.Mesh(
        new THREE.CircleGeometry(2.6, 96),
        new THREE.MeshStandardMaterial({
          color: 0x1f2747,
          roughness: 0.95,
          transparent: true,
          alphaMap: new THREE.CanvasTexture(lienzoPiso),
        }),
      );
      piso.rotation.x = -Math.PI / 2;
      piso.receiveShadow = true;
      escena.add(piso);

      // ---------- Controles y selección ----------
      const controles = new OrbitControls(camara, renderer.domElement);
      controles.target.set(0, 2.15, 0);
      controles.enablePan = false;
      controles.enableDamping = true;
      controles.minDistance = 1.1;
      controles.maxDistance = 11;
      controles.minPolarAngle = Math.PI * 0.25;
      controles.maxPolarAngle = Math.PI * 0.6;
      controles.update();

      const CUERPO = { target: v(0, 2.12, 0), dist: 8.9 };
      const CARA = { target: v(0, 3.98, 0), dist: 1.35 };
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
        const t = reloj.getElapsedTime();
        const { seleccion: sel, marcas: mk } = estado.current;
        const pulso = quieto ? 1 : 0.85 + Math.sin(t * 3.2) * 0.15;
        const lista: { n: string; color: number; i: number }[] = [];
        if (mk) {
          for (const [n, m] of Object.entries(mk)) {
            if (m !== "base") lista.push({ n, color: NARANJA, i: 1.25 * pulso });
            if (m !== "dom") lista.push({ n, color: AZUL, i: 1.25 * pulso });
          }
        }
        if (sel) lista.push({ n: sel, color: NARANJA, i: 1.35 * pulso });
        if (sobre && sobre !== sel && !mk?.[sobre]) lista.push({ n: sobre, color: HOVER, i: 0.9 });
        ponBrillos(lista);

        if (!quieto) {
          // respiración, balanceo suave y parpadeo
          torso.scale.y = 1 + Math.sin(t * 1.6) * 0.006;
          chalecoMesh.scale.y = torso.scale.y;
          cabeza.rotation.y = Math.sin(t * 0.5) * 0.06;
          cabeza.rotation.x = Math.sin(t * 0.37) * 0.025;
          if (!sobre) cuerpo.rotation.y = Math.sin(t * 0.35) * 0.1;
          const fase = t - proximoParpadeo;
          const cierre = fase > 0 && fase < 0.16 ? Math.sin((fase / 0.16) * Math.PI) : 0;
          if (fase >= 0.16) proximoParpadeo = t + 2.5 + Math.random() * 3;
          for (const ojo of ojos)
            ojo.children.forEach((c) => {
              if (c.userData["parpado"]) c.rotation.x = -0.22 + cierre * 1.2;
            });
        }
        cadera.updateMatrixWorld();
        cuerpo.updateMatrixWorld();
        cuerpoInv.copy(cuerpo.matrixWorld).invert();
        // Acercar a la cara o volver al cuerpo completo, con transición suave.
        const meta = enfoque.current ? CARA : CUERPO;
        if (meta !== metaPrevia) {
          metaPrevia = meta;
          animando = true;
        }
        if (animando) {
          controles.target.lerp(meta.target, 0.12);
          const dir = camara.position.clone().sub(controles.target).normalize();
          const dist = THREE.MathUtils.lerp(
            camara.position.distanceTo(controles.target),
            meta.dist,
            0.12,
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
        entorno.dispose();
        pmrem.dispose();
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
        className="absolute inset-0 bg-[radial-gradient(ellipse_55%_70%_at_55%_28%,rgba(255,236,205,0.16),transparent_70%)]"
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
