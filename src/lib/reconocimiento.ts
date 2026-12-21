// Reconocimiento de configuraciones manuales en el navegador.
// Modelo: SVM polinomial entrenado con CM30 (svm21_fpv100_fixz4_final), exportado de scikit-learn.
// Proceso: MediaPipe (21 puntos world) → proyección a la palma → SVM (uno contra uno) → retraso.
// Archivos en public/reconocimiento: cm30.json + cm30.bin (modelo), hand_landmarker.task,
// vision_bundle.mjs y wasm/ (MediaPipe Tasks Vision 0.10.14).

export type Punto = { x: number; y: number; z: number };
export type Ranking = { clase: string; votos: number; puntaje: number }[];
export type Resultado = { clase: string; votos: number; ranking: Ranking };

type MetaSVM = {
  nombre: string;
  classes: string[];
  kernel: "poly" | "rbf";
  gamma: number;
  coef0?: number;
  degree?: number;
  n_sv: number;
  n_features: number;
  n_support: number[];
};

const BASE = "/reconocimiento/";

/** SVC de scikit-learn (uno contra uno), igual que SVC.predict con su desempate. */
export function crearSVM(meta: MetaSVM, buf: ArrayBuffer) {
  const { n_sv: nSV, n_features: nF, n_support: nSup, classes, gamma } = meta;
  const poly = meta.kernel === "poly";
  const coef0 = meta.coef0 ?? 0;
  const grado = meta.degree ?? 3;
  const nC = classes.length;
  const sv = new Float32Array(buf, 0, nSV * nF);
  const dc = new Float32Array(buf, nSV * nF * 4, (nC - 1) * nSV);
  const ic = new Float32Array(buf, (nSV * nF + (nC - 1) * nSV) * 4, (nC * (nC - 1)) / 2);
  const inicio = [0];
  for (let i = 0; i < nC; i++) inicio.push(inicio[i]! + nSup[i]!);
  const k = new Float64Array(nSV);

  function evaluar(x: number[]): Resultado {
    for (let s = 0; s < nSV; s++) {
      let d = 0;
      const o = s * nF;
      if (poly) {
        for (let f = 0; f < nF; f++) d += x[f]! * sv[o + f]!;
        k[s] = (gamma * d + coef0) ** grado;
      } else {
        for (let f = 0; f < nF; f++) {
          const t = x[f]! - sv[o + f]!;
          d += t * t;
        }
        k[s] = Math.exp(-gamma * d);
      }
    }
    const votos = new Float64Array(nC);
    const conf = new Float64Array(nC);
    let p = 0;
    for (let i = 0; i < nC; i++) {
      for (let j = i + 1; j < nC; j++) {
        let dec = ic[p]!;
        for (let s = inicio[i]!; s < inicio[i + 1]!; s++) dec += dc[(j - 1) * nSV + s]! * k[s]!;
        for (let s = inicio[j]!; s < inicio[j + 1]!; s++) dec += dc[i * nSV + s]! * k[s]!;
        if (dec > 0) votos[i]!++;
        else votos[j]!++;
        conf[i]! += dec;
        conf[j]! -= dec;
        p++;
      }
    }
    // Igual que sklearn: votos + confianza acotada a (-1/3, 1/3) para desempatar.
    let mejor = 0;
    for (let i = 1; i < nC; i++) if (votos[i]! > votos[mejor]!) mejor = i;
    const ranking = Array.from(votos, (v, i) => ({
      clase: classes[i]!,
      votos: v,
      puntaje: v + conf[i]! / (3 * (Math.abs(conf[i]!) + 1)),
    })).sort((a, b) => b.puntaje - a.puntaje);
    return { clase: classes[mejor]!, votos: votos[mejor]!, ranking };
  }
  return { evaluar, clases: classes, totalVotos: nC - 1 };
}

