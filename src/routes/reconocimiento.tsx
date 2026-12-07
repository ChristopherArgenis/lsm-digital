import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Camera,
  CameraOff,
  Hand,
  ImageUp,
  LoaderCircle,
  ServerCrash,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Paginador, TarjetaSena } from "@/components/corpus/BusquedaMetadatos";
import { Button } from "@/components/ui/button";
import { addHistory } from "@/hooks/use-corpus-local";
import { API_URL, api, cargarFotos, fotoDe, type SenaResumen } from "@/lib/lsm-api";
import {
  cargarReconocedor,
  crearEstabilizador,
  familiaDe,
  nombreClase,
  type Mano,
  type Reconocedor,
} from "@/lib/reconocimiento";

// «Buscar con la mano»: se reconoce la configuración manual con la cámara (o una foto).
// Al confirmarla hay 5 s para verla; luego la cámara se difumina y en su lugar aparecen
// los resultados (/reconocimiento?cm=L), que también quedan en el Historial.
export const Route = createFileRoute("/reconocimiento")({
  validateSearch: z.object({ cm: z.string().optional().catch(undefined) }),
  head: () => ({
    meta: [
      { title: "Reconocimiento — SIGNA" },
      {
        name: "description",
        content: "Busca señas haciendo la configuración manual frente a la cámara.",
      },
    ],
  }),
  component: ReconocimientoRuta,
});

const PAGINA = 12;
const ESPERA = 5000;
const FUNDIDO = 500;
const UNIONES: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [0, 17],
];

// Si se vuelve de los resultados con la flecha, la cámara se enciende sola.
let reanudarCamara = false;

function ReconocimientoRuta() {
  const { cm } = Route.useSearch();
  const navigate = useNavigate();
  const [fotos, setFotos] = useState<Record<string, string>>({});
  useEffect(() => {
    cargarFotos().then(setFotos);
  }, []);

  const verResultados = useCallback(
    (clase: string) => navigate({ to: "/reconocimiento", search: { cm: clase } }),
    [navigate],
  );
  const volver = useCallback(() => {
    reanudarCamara = true;
    navigate({ to: "/reconocimiento", search: {} });
  }, [navigate]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-8 sm:py-8">
      {cm ? (
        <ResultadosView key={cm} clase={cm} fotos={fotos} onVolver={volver} />
      ) : (
        <CamaraView fotos={fotos} onConfirmada={verResultados} />
      )}
    </div>
  );
}

/** Aparece con un difuminado: de borroso y transparente a nítido. */
function useEntrada() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    "transition-[opacity,filter,transform] duration-500 ease-out " +
    (visible ? "opacity-100 blur-0 scale-100" : "opacity-0 blur-md scale-[0.98]")
  );
}

// ---------------------------------------------------------------- Cámara

type Lectura = { clase: string | null; crudo: string | null; hayMano: boolean };

