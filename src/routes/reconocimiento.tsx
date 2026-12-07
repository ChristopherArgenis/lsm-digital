import { createFileRoute } from "@tanstack/react-router";
import {
  Camera,
  CameraOff,
  Hand,
  ImageUp,
  LoaderCircle,
  ServerCrash,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Paginador, TarjetaSena } from "@/components/corpus/BusquedaMetadatos";
import { Button } from "@/components/ui/button";
import { API_URL, api, cargarFotos, fotoDe, type SenaResumen } from "@/lib/lsm-api";
import {
  cargarReconocedor,
  crearEstabilizador,
  familiaDe,
  nombreClase,
  type Mano,
  type Ranking,
  type Reconocedor,
} from "@/lib/reconocimiento";

// «Buscar con la mano»: se reconoce la configuración manual con la cámara (o una foto)
// y se muestran la foto del DLSM y las señas del corpus que la usan.
export const Route = createFileRoute("/reconocimiento")({
  head: () => ({
    meta: [
      { title: "Reconocimiento — SIGNA" },
      {
        name: "description",
        content: "Busca señas haciendo la configuración manual frente a la cámara.",
      },
    ],
  }),
  component: ReconocimientoView,
});

const PAGINA = 12;
const UNIONES = [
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

type Estado = "inactivo" | "cargando" | "listo" | "error";
type Lectura = { clase: string | null; ranking: Ranking; crudo: string | null; hayMano: boolean };

function ReconocimientoView() {
  const video = useRef<HTMLVideoElement>(null);
  const foto = useRef<HTMLImageElement>(null);
  const lienzo = useRef<HTMLCanvasElement>(null);
  const flujo = useRef<MediaStream | null>(null);
  const reconocedor = useRef<Reconocedor | null>(null);
  const estab = useRef(crearEstabilizador());
  const zurda = useRef(false);

  const [estado, setEstado] = useState<Estado>("inactivo");
  const [fuente, setFuente] = useState<"camara" | "foto" | null>(null);
  const [aviso, setAviso] = useState("");
  const [mano, setMano] = useState<"der" | "izq">("der");
  const [lectura, setLectura] = useState<Lectura | null>(null);
  const [fotos, setFotos] = useState<Record<string, string>>({});
  const [senas, setSenas] = useState<SenaResumen[] | null>(null);
  const [pagina, setPagina] = useState(0);
  const [sinApi, setSinApi] = useState(false);

  useEffect(() => {
    cargarFotos().then(setFotos);
  }, []);
  useEffect(() => {
    zurda.current = mano === "izq";
    estab.current.reiniciar();
  }, [mano]);

  const clase = lectura?.clase ?? null;
  const familia = clase ? familiaDe(clase) : null;

  // Señas del corpus con la configuración reconocida como mano principal.
  useEffect(() => {
    setPagina(0);
    if (!familia) {
      setSenas(clase ? [] : null);
      return;
    }
    let vigente = true;
    api
      .buscarMetadatos({ cm_dominante: familia })
      .then((r) => {
        if (!vigente) return;
        setSenas(r);
        setSinApi(false);
      })
      .catch(() => vigente && setSinApi(true));
    return () => {
      vigente = false;
    };
  }, [clase, familia]);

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

  const dibujar = useCallback((m: Mano | null, el: HTMLElement | null) => {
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
    const ancho =
      el instanceof HTMLVideoElement ? el.videoWidth : (el as HTMLImageElement).naturalWidth;
    const alto =
      el instanceof HTMLVideoElement ? el.videoHeight : (el as HTMLImageElement).naturalHeight;
    const s = Math.min(r.width / ancho, r.height / alto);
    const ox = (r.width - ancho * s) / 2;
    const oy = (r.height - alto * s) / 2;
    const xy = (q: { x: number; y: number } | undefined): [number, number] => [
      ox + (q?.x ?? 0) * ancho * s,
      oy + (q?.y ?? 0) * alto * s,
    ];
    g.lineWidth = 3;
    g.strokeStyle = "#5d93ff";
    for (const [a, b] of UNIONES as [number, number][]) {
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

  const encenderCamara = async () => {
    if (flujo.current) {
      detener();
      setFuente(null);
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
      const nombre = (e as Error).name;
      const causas: Record<string, string> = {
        NotAllowedError:
          "No se dio permiso para la cámara. Permítela en el candado de la barra de direcciones.",
        NotReadableError:
          "Otra aplicación está usando la cámara (Zoom, Teams, la app Cámara u otra pestaña). Ciérrala e inténtalo de nuevo.",
        NotFoundError: "No se encontró ninguna cámara conectada.",
      };
      setAviso(causas[nombre] ?? "No se pudo abrir la cámara.");
      return;
    }
    const v = video.current;
    v.srcObject = flujo.current;
    await v.play();
    setFuente("camara");
    setLectura(null);
    estab.current.reiniciar();
    let cuadro = 0;
    let estabPrevia: string | null = null;
    const paso = async () => {
      if (!flujo.current) return;
      if (v.readyState >= 2) {
        const m = await rec.manoEnVideo(v);
        dibujar(m, v);
        const r = m ? rec.clasificar(m, zurda.current) : null;
        const o = estab.current.empujar(r);
        // Se actualiza la pantalla cada 3 cuadros o cuando cambia la configuración.
        if (++cuadro % 3 === 0 || o.clase !== estabPrevia) {
          estabPrevia = o.clase;
          setLectura({ clase: o.clase, ranking: o.ranking, crudo: r?.clase ?? null, hayMano: !!m });
        }
      }
      requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
  };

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
      setLectura({ clase: null, ranking: [], crudo: null, hayMano: false });
      setAviso(
        "No se encontró una mano en la foto. Prueba con otra, con buena luz y la mano completa.",
      );
      return;
    }
    const r = rec.clasificar(m, zurda.current);
    setLectura({ clase: r.clase, ranking: r.ranking, crudo: r.clase, hayMano: true });
  };

  const total = reconocedor.current?.svm.totalVotos ?? 29;
  const otras = (lectura?.ranking ?? []).filter((o) => o.clase !== clase).slice(0, 3);
  const fotoClase = familia ? fotoDe(fotos, familia) : null;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-8 sm:py-8">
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
          aria-label="Resultado"
          aria-live="polite"
          className="rounded-lg border border-border bg-card"
        >
          <h2 className="border-b border-border px-5 py-3 text-sm font-semibold">Resultado</h2>
          <div className="flex items-center gap-4 px-5 py-5">
            <span className="grid size-28 shrink-0 place-items-center rounded-lg bg-background ring-2 ring-accent">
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
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
                Configuración manual
              </p>
              <p className="font-display text-4xl font-semibold leading-tight">
                {clase ? nombreClase(clase) : "—"}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {!lectura
                  ? "Aún no hay nada analizado."
                  : !lectura.hayMano
                    ? "No se ve una mano."
                    : !clase
                      ? `Confirmando… (${nombreClase(lectura.crudo ?? "")})`
                      : fuente === "camara"
                        ? "Mantén la mano quieta un momento."
                        : "Resultado de la foto."}
              </p>
            </div>
          </div>
          <div className="border-t border-border px-5 py-4">
            <h3 className="text-xs font-semibold uppercase tracking-[0.15em] text-muted-foreground">
              Otras posibles
            </h3>
            {otras.length ? (
              <ul className="mt-3 space-y-2">
                {otras.map((o) => (
                  <li
                    key={o.clase}
                    className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2 text-sm"
                  >
                    <span className="truncate font-medium">{nombreClase(o.clase)}</span>
                    <span className="h-2 overflow-hidden rounded-full bg-muted">
                      <span
                        className="block h-full rounded-full bg-primary"
                        style={{ width: `${Math.max(0, (o.votos / total) * 100)}%` }}
                      />
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {o.votos} de {total}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">—</p>
            )}
          </div>
        </section>
      </div>

      {sinApi && (
        <div className="mt-6 flex gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <ServerCrash className="shrink-0 text-destructive" size={20} />
          <p>
            La configuración se reconoce, pero no hay conexión con la API en{" "}
            <code className="rounded bg-muted px-1">{API_URL}</code> para traer las señas. Enciende
            PostgreSQL y arranca el Backend.
          </p>
        </div>
      )}

      {clase && senas && (
        <section className="mt-6">
          <div className="flex justify-between gap-3">
            <h2 className="font-display text-xl font-semibold">
              Señas con la configuración {nombreClase(clase)}
            </h2>
            <span className="text-sm text-muted-foreground">
              {senas.length.toLocaleString("es-MX")} señas
            </span>
          </div>
          {senas.length === 0 ? (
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
          )}
        </section>
      )}
    </div>
  );
}