type V3 = [number, number, number];
/**
 * Proyección a la palma, igual que LandmarkLocalProjectorNew del asesor:
 * origen en la muñeca (0), eje Y hacia el nudillo medio (9), eje X de índice (5) a meñique (17)
 * ortogonalizado, Z = X × Y, escala = largo muñeca–nudillo medio. La mano izquierda se refleja en X.
 */
export function proyectarPalma(puntos: Punto[], izquierda: boolean): number[] {
  const eps = 2.220446049250313e-16;
  const P: V3[] = puntos.map((q) => [izquierda ? -q.x : q.x, q.y, q.z]);
  const resta = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const punto = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norma = (a: V3) => Math.hypot(a[0], a[1], a[2]);
  const escala = (a: V3, f: number): V3 => [a[0] * f, a[1] * f, a[2] * f];
  const w = P[0]!;
  const vMedio = resta(P[9]!, w);
  const nMedio = norma(vMedio) + eps;
  const eY = escala(vMedio, 1 / nMedio);
  const vT = resta(P[17]!, P[5]!);
  const vTo = resta(vT, escala(eY, punto(vT, eY)));
  const eX = escala(vTo, 1 / (norma(vTo) + eps));
  const z: V3 = [
    eX[1] * eY[2] - eX[2] * eY[1],
    eX[2] * eY[0] - eX[0] * eY[2],
    eX[0] * eY[1] - eX[1] * eY[0],
  ];
  const eZ = escala(z, 1 / (norma(z) + eps));
  const out: number[] = [];
  for (const q of P) {
    const d = resta(q, w);
    out.push(punto(d, eX) / nMedio, punto(d, eY) / nMedio, punto(d, eZ) / nMedio);
  }
  return out;
}

/**
 * Retraso para no rebotar entre configuraciones: promedia el puntaje de cada clase en los
 * últimos `ventana` cuadros y solo cambia cuando otra encabeza `confirmar` cuadros seguidos
 * (≈ 0.3 s), con ventaja mínima `margen` y siendo también la del cuadro actual.
 */
export function crearEstabilizador({ ventana = 8, confirmar = 5, margen = 1, olvidar = 15 } = {}) {
  let hist: Ranking[] = [];
  let actual: string | null = null;
  let pendiente: string | null = null;
  let n = 0;
  let sinMano = 0;
  const borrar = () => {
    hist = [];
    actual = null;
    pendiente = null;
    n = 0;
  };
  return {
    reiniciar() {
      borrar();
      sinMano = 0;
    },
    empujar(r: Resultado | null): { clase: string | null; ranking: Ranking } {
      if (!r) {
        if (++sinMano >= olvidar) borrar();
        return { clase: actual, ranking: [] };
      }
      sinMano = 0;
      hist.push(r.ranking);
      if (hist.length > ventana) hist.shift();
      const suma: Record<string, number> = {};
      for (const rk of hist)
        for (const o of rk) suma[o.clase] = (suma[o.clase] ?? 0) + o.puntaje / hist.length;
      const orden = Object.entries(suma).sort((a, b) => b[1] - a[1]);
      const [lider, p1] = orden[0]!;
      const ventaja = p1 - (orden[1]?.[1] ?? 0);
      if (actual === null) {
        if (hist.length >= Math.min(confirmar, ventana) && ventaja >= margen) actual = lider;
      } else if (lider !== actual) {
        if (lider === r.clase) {
          if (lider === pendiente) n++;
          else {
            pendiente = lider;
            n = 1;
          }
        }
        if (n >= confirmar && ventaja >= margen) {
          actual = lider;
          pendiente = null;
          n = 0;
        }
      } else {
        pendiente = null;
        n = 0;
      }
      const ranking = orden.map(([clase, puntaje]) => ({
        clase,
        votos: Math.floor(puntaje),
        puntaje,
      }));
      return { clase: actual, ranking };
    },
  };
}

