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
const ZONAS: [string, V3, V3][] = [
  ["Cabeza", [0, 4.1, -0.04], [0.52, 0.24, 0.52]],
  ["Frente", [0, 3.92, 0.4], [0.26, 0.085, 0.12]],
  ["Ceja", [0.15, 3.815, 0.42], [0.095, 0.034, 0.07]],
  ["Ceja", [-0.15, 3.815, 0.42], [0.095, 0.034, 0.07]],
  ["Sien", [0.37, 3.79, 0.24], [0.08, 0.09, 0.11]],
  ["Sien", [-0.37, 3.79, 0.24], [0.08, 0.09, 0.11]],
  ["Ojo", [0.15, 3.735, 0.42], [0.08, 0.05, 0.07]],
  ["Ojo", [-0.15, 3.735, 0.42], [0.08, 0.05, 0.07]],
  ["Oreja", [0.46, 3.67, -0.01], [0.07, 0.13, 0.11]],
  ["Oreja", [-0.46, 3.67, -0.01], [0.07, 0.13, 0.11]],
  ["Nariz", [0, 3.63, 0.47], [0.06, 0.09, 0.07]],
  ["Mejilla", [0.25, 3.58, 0.37], [0.1, 0.08, 0.09]],
  ["Mejilla", [-0.25, 3.58, 0.37], [0.1, 0.08, 0.09]],
  ["Boca", [0, 3.495, 0.42], [0.1, 0.045, 0.06]],
  ["Barbilla", [0, 3.37, 0.35], [0.12, 0.07, 0.09]],
  ["Cara", [0, 3.63, 0.36], [0.38, 0.36, 0.16]],
  ["Cuello", [0, 3.17, 0.03], [0.18, 0.13, 0.2]],
  ["Hombro", [0.55, 2.87, 0], [0.18, 0.15, 0.22]],
  ["Hombro", [-0.55, 2.87, 0], [0.18, 0.15, 0.22]],
  ["Pecho", [0, 2.6, 0.26], [0.44, 0.23, 0.17]],
  ["Plexo", [0, 2.31, 0.26], [0.16, 0.09, 0.1]],
  ["Abdomen", [0, 2.09, 0.24], [0.32, 0.14, 0.14]],
  ["Cintura", [0, 1.87, 0.17], [0.46, 0.07, 0.3]],
  ["Cadera", [0.36, 1.72, 0.06], [0.17, 0.13, 0.28]],
  ["Cadera", [-0.36, 1.72, 0.06], [0.17, 0.13, 0.28]],
  ["Espalda", [0, 2.5, -0.27], [0.48, 0.42, 0.15]],
  ["Brazo", [0.72, 2.32, 0.02], [0.15, 0.48, 0.15]],
  ["Brazo", [-0.72, 2.32, 0.02], [0.15, 0.48, 0.15]],
  ["Muñeca", [0.86, 1.73, 0.06], [0.085, 0.055, 0.085]],
  ["Muñeca", [-0.86, 1.73, 0.06], [0.085, 0.055, 0.085]],
  ["Mano", [0.885, 1.55, 0.07], [0.1, 0.15, 0.09]],
  ["Mano", [-0.885, 1.55, 0.07], [0.1, 0.15, 0.09]],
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
      camara.position.set(0, 2.35, 9.4);

      escena.add(new THREE.HemisphereLight(0xfff4e6, 0x26345e, 0.9));
      const sol = new THREE.DirectionalLight(0xfff1e0, 2.4);
      sol.position.set(2.5, 6, 4.5);
      sol.castShadow = true;
      sol.shadow.mapSize.set(1024, 1024);
      sol.shadow.camera.left = -2;
      sol.shadow.camera.right = 2;
      sol.shadow.camera.top = 5;
      sol.shadow.camera.bottom = -0.5;
      sol.shadow.bias = -0.0005;
      sol.shadow.radius = 6;
      escena.add(sol);
      const relleno = new THREE.DirectionalLight(0xbfd2ff, 0.7);
      relleno.position.set(-4, 3, 2);
      escena.add(relleno);
      const contra = new THREE.DirectionalLight(0xffd7a8, 1.6);
      contra.position.set(-1.5, 4.5, -5);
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
        color: 0xd9a57c,
        roughness: 0.55,
        sheen: 0.6,
        sheenColor: new THREE.Color(0xffc7a6),
        sheenRoughness: 0.5,
        clearcoat: 0.08,
        clearcoatRoughness: 0.6,
      });
      const labios = mat({
        color: 0xb4605a,
        roughness: 0.38,
        clearcoat: 0.25,
        clearcoatRoughness: 0.4,
      });
      const pelo = mat({
        color: 0x2b1a12,
        roughness: 0.62,
        sheen: 1,
        sheenColor: new THREE.Color(0x6b4430),
        sheenRoughness: 0.35,
      });
      const ceja = mat({ color: 0x24150e, roughness: 0.8 });
      const playera = mat({
        color: 0x2f55d4,
        roughness: 0.85,
        sheen: 0.5,
        sheenColor: new THREE.Color(0x7d9bff),
        sheenRoughness: 0.8,
      });
      const cuello = mat({ color: 0x2647b4, roughness: 0.85 });
      const pantalon = mat({
        color: 0x1d2540,
        roughness: 0.9,
        sheen: 0.3,
        sheenColor: new THREE.Color(0x52608f),
      });
      const tenis = mat({ color: 0xf2efe8, roughness: 0.7 });
      const suela = mat({ color: 0x3a3a3a, roughness: 0.9 });
      const esclera = new THREE.MeshPhysicalMaterial({
        color: 0xf8f4ef,
        roughness: 0.15,
        clearcoat: 1,
      });
      const iris = new THREE.MeshPhysicalMaterial({
        color: 0x5b3a22,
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
      cabeza.position.set(0, 3.68, 0);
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
        const bola = pon(new THREE.SphereGeometry(0.064, 40, 32), esclera, 0, 0, 0, ojo);
        bola.castShadow = false;
        pon(new THREE.CircleGeometry(0.035, 40), iris, 0, 0, 0.0645, ojo).castShadow = false;
        pon(new THREE.CircleGeometry(0.016, 32), pupila, 0, 0, 0.0652, ojo).castShadow = false;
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
        pon(new THREE.TubeGeometry(curva, 24, 0.0115, 10, false), ceja, 0, 0, 0, cabeza);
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

      // ---------- Cuerpo ----------
      tramo(v(0, 3.0, 0), v(0, 3.34, 0.01), 0.15, 0.135, piel); // cuello
      const cuelloPlayera = pon(
        new THREE.TorusGeometry(0.155, 0.035, 16, 48),
        cuello,
        0,
        3.02,
        0.01,
      );
      cuelloPlayera.rotation.x = Math.PI / 2 - 0.15;
      cuelloPlayera.scale.set(1.15, 1, 1);
      const torso = torno(
        [
          [0.0, 1.74],
          [0.4, 1.76],
          [0.46, 1.9],
          [0.43, 2.12],
          [0.41, 2.32],
          [0.46, 2.58],
          [0.52, 2.78],
          [0.5, 2.92],
          [0.36, 3.0],
          [0.17, 3.04],
          [0.0, 3.05],
        ],
        playera,
        1.13,
        0.64,
      );
      const cadera = torno(
        [
          [0.0, 1.52],
          [0.36, 1.55],
          [0.44, 1.68],
          [0.44, 1.8],
          [0.0, 1.82],
        ],
        pantalon,
        1.05,
        0.66,
      );
      // cinturón
      const cinto = pon(new THREE.TorusGeometry(0.44, 0.022, 12, 64), suela, 0, 1.79, 0);
      cinto.rotation.x = Math.PI / 2;
      cinto.scale.set(1.05, 0.66, 1);

      for (const s of [-1, 1]) {
        // brazo: manga, antebrazo y mano con dedos
        const hombro = v(0.53 * s, 2.86, 0);
        const codo = v(0.76 * s, 2.2, 0.03);
        const muneca = v(0.86 * s, 1.74, 0.06);
        tramo(hombro, v(0.64 * s, 2.55, 0.01), 0.15, 0.13, playera);
        tramo(v(0.63 * s, 2.58, 0.01), codo, 0.105, 0.088, piel);
        tramo(codo, muneca, 0.088, 0.062, piel);
        const mano = new THREE.Group();
        mano.position.set(0.875 * s, 1.63, 0.065);
        mano.rotation.set(0.05, s * 0.35, s * 0.08);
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
        // pierna, rodilla y tenis
        tramo(v(0.21 * s, 1.66, 0), v(0.2 * s, 0.92, 0.02), 0.19, 0.135, pantalon);
        tramo(v(0.2 * s, 0.92, 0.02), v(0.2 * s, 0.2, 0.0), 0.135, 0.1, pantalon);
        const zapato = pon(new THREE.SphereGeometry(0.14, 40, 24), tenis, 0.2 * s, 0.1, 0.09);
        zapato.scale.set(0.85, 0.62, 1.65);
        const planta = pon(
          new THREE.CylinderGeometry(0.13, 0.13, 0.035, 32),
          suela,
          0.2 * s,
          0.02,
          0.09,
        );
        planta.scale.set(0.88, 1, 1.75);
      }

      // Piso con sombra suave
      const piso = new THREE.Mesh(
        new THREE.CircleGeometry(1.6, 64),
        new THREE.ShadowMaterial({ opacity: 0.28 }),
      );
      piso.rotation.x = -Math.PI / 2;
      piso.receiveShadow = true;
      escena.add(piso);
      const halo = new THREE.Mesh(
        new THREE.CircleGeometry(1.25, 64),
        new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.08 }),
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.002;
      escena.add(halo);

      // ---------- Controles y selección ----------
      const controles = new OrbitControls(camara, renderer.domElement);
      controles.target.set(0, 2.2, 0);
      controles.enablePan = false;
      controles.enableDamping = true;
      controles.minDistance = 2.6;
      controles.maxDistance = 11;
      controles.minPolarAngle = Math.PI * 0.25;
      controles.maxPolarAngle = Math.PI * 0.6;
      controles.update();

      const CUERPO = { target: v(0, 2.2, 0), dist: 9.4 };
      const CARA = { target: v(0, 3.66, 0), dist: 2.4 };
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
        className="absolute inset-0"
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
