import { Link, useRouterState } from "@tanstack/react-router";
import {
  CircleHelp,
  FlaskConical,
  Hand,
  History,
  Home,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  PersonStanding,
  Search,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

const nav = [
  ["Inicio", "/", Home],
  ["Buscar", "/buscar", Search],
  ["Búsqueda fonológica", "/busqueda-fonologica", FlaskConical],
  ["Avatar", "/avatar", PersonStanding],
  ["Reconocimiento", "/reconocimiento", Hand],
  ["Historial", "/historial", History],
] as const;

const CLAVE = "lsm-barra-guardada";

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // Barra lateral guardada: solo se ven los íconos y el contenido gana espacio.
  const [guardada, setGuardada] = useState(false);
  useEffect(() => {
    try {
      setGuardada(localStorage.getItem(CLAVE) === "1");
    } catch {
      /* sin almacenamiento: se queda abierta */
    }
  }, []);
  const alternar = () =>
    setGuardada((g) => {
      try {
        localStorage.setItem(CLAVE, g ? "0" : "1");
      } catch {
        /* sin almacenamiento */
      }
      return !g;
    });

  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const title =
    nav.find((item) => item[1] === pathname)?.[0] ??
    (pathname.startsWith("/glosas/") ? "Detalle de glosa" : "Corpus de Lengua de Señas");

  const sidebar = (mini: boolean) => (
    <>
      <div
        className={"flex items-center pb-5 pt-6 " + (mini ? "flex-col gap-3 px-3" : "gap-2 px-5")}
      >
        <Link
          to="/"
          onClick={() => setOpen(false)}
          title="Corpus LSM"
          className="flex min-w-0 items-center gap-3"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary font-display text-xs font-bold text-primary-foreground">
            LSM
          </span>
          {!mini && (
            <span className="min-w-0">
              <strong className="block font-display text-lg text-sidebar-foreground">
                Corpus LSM
              </strong>
              <small className="block text-[10px] uppercase tracking-[0.15em] text-sidebar-muted">
                Lengua de Señas Mexicana
              </small>
            </span>
          )}
        </Link>
      </div>
      <div className="border-t border-sidebar-border px-3">
        {mini ? (
          <div className="pt-4" />
        ) : (
          <p className="px-3 pb-2 pt-4 text-[10px] uppercase tracking-[0.2em] text-sidebar-muted">
            Navegación
          </p>
        )}
        <nav className="space-y-1">
          {nav.map(([label, to, Icon]) => (
            <Link
              key={to}
              to={to}
              onClick={() => setOpen(false)}
              title={mini ? label : undefined}
              aria-label={mini ? label : undefined}
              activeOptions={{ exact: to === "/" }}
              className={
                "flex items-center gap-2.5 rounded-lg py-2.5 text-sm text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground " +
                (mini ? "justify-center px-0" : "px-3")
              }
              activeProps={{
                className: "bg-sidebar-accent text-sidebar-foreground ring-1 ring-sidebar-border",
              }}
            >
              <Icon size={mini ? 18 : 16} className="shrink-0" />
              {!mini && label}
            </Link>
          ))}
        </nav>
      </div>
      <div className="mt-5 px-3">
        {!mini && (
          <p className="px-3 pb-2 pt-3 text-[10px] uppercase tracking-[0.2em] text-sidebar-muted">
            Proyecto
          </p>
        )}
        <Link
          to="/acerca"
          onClick={() => setOpen(false)}
          title={mini ? "Acerca del proyecto" : undefined}
          aria-label={mini ? "Acerca del proyecto" : undefined}
          className={
            "flex items-center gap-2.5 rounded-lg py-2.5 text-sm text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground " +
            (mini ? "justify-center px-0" : "px-3")
          }
        >
          <CircleHelp size={mini ? 18 : 16} className="shrink-0" />
          {!mini && "Acerca del proyecto"}
        </Link>
      </div>
      {!mini && (
        <div className="mt-auto px-6 py-5 text-[11px] text-sidebar-muted">Corpus LSM · Beta</div>
      )}
    </>
  );

  return (
    <div className="min-h-screen bg-background font-body text-foreground lg:flex">
      <aside
        className={
          "sticky top-0 hidden h-screen shrink-0 flex-col bg-sidebar transition-[width] duration-200 lg:flex " +
          (guardada ? "w-[72px]" : "w-64")
        }
      >
        {sidebar(guardada)}
      </aside>
      {open && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <Button
            variant="ghost"
            aria-label="Cerrar menú"
            onClick={() => setOpen(false)}
            className="absolute inset-0 h-auto w-full rounded-none bg-overlay"
          />
          <aside className="relative flex h-full w-72 flex-col bg-sidebar shadow-2xl">
            {sidebar(false)}
            <Button
              variant="ghost"
              size="icon"
              aria-label="Cerrar menú"
              onClick={() => setOpen(false)}
              className="absolute right-3 top-3 text-sidebar-foreground"
            >
              <X />
            </Button>
          </aside>
        </div>
      )}
      <main className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur-md">
          <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 sm:px-8">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              aria-label="Abrir menú"
              onClick={() => setOpen(true)}
            >
              <Menu />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="hidden text-muted-foreground lg:inline-flex"
              aria-label={guardada ? "Mostrar la barra lateral" : "Guardar la barra lateral"}
              title={guardada ? "Mostrar la barra lateral" : "Guardar la barra lateral"}
              aria-pressed={guardada}
              onClick={alternar}
            >
              {guardada ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
            <span className="hidden text-sm text-muted-foreground sm:block">
              Corpus LSM <span className="mx-2 text-border">/</span>{" "}
              <strong className="font-medium text-foreground">{title}</strong>
            </span>
            <span className="ml-auto rounded-full bg-accent-soft px-2.5 py-1 text-[10px] font-medium text-accent">
              Beta
            </span>
            <span className="hidden size-8 place-items-center rounded-full bg-primary-soft text-primary md:grid">
              <UserRound size={16} />
            </span>
          </div>
        </header>
        {children}
      </main>
    </div>
  );
}