/** Clase del modelo → familia de configuración del DLSM y de METADATOS (null si no existe). */
const FAMILIA: Record<string, string | null> = {
  "5-Garra": "5",
  "B-Palma": "B-P",
  "Dedo-Anular": null,
  "Dedo-Medio": null,
  Pico: null,
};
export const familiaDe = (clase: string): string | null =>
  clase in FAMILIA ? (FAMILIA[clase] ?? null) : clase;

/** Nombre para mostrar de cada clase. */
const NOMBRES: Record<string, string> = {
  "5-Garra": "5 (garra)",
  "B-Palma": "B (palma)",
  "Dedo-Anular": "Dedo anular",
  "Dedo-Medio": "Dedo medio",
};
export const nombreClase = (clase: string) => NOMBRES[clase] ?? clase;

// ---------- Carga de MediaPipe y del modelo (solo en el navegador) ----------

type Landmarker = {
  detect: (img: HTMLImageElement | HTMLCanvasElement) => SalidaMP;
  detectForVideo: (v: HTMLVideoElement, t: number) => SalidaMP;
  setOptions: (o: { runningMode: "IMAGE" | "VIDEO" }) => Promise<void>;
};
type SalidaMP = {
  landmarks?: { x: number; y: number; z: number }[][];
  worldLandmarks?: Punto[][];
};
export type Mano = { p: { x: number; y: number }[]; w: Punto[] };

export type Reconocedor = Awaited<ReturnType<typeof cargarReconocedor>>;

let cargando: ReturnType<typeof cargarSinCache> | null = null;
export function cargarReconocedor() {
  cargando ??= cargarSinCache();
  cargando.catch(() => (cargando = null));
  return cargando;
}

async function cargarSinCache() {
  // El paquete de MediaPipe vive en public/, fuera del empaquetado de Vite.
  const importar = new Function("u", "return import(u)") as (u: string) => Promise<{
    FilesetResolver: { forVisionTasks: (base: string) => Promise<unknown> };
    HandLandmarker: { createFromOptions: (f: unknown, o: unknown) => Promise<Landmarker> };
  }>;
  const abs = (r: string) => new URL(BASE + r, location.href).href;
  const [mp, meta, buf, tarea] = await Promise.all([
    importar(abs("vision_bundle.mjs")),
    fetch(BASE + "cm30.json").then((r) => r.json() as Promise<MetaSVM>),
    fetch(BASE + "cm30.bin").then((r) => r.arrayBuffer()),
    fetch(BASE + "hand_landmarker.task").then((r) => r.arrayBuffer()),
  ]);
  const archivos = await mp.FilesetResolver.forVisionTasks(abs("wasm"));
  const detector = await mp.HandLandmarker.createFromOptions(archivos, {
    baseOptions: { modelAssetBuffer: new Uint8Array(tarea) },
    runningMode: "VIDEO",
    numHands: 1,
  });
  const svm = crearSVM(meta, buf);
  let modo: "IMAGE" | "VIDEO" = "VIDEO";
  let ts = 0;
  const leer = (res: SalidaMP): Mano | null =>
    res.landmarks?.[0] && res.worldLandmarks?.[0]
      ? { p: res.landmarks[0], w: res.worldLandmarks[0] }
      : null;
  const usarModo = async (m: "IMAGE" | "VIDEO") => {
    if (modo !== m) {
      await detector.setOptions({ runningMode: m });
      modo = m;
    }
  };
  return {
    svm,
    async manoEnVideo(v: HTMLVideoElement) {
      await usarModo("VIDEO");
      ts = Math.max(ts + 1, Math.round(performance.now()));
      return leer(detector.detectForVideo(v, ts));
    },
    async manoEnImagen(img: HTMLImageElement) {
      await usarModo("IMAGE");
      return leer(detector.detect(img));
    },
    clasificar(m: Mano, izquierda: boolean) {
      return svm.evaluar(proyectarPalma(m.w, izquierda));
    },
  };
}
