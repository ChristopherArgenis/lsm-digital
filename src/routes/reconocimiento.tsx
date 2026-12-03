import { createFileRoute } from "@tanstack/react-router";
import { Camera, Hand, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";

// Sección donde se conectará el modelo que reconoce qué glosa se hace con la seña.
export const Route = createFileRoute("/reconocimiento")({
  head: () => ({
    meta: [
      { title: "Reconocimiento — Corpus LSM" },
      {
        name: "description",
        content: "Reconoce la glosa de una seña a partir de un video o la cámara.",
      },
    ],
  }),
  component: ReconocimientoView,
});

function ReconocimientoView() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-8 sm:py-8">
      <div className="flex items-center gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
          Modelo de reconocimiento
        </p>
        <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[10px] font-medium text-accent">
          En preparación
        </span>
      </div>
      <h1 className="mt-2 font-display text-3xl font-semibold">Reconocimiento</h1>
      <p className="mt-2 max-w-3xl text-muted-foreground">
        Haz la seña frente a la cámara o sube un video. El modelo dirá qué glosa reconoce y abrirá
        su ficha del corpus. El modelo todavía no está conectado.
      </p>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <section
          aria-label="Entrada de la seña"
          className="grid min-h-[380px] place-items-center rounded-lg border border-dashed border-border bg-card p-6 text-center"
        >
          <div>
            <span className="mx-auto grid size-14 place-items-center rounded-full bg-primary-soft text-primary">
              <Hand size={26} aria-hidden="true" />
            </span>
            <p className="mt-4 font-medium">Aquí se verá la cámara o el video</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Se activará cuando el modelo esté conectado a la API.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button disabled className="gap-2">
                <Camera size={16} />
                Usar cámara
              </Button>
              <Button disabled variant="outline" className="gap-2">
                <Upload size={16} />
                Subir video
              </Button>
            </div>
          </div>
        </section>

        <section aria-label="Resultado" className="rounded-lg border border-border bg-card">
          <h2 className="border-b border-border px-5 py-3 text-sm font-semibold">Resultado</h2>
          <dl className="divide-y divide-border text-sm">
            {[
              ["Glosa reconocida", "—"],
              ["Confianza", "—"],
              ["Otras posibles", "—"],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 px-5 py-3">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </div>
  );
}