function CamaraView({
  fotos,
  onConfirmada,
}: {
  fotos: Record<string, string>;
  onConfirmada: (clase: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const foto = useRef<HTMLImageElement>(null);
  const lienzo = useRef<HTMLCanvasElement>(null);
  const flujo = useRef<MediaStream | null>(null);
  const reconocedor = useRef<Reconocedor | null>(null);
  const estab = useRef(crearEstabilizador());
  const zurda = useRef(false);

  const [estado, setEstado] = useState<"inactivo" | "cargando" | "listo" | "error">("inactivo");
  const [fuente, setFuente] = useState<"camara" | "foto" | null>(null);
  const [aviso, setAviso] = useState("");
  const [mano, setMano] = useState<"der" | "izq">("der");
  const [lectura, setLectura] = useState<Lectura | null>(null);
  const [restante, setRestante] = useState(ESPERA);
  const [saliendo, setSaliendo] = useState(false);
  const entrada = useEntrada();

  useEffect(() => {
    zurda.current = mano === "izq";
    estab.current.reiniciar();
  }, [mano]);

  const clase = lectura?.clase ?? null;
  const fotoClase = clase && familiaDe(clase) ? fotoDe(fotos, familiaDe(clase)!) : null;

  const preparar = useCallback(async () => {
    if (reconocedor.current) return reconocedor.current;
    setEstado("cargando");
    try {
      reconocedor.current = await cargarReconocedor();
      setEstado("listo");
      return reconocedor.current;
    } catch {
      setEstado("error");
      setAviso("No se pudo cargar el modelo. Recarga la página e inténtalo de nuevo.");
      return null;
    }
  }, []);

  const dibujar = useCallback((m: Mano | null, el: HTMLVideoElement | HTMLImageElement | null) => {
    const cv = lienzo.current;
    if (!cv || !el) return;
    const r = el.getBoundingClientRect();
    cv.width = r.width;
    cv.height = r.height;
    const g = cv.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, cv.width, cv.height);
    if (!m) return;
    // La imagen se ajusta con object-contain: se calcula el área que ocupa de verdad.
    const ancho = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
    const alto = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
    const s = Math.min(r.width / ancho, r.height / alto);
    const ox = (r.width - ancho * s) / 2;
    const oy = (r.height - alto * s) / 2;
    const xy = (q: { x: number; y: number } | undefined): [number, number] => [
      ox + (q?.x ?? 0) * ancho * s,
      oy + (q?.y ?? 0) * alto * s,
    ];
    g.lineWidth = 3;
    g.strokeStyle = "#5d93ff";
    for (const [a, b] of UNIONES) {
      const [x1, y1] = xy(m.p[a]);
      const [x2, y2] = xy(m.p[b]);
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
    }
    g.fillStyle = "#fff";
    for (const q of m.p) {
      const [x, y] = xy(q);
      g.beginPath();
      g.arc(x, y, 4, 0, 7);
      g.fill();
    }
  }, []);

  const detener = useCallback(() => {
    flujo.current?.getTracks().forEach((t) => t.stop());
    flujo.current = null;
    if (video.current) video.current.srcObject = null;
  }, []);
  useEffect(() => detener, [detener]);

  const encenderCamara = useCallback(async () => {
    if (flujo.current) {
      detener();
      setFuente(null);
      setLectura(null);
      dibujar(null, video.current);
      return;
    }
    setAviso("");
    const rec = await preparar();
    if (!rec || !video.current) return;
    try {
      flujo.current = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
    } catch (e) {
      const causas: Record<string, string> = {
        NotAllowedError:
          "No se dio permiso para la cámara. Permítela en el candado de la barra de direcciones.",
        NotReadableError:
          "Otra aplicación está usando la cámara (Zoom, Teams, la app Cámara u otra pestaña). Ciérrala e inténtalo de nuevo.",
        NotFoundError: "No se encontró ninguna cámara conectada.",
      };
      setAviso(causas[(e as Error).name] ?? "No se pudo abrir la cámara.");
      return;
    }
    const v = video.current;
    v.srcObject = flujo.current;
    await v.play();
    setFuente("camara");
    setLectura(null);
    estab.current.reiniciar();
    let cuadro = 0;
    let previa: string | null = null;
    const paso = async () => {
      if (!flujo.current) return;
      if (v.readyState >= 2) {
        const m = await rec.manoEnVideo(v);
        dibujar(m, v);
        const r = m ? rec.clasificar(m, zurda.current) : null;
        const o = estab.current.empujar(r);
        // Se actualiza la pantalla cada 3 cuadros o cuando cambia la configuración.
        if (++cuadro % 3 === 0 || o.clase !== previa) {
          previa = o.clase;
          setLectura({ clase: o.clase, crudo: r?.clase ?? null, hayMano: !!m });
        }
      }
      requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
  }, [detener, dibujar, preparar]);

  // Al volver de los resultados con la flecha, se retoma la cámara.
  useEffect(() => {
    if (reanudarCamara) {
      reanudarCamara = false;
      void encenderCamara();
    }
  }, [encenderCamara]);

  const subirFoto = async (archivo: File) => {
    detener();
    setAviso("");
    const rec = await preparar();
    const img = foto.current;
    if (!rec || !img) return;
    setFuente("foto");
    img.src = URL.createObjectURL(archivo);
    await img.decode();
    const m = await rec.manoEnImagen(img);
    dibujar(m, img);
    if (!m) {
      setLectura({ clase: null, crudo: null, hayMano: false });
      setAviso(
        "No se encontró una mano en la foto. Prueba con otra, con buena luz y la mano completa.",
      );
      return;
    }
    const r = rec.clasificar(m, zurda.current);
    setLectura({ clase: r.clase, crudo: r.clase, hayMano: true });
  };

  // Cuenta de 5 s desde que se confirma una configuración; si cambia, vuelve a empezar.
  useEffect(() => {
    if (!clase) {
      setRestante(ESPERA);
      return;
    }
    const fin = Date.now() + ESPERA;
    setRestante(ESPERA);
    const id = setInterval(() => {
      const r = Math.max(0, fin - Date.now());
      setRestante(r);
      if (r === 0) {
        clearInterval(id);
        setSaliendo(true);
        setTimeout(() => {
          detener();
          onConfirmada(clase);
        }, FUNDIDO);
      }
    }, 100);
    return () => clearInterval(id);
  }, [clase, detener, onConfirmada]);

  const segundos = Math.ceil(restante / 1000);

  return (
    <div
      className={
        saliendo
          ? "pointer-events-none opacity-0 blur-md scale-[0.98] transition-[opacity,filter,transform] duration-500 ease-in"
          : entrada
      }
    >
      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
        Buscar con la mano
      </p>
      <h1 className="mt-2 font-display text-3xl font-semibold">Reconocimiento</h1>
      <p className="mt-2 max-w-3xl text-muted-foreground">
        Haz una configuración manual frente a la cámara. SIGNA la reconoce y te muestra las señas
        del corpus que la usan. Reconoce la forma de la mano, no la seña completa.
      </p>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <section aria-label="Cámara o foto" className="rounded-lg border border-border bg-card p-3">
          <div className="relative grid aspect-[4/3] place-items-center overflow-hidden rounded-md bg-foreground/95">
            <video
              ref={video}
              playsInline
              muted
              hidden={fuente !== "camara"}
              className="absolute inset-0 h-full w-full -scale-x-100 object-contain"
            />
            <img
              ref={foto}
              alt="Foto analizada"
              hidden={fuente !== "foto"}
              className="absolute inset-0 h-full w-full object-contain"
            />
            <canvas
              ref={lienzo}
              aria-hidden="true"
              className={
                "pointer-events-none absolute inset-0 h-full w-full " +
                (fuente === "camara" ? "-scale-x-100" : "")
              }
            />
            {!fuente && (
              <div className="px-6 text-center text-background">
                <span className="mx-auto grid size-14 place-items-center rounded-full bg-background/10">
                  {estado === "cargando" ? (
                    <LoaderCircle size={26} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Hand size={26} aria-hidden="true" />
                  )}
                </span>
                <p className="mt-4 font-medium">
                  {estado === "cargando"
                    ? "Cargando el modelo…"
                    : "Enciende la cámara o sube una foto"}
                </p>
                <p className="mt-1 text-sm text-background/70">
                  Una mano a la vista, con buena luz y sin otras manos alrededor.
                </p>
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button onClick={encenderCamara} disabled={estado === "cargando"} className="gap-2">
              {fuente === "camara" ? <CameraOff size={16} /> : <Camera size={16} />}
              {fuente === "camara" ? "Detener cámara" : "Usar cámara"}
            </Button>
            <Button asChild variant="outline" className="gap-2">
              <label>
                <ImageUp size={16} />
                Subir foto
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  disabled={estado === "cargando"}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void subirFoto(f);
                    e.target.value = "";
                  }}
                />
              </label>
            </Button>
            <label className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
              Mano
              <select
                value={mano}
                onChange={(e) => setMano(e.target.value as "der" | "izq")}
                className="h-9 rounded-md border border-input bg-background px-2 text-foreground"
              >
                <option value="der">Derecha</option>
                <option value="izq">Izquierda (zurdos)</option>
              </select>
            </label>
          </div>
          {aviso && (
            <p
              role="alert"
              className="mt-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {aviso}
            </p>
          )}
          <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck size={14} className="shrink-0" aria-hidden="true" />
            El video no sale de tu computadora: todo se analiza aquí, en el navegador.
          </p>
        </section>

        <section
          aria-label="Configuración reconocida"
          aria-live="polite"
          className="flex flex-col rounded-lg border border-border bg-card"
        >
          <h2 className="border-b border-border px-5 py-3 text-sm font-semibold">
            Configuración reconocida
          </h2>
          <div className="flex flex-1 flex-col items-center justify-center gap-4 px-5 py-8 text-center">
            <span
              className={
                "grid size-40 place-items-center rounded-xl bg-background ring-2 transition-all duration-300 " +
                (clase ? "ring-accent shadow-lg" : "ring-border")
              }
            >
              {fotoClase ? (
                <img
                  src={fotoClase}
                  alt={`Foto del DLSM de la configuración ${clase}`}
                  className="h-36 w-36 object-contain"
                />
              ) : (
                <Hand size={44} className="text-muted-foreground" aria-hidden="true" />
              )}
            </span>
            <p className="font-display text-5xl font-semibold leading-none">
              {clase ? nombreClase(clase) : "—"}
            </p>
            <p className="text-sm text-muted-foreground">
              {!lectura
                ? "Aún no hay nada analizado."
                : !lectura.hayMano && !clase
                  ? "No se ve una mano."
                  : !clase
                    ? "Reconociendo… mantén la mano quieta."
                    : `Mostrando sus señas en ${segundos} s`}
            </p>
            {clase && (
              <div className="w-full max-w-64">
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-100 ease-linear"
                    style={{ width: `${100 - (restante / ESPERA) * 100}%` }}
                  />
                </div>
                <Button
                  variant="link"
                  size="sm"
                  className="mt-2"
                  onClick={() => {
                    setSaliendo(true);
                    setTimeout(() => {
                      detener();
                      onConfirmada(clase);
                    }, FUNDIDO);
                  }}
                >
                  Ver ahora
                </Button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Resultados

function ResultadosView({
  clase,
  fotos,
  onVolver,
}: {
  clase: string;
  fotos: Record<string, string>;
  onVolver: () => void;
}) {
  const entrada = useEntrada();
  const familia = familiaDe(clase);
  const fotoClase = familia ? fotoDe(fotos, familia) : null;
  const [senas, setSenas] = useState<SenaResumen[] | null>(null);
  const [pagina, setPagina] = useState(0);
  const [sinApi, setSinApi] = useState(false);

  // Queda en el Historial para poder volver a este resultado.
  useEffect(() => {
    addHistory({
      id: `cm-${clase}`,
      label: `Configuración ${nombreClase(clase)}`,
      kind: "Reconocimiento",
      path: `/reconocimiento?cm=${encodeURIComponent(clase)}`,
    });
  }, [clase]);

  useEffect(() => {
    if (!familia) {
      setSenas([]);
      return;
    }
    let vigente = true;
    api
      .buscarMetadatos({ cm_dominante: familia })
      .then((r) => vigente && setSenas(r))
      .catch(() => vigente && setSinApi(true));
    return () => {
      vigente = false;
    };
  }, [familia]);

  return (
    <div className={entrada}>
      <div className="flex items-center gap-3">
        <Button
          variant="outline"
          size="icon"
          onClick={onVolver}
          aria-label="Volver a la cámara"
          title="Volver a la cámara"
          className="size-11 shrink-0"
        >
          <ArrowLeft />
        </Button>
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
          Reconocimiento · Resultado
        </p>
      </div>

      <section
        aria-label="Configuración reconocida"
        className="mt-5 flex flex-wrap items-center gap-5 rounded-lg border border-border bg-card p-5"
      >
        <span className="grid size-28 shrink-0 place-items-center rounded-xl bg-background ring-2 ring-accent">
          {fotoClase ? (
            <img
              src={fotoClase}
              alt={`Foto del DLSM de la configuración ${clase}`}
              className="h-24 w-24 object-contain"
            />
          ) : (
            <Hand size={36} className="text-muted-foreground" aria-hidden="true" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
            Configuración manual
          </p>
          <h1 className="font-display text-4xl font-semibold leading-tight">
            {nombreClase(clase)}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {senas === null
              ? sinApi
                ? "Sin conexión con la API."
                : "Buscando señas…"
              : `${senas.length.toLocaleString("es-MX")} señas del corpus la usan como mano principal.`}
          </p>
        </div>
      </section>

      {sinApi && (
        <div className="mt-4 flex gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <ServerCrash className="shrink-0 text-destructive" size={20} />
          <p>
            No hay conexión con la API en <code className="rounded bg-muted px-1">{API_URL}</code>{" "}
            para traer las señas. Enciende PostgreSQL y arranca el Backend.
          </p>
        </div>
      )}

      {senas &&
        (senas.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
            {familia
              ? "Ninguna seña del corpus usa esta configuración como mano principal."
              : "Esta configuración no está en el DLSM, así que no hay señas del corpus con ella."}
          </div>
        ) : (
          <>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {senas.slice(pagina * PAGINA, (pagina + 1) * PAGINA).map((s) => (
                <TarjetaSena key={s.id_sena} sena={s} fotos={fotos} />
              ))}
            </div>
            <Paginador
              pagina={pagina}
              total={senas.length}
              porPagina={PAGINA}
              onCambiar={setPagina}
            />
          </>
        ))}
    </div>
  );
}
