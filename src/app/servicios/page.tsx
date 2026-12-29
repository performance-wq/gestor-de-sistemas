"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useStore } from "@/lib/store";
import { createClient } from "@/lib/supabase/client";
import { formatFecha } from "@/lib/ui";
import { Breadcrumb } from "@/components/Breadcrumb";
import { Modal } from "@/components/Modal";
import { Toast } from "@/components/Toast";

// Servicios adicionales (módulo interno): paquetes de cambios /
// implementaciones vendidos aparte. Cada paquete pertenece al mes de su
// incorporación, vence al cierre de ese mes y no es acumulable.

type EstadoCambio = "pendiente" | "en_gestion" | "hecho";

interface Cambio {
  id: string;
  descripcion: string;
  estado: EstadoCambio;
  fechaSolicitud: string;
  fechaCompletado: string | null;
  creadoPorNombre: string | null;
}

interface Servicio {
  id: string;
  proyectoId: string | null;
  proyectoNombre: string;
  mes: string; // YYYY-MM
  cantidad: number;
  monto: number;
  fechaIncorporacion: string;
  notas: string | null;
  creadoPor: string | null;
  creadoPorNombre: string | null;
  cambios: Cambio[];
}

const PAQUETES = [
  { cantidad: 5, monto: 50 },
  { cantidad: 10, monto: 80 },
];

const ESTADO_LABEL: Record<EstadoCambio, string> = {
  pendiente: "Pendiente",
  en_gestion: "En gestión",
  hecho: "Hecho",
};

const ESTADO_STYLE: Record<EstadoCambio, string> = {
  pendiente: "bg-slate-100 text-slate-600 ring-slate-200",
  en_gestion: "bg-amber-50 text-amber-700 ring-amber-200",
  hecho: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};

const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function hoyISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function etiquetaMes(mes: string): string {
  const [a, m] = mes.split("-").map(Number);
  const nombre = MESES[(m || 1) - 1] ?? "";
  return `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} ${a}`;
}

function moverMes(mes: string, delta: number): string {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(a, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

function ultimoDia(mes: string): string {
  const [a, m] = mes.split("-").map(Number);
  return `${mes}-${pad(new Date(a, m, 0).getDate())}`;
}

function dinero(n: number): string {
  return `$${n.toLocaleString("es-ES", {
    minimumFractionDigits: n % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function mensajeError(e: unknown, respaldo: string): string {
  if (e && typeof e === "object" && "message" in e) {
    const m = (e as { message?: unknown }).message;
    if (typeof m === "string" && m.trim()) return m;
  }
  return respaldo;
}

interface Resumen {
  paquetes: number;
  cobrado: number;
  incluidos: number;
  usados: number;
  hechos: number;
  enGestion: number;
  pendientes: number;
}

function resumir(lista: Servicio[]): Resumen {
  const r: Resumen = {
    paquetes: lista.length,
    cobrado: 0,
    incluidos: 0,
    usados: 0,
    hechos: 0,
    enGestion: 0,
    pendientes: 0,
  };
  for (const s of lista) {
    r.cobrado += s.monto;
    r.incluidos += s.cantidad;
    r.usados += s.cambios.length;
    for (const c of s.cambios) {
      if (c.estado === "hecho") r.hechos += 1;
      else if (c.estado === "en_gestion") r.enGestion += 1;
      else r.pendientes += 1;
    }
  }
  return r;
}

export default function ServiciosAdicionales() {
  const { proyectos, usuario, cargado } = useStore();
  const supabase = useMemo(() => createClient(), []);

  const mesActual = hoyISO().slice(0, 7);
  const [servicios, setServicios] = useState<Servicio[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [vista, setVista] = useState<"mes" | "historial">("mes");
  const [mes, setMes] = useState(mesActual);
  const [fProyecto, setFProyecto] = useState("Todos");
  const [abierto, setAbierto] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const [borrar, setBorrar] = useState<Servicio | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    const { data, error: err } = await supabase
      .from("servicios_adicionales")
      .select(
        "id,proyecto_id,proyecto_nombre,mes,cantidad,monto,fecha_incorporacion,notas,creado_por,creado_por_nombre,servicio_cambios(id,descripcion,estado,fecha_solicitud,fecha_completado,creado_por_nombre,created_at)",
      )
      .order("fecha_incorporacion", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(2000);
    if (err) {
      setError(
        "No se pudieron cargar los servicios adicionales. Revisa tu conexión e inténtalo de nuevo.",
      );
      setCargando(false);
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const lista: Servicio[] = ((data ?? []) as any[]).map((s) => ({
      id: s.id,
      proyectoId: s.proyecto_id ?? null,
      proyectoNombre: s.proyecto_nombre ?? "—",
      mes: String(s.mes ?? "").slice(0, 7),
      cantidad: Number(s.cantidad) || 0,
      monto: Number(s.monto) || 0,
      fechaIncorporacion: s.fecha_incorporacion,
      notas: s.notas ?? null,
      creadoPor: s.creado_por ?? null,
      creadoPorNombre: s.creado_por_nombre ?? null,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      cambios: ((s.servicio_cambios ?? []) as any[])
        .slice()
        .sort((a, b) =>
          String(a.created_at).localeCompare(String(b.created_at)),
        )
        .map((c) => ({
          id: c.id,
          descripcion: c.descripcion,
          estado: c.estado as EstadoCambio,
          fechaSolicitud: c.fecha_solicitud,
          fechaCompletado: c.fecha_completado ?? null,
          creadoPorNombre: c.creado_por_nombre ?? null,
        })),
    }));
    setServicios(lista);
    setError(null);
    setCargando(false);
  }, [supabase]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const filtrados = useMemo(
    () =>
      fProyecto === "Todos"
        ? servicios
        : servicios.filter((s) => s.proyectoId === fProyecto),
    [servicios, fProyecto],
  );

  const delMes = useMemo(
    () => filtrados.filter((s) => s.mes === mes),
    [filtrados, mes],
  );
  const resumenMes = useMemo(() => resumir(delMes), [delMes]);
  const mesVencido = mes < mesActual;

  const historial = useMemo(() => {
    const porMes = new Map<string, Servicio[]>();
    for (const s of filtrados) {
      const l = porMes.get(s.mes);
      if (l) l.push(s);
      else porMes.set(s.mes, [s]);
    }
    return Array.from(porMes.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([m, l]) => ({ mes: m, resumen: resumir(l) }));
  }, [filtrados]);

  // Proyectos para el filtro: los visibles + los que ya tienen registros.
  const opcionesProyecto = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of proyectos) m.set(p.id, p.nombre);
    for (const s of servicios)
      if (s.proyectoId && !m.has(s.proyectoId))
        m.set(s.proyectoId, s.proyectoNombre);
    return Array.from(m.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [proyectos, servicios]);

  async function eliminarServicio() {
    if (!borrar) return;
    setOcupado(true);
    const { error: err } = await supabase
      .from("servicios_adicionales")
      .delete()
      .eq("id", borrar.id);
    setOcupado(false);
    if (err) {
      setError(mensajeError(err, "No se pudo eliminar el paquete."));
      return;
    }
    setBorrar(null);
    setToast("Paquete eliminado");
    await cargar();
  }

  const esAdmin = usuario?.rol === "admin";

  return (
    <div>
      <Breadcrumb items={[{ label: "Servicios adicionales" }]} />
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Servicios adicionales
          </h1>
          <p className="mt-1 max-w-xl text-sm text-muted">
            Paquetes de cambios e implementaciones vendidos aparte. Cada
            paquete vale solo para el mes en que se incorporó: vence al cierre
            del mes y no se acumula.
          </p>
        </div>
        <button
          onClick={() => setNuevo(true)}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white shadow-sm transition-opacity hover:opacity-90"
        >
          + Registrar servicio
        </button>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-lg border border-border bg-surface p-0.5 text-sm font-medium">
          {(
            [
              ["mes", "Por mes"],
              ["historial", "Historial"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              onClick={() => setVista(v)}
              className={`rounded-md px-3 py-1.5 transition-colors ${
                vista === v
                  ? "bg-slate-100 text-foreground"
                  : "text-muted hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          value={fProyecto}
          onChange={(e) => setFProyecto(e.target.value)}
          aria-label="Filtrar por proyecto"
          className="max-w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-accent"
        >
          <option value="Todos">Todos los proyectos</option>
          {opcionesProyecto.map(([id, nombre]) => (
            <option key={id} value={id}>
              {nombre}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="mt-4 flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <span>{error}</span>
          <button
            onClick={() => setError(null)}
            aria-label="Cerrar aviso"
            className="shrink-0 font-semibold"
          >
            ✕
          </button>
        </div>
      )}

      {cargando || !cargado ? (
        <p className="mt-10 text-center text-sm text-muted">Cargando…</p>
      ) : vista === "mes" ? (
        <>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button
              onClick={() => setMes(moverMes(mes, -1))}
              aria-label="Mes anterior"
              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-muted transition-colors hover:text-foreground"
            >
              ‹
            </button>
            <input
              type="month"
              value={mes}
              onChange={(e) => e.target.value && setMes(e.target.value)}
              aria-label="Mes"
              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm outline-none focus:border-accent"
            />
            <button
              onClick={() => setMes(moverMes(mes, 1))}
              aria-label="Mes siguiente"
              className="rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-muted transition-colors hover:text-foreground"
            >
              ›
            </button>
            <span className="ml-1 text-sm font-semibold">
              {etiquetaMes(mes)}
            </span>
            {mes !== mesActual && (
              <button
                onClick={() => setMes(mesActual)}
                className="text-sm font-medium text-accent hover:underline"
              >
                Ir al mes actual
              </button>
            )}
            {mesVencido && (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-200">
                Mes cerrado
              </span>
            )}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Dato titulo="Paquetes" valor={String(resumenMes.paquetes)} />
            <Dato titulo="Cobrado" valor={dinero(resumenMes.cobrado)} />
            <Dato
              titulo="Cambios usados"
              valor={`${resumenMes.usados} de ${resumenMes.incluidos}`}
            />
            <Dato
              titulo="En gestión"
              valor={String(resumenMes.enGestion + resumenMes.pendientes)}
              nota={`${resumenMes.pendientes} pendientes`}
            />
            <Dato
              titulo={mesVencido ? "Vencidos sin usar" : "Disponibles"}
              valor={String(resumenMes.incluidos - resumenMes.usados)}
              nota={`${resumenMes.hechos} hechos`}
            />
          </div>

          {delMes.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-border bg-surface px-5 py-12 text-center">
              <p className="text-sm font-medium">
                No hay servicios adicionales en {etiquetaMes(mes).toLowerCase()}
              </p>
              <p className="mt-1 text-sm text-muted">
                Usa “Registrar servicio” para anotar un paquete vendido.
              </p>
            </div>
          ) : (
            <ul className="mt-6 space-y-3">
              {delMes.map((s) => (
                <TarjetaServicio
                  key={s.id}
                  servicio={s}
                  vencido={s.mes < mesActual}
                  abierto={abierto === s.id}
                  onToggle={() => setAbierto(abierto === s.id ? null : s.id)}
                  puedeEliminar={esAdmin || s.creadoPor === usuario?.id}
                  onEliminar={() => setBorrar(s)}
                  onCambio={async (msg) => {
                    setToast(msg);
                    await cargar();
                  }}
                  onError={setError}
                />
              ))}
            </ul>
          )}
        </>
      ) : historial.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-border bg-surface px-5 py-12 text-center text-sm text-muted">
          Aún no hay servicios adicionales registrados.
        </div>
      ) : (
        <div className="mt-5 overflow-x-auto rounded-xl border border-border bg-surface shadow-sm">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs font-medium uppercase tracking-wide text-muted">
                <th className="px-4 py-3">Mes</th>
                <th className="px-4 py-3 text-right">Paquetes</th>
                <th className="px-4 py-3 text-right">Cobrado</th>
                <th className="px-4 py-3 text-right">Usados</th>
                <th className="px-4 py-3 text-right">Hechos</th>
                <th className="px-4 py-3 text-right">En gestión</th>
                <th className="px-4 py-3 text-right">Sin usar</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {historial.map(({ mes: m, resumen: r }) => (
                <tr key={m}>
                  <td className="px-4 py-3 font-medium">
                    {etiquetaMes(m)}
                    {m === mesActual && (
                      <span className="ml-2 rounded-full bg-accent/10 px-2 py-0.5 text-xs font-medium text-accent">
                        actual
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {r.paquetes}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {dinero(r.cobrado)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {r.usados} de {r.incluidos}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {r.hechos}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {r.enGestion + r.pendientes}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {r.incluidos - r.usados}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => {
                        setMes(m);
                        setVista("mes");
                      }}
                      className="font-medium text-accent hover:underline"
                    >
                      Ver
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <NuevoServicioModal
        abierto={nuevo}
        mesSugerido={mes}
        onClose={() => setNuevo(false)}
        onCreado={async (mesCreado) => {
          setNuevo(false);
          setMes(mesCreado);
          setVista("mes");
          setToast("Servicio registrado");
          await cargar();
        }}
      />

      <Modal
        abierto={!!borrar}
        onClose={() => setBorrar(null)}
        titulo="Eliminar paquete"
        ancho="max-w-md"
        acciones={
          <>
            <button
              onClick={() => setBorrar(null)}
              className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted hover:text-foreground"
            >
              Cancelar
            </button>
            <button
              onClick={eliminarServicio}
              disabled={ocupado}
              className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {ocupado ? "Eliminando…" : "Eliminar"}
            </button>
          </>
        }
      >
        {borrar && (
          <p className="text-sm">
            Se eliminará el paquete de{" "}
            <span className="font-semibold">{borrar.proyectoNombre}</span> (
            {borrar.cantidad} cambios · {dinero(borrar.monto)}) junto con sus{" "}
            {borrar.cambios.length} cambios registrados. No se puede deshacer.
          </p>
        )}
      </Modal>

      {toast && <Toast mensaje={toast} onClose={() => setToast(null)} />}
    </div>
  );
}

function Dato({
  titulo,
  valor,
  nota,
}: {
  titulo: string;
  valor: string;
  nota?: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-sm">
      <div className="text-xs font-medium text-muted">{titulo}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums tracking-tight">
        {valor}
      </div>
      {nota && <div className="mt-0.5 text-xs text-muted">{nota}</div>}
    </div>
  );
}

function TarjetaServicio({
  servicio: s,
  vencido,
  abierto,
  onToggle,
  puedeEliminar,
  onEliminar,
  onCambio,
  onError,
}: {
  servicio: Servicio;
  vencido: boolean;
  abierto: boolean;
  onToggle: () => void;
  puedeEliminar: boolean;
  onEliminar: () => void;
  onCambio: (mensaje: string) => Promise<void>;
  onError: (mensaje: string) => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const usados = s.cambios.length;
  const lleno = usados >= s.cantidad;
  const libres = Math.max(0, s.cantidad - usados);
  const pct = Math.min(100, Math.round((usados / s.cantidad) * 100));

  const hoy = hoyISO();
  const fechaInicial = hoy.slice(0, 7) === s.mes ? hoy : ultimoDia(s.mes);
  const [desc, setDesc] = useState("");
  const [fecha, setFecha] = useState(fechaInicial);
  const [guardando, setGuardando] = useState(false);

  async function agregar(e: React.FormEvent) {
    e.preventDefault();
    const texto = desc.trim();
    if (!texto || guardando) return;
    setGuardando(true);
    const { error } = await supabase.from("servicio_cambios").insert({
      servicio_id: s.id,
      descripcion: texto,
      fecha_solicitud: fecha,
    });
    setGuardando(false);
    if (error) {
      onError(mensajeError(error, "No se pudo registrar el cambio."));
      return;
    }
    setDesc("");
    await onCambio("Cambio registrado");
  }

  async function cambiarEstado(c: Cambio, estado: EstadoCambio) {
    const { error } = await supabase
      .from("servicio_cambios")
      .update({ estado, fecha_completado: null })
      .eq("id", c.id);
    if (error) {
      onError(mensajeError(error, "No se pudo actualizar el cambio."));
      return;
    }
    await onCambio(`Cambio marcado como ${ESTADO_LABEL[estado].toLowerCase()}`);
  }

  async function quitar(c: Cambio) {
    const { data, error } = await supabase
      .from("servicio_cambios")
      .delete()
      .eq("id", c.id)
      .select("id");
    if (error || !data || data.length === 0) {
      onError(
        error
          ? mensajeError(error, "No se pudo quitar el cambio.")
          : "Solo quien registró el cambio o un administrador puede quitarlo.",
      );
      return;
    }
    await onCambio("Cambio quitado");
  }

  const estadoPaquete = lleno
    ? { texto: "Completo", clase: "bg-emerald-50 text-emerald-700 ring-emerald-200" }
    : vencido
      ? { texto: `Vencido · ${libres} sin usar`, clase: "bg-slate-100 text-slate-600 ring-slate-200" }
      : { texto: `Vigente · quedan ${libres}`, clase: "bg-indigo-50 text-indigo-700 ring-indigo-200" };

  return (
    <li className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      <button
        onClick={onToggle}
        aria-expanded={abierto}
        className="flex w-full flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4 text-left transition-colors hover:bg-slate-50"
      >
        <div className="min-w-0 flex-1 basis-56">
          <div className="truncate font-semibold">{s.proyectoNombre}</div>
          <div className="mt-0.5 text-xs text-muted">
            Incorporado el {formatFecha(s.fechaIncorporacion)}
            {s.creadoPorNombre ? ` · por ${s.creadoPorNombre}` : ""}
          </div>
        </div>
        <div className="text-sm">
          <div className="font-semibold tabular-nums">
            {s.cantidad} cambios · {dinero(s.monto)}
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1.5 w-28 overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${lleno ? "bg-emerald-500" : "bg-accent"}`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="text-xs tabular-nums text-muted">
              {usados} de {s.cantidad} usados
            </span>
          </div>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${estadoPaquete.clase}`}
        >
          {estadoPaquete.texto}
        </span>
        <span className="text-muted" aria-hidden>
          {abierto ? "▾" : "▸"}
        </span>
      </button>

      {abierto && (
        <div className="border-t border-border px-5 py-4">
          {s.notas && (
            <p className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-sm text-muted">
              {s.notas}
            </p>
          )}

          {s.cambios.length === 0 ? (
            <p className="text-sm text-muted">
              Todavía no se ha registrado ningún cambio de este paquete.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {s.cambios.map((c, i) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5"
                >
                  <span className="w-5 text-xs tabular-nums text-muted">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="text-sm">{c.descripcion}</div>
                    <div className="mt-0.5 text-xs text-muted">
                      Pedido el {formatFecha(c.fechaSolicitud)}
                      {c.fechaCompletado
                        ? ` · hecho el ${formatFecha(c.fechaCompletado)}`
                        : ""}
                      {c.creadoPorNombre ? ` · ${c.creadoPorNombre}` : ""}
                    </div>
                  </div>
                  <select
                    value={c.estado}
                    onChange={(e) =>
                      cambiarEstado(c, e.target.value as EstadoCambio)
                    }
                    aria-label="Estado del cambio"
                    className={`rounded-full px-2.5 py-1 text-xs font-medium outline-none ring-1 ring-inset ${ESTADO_STYLE[c.estado]}`}
                  >
                    {(Object.keys(ESTADO_LABEL) as EstadoCambio[]).map((e) => (
                      <option key={e} value={e}>
                        {ESTADO_LABEL[e]}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => quitar(c)}
                    aria-label="Quitar cambio"
                    title="Quitar cambio"
                    className="rounded-lg px-2 py-1 text-sm text-muted transition-colors hover:bg-rose-50 hover:text-rose-600"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}

          {lleno ? (
            <p className="mt-3 text-xs text-muted">
              El paquete ya usó sus {s.cantidad} cambios. Para más cambios,
              registra un paquete nuevo.
            </p>
          ) : (
            <form
              onSubmit={agregar}
              className="mt-3 flex flex-wrap items-center gap-2"
            >
              <input
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="Describe el cambio o implementación"
                aria-label="Descripción del cambio"
                maxLength={300}
                className="min-w-0 flex-1 basis-64 rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-accent"
              />
              <input
                type="date"
                value={fecha}
                min={`${s.mes}-01`}
                max={ultimoDia(s.mes)}
                onChange={(e) => e.target.value && setFecha(e.target.value)}
                aria-label="Fecha del cambio"
                className="rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-accent"
              />
              <button
                type="submit"
                disabled={!desc.trim() || guardando}
                className="rounded-lg bg-accent px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-40"
              >
                {guardando ? "Guardando…" : "Agregar cambio"}
              </button>
              {vencido && (
                <p className="basis-full text-xs text-muted">
                  Este mes ya cerró. Solo se pueden anotar cambios con fecha
                  dentro de {etiquetaMes(s.mes).toLowerCase()}.
                </p>
              )}
            </form>
          )}

          {puedeEliminar && (
            <div className="mt-4 border-t border-border pt-3 text-right">
              <button
                onClick={onEliminar}
                className="text-xs font-medium text-rose-600 hover:underline"
              >
                Eliminar paquete
              </button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function NuevoServicioModal({
  abierto,
  mesSugerido,
  onClose,
  onCreado,
}: {
  abierto: boolean;
  mesSugerido: string;
  onClose: () => void;
  onCreado: (mes: string) => Promise<void>;
}) {
  const { proyectos } = useStore();
  const supabase = useMemo(() => createClient(), []);
  const [proyectoId, setProyectoId] = useState("");
  const [cantidad, setCantidad] = useState("5");
  const [monto, setMonto] = useState("50");
  const [fecha, setFecha] = useState(hoyISO());
  const [notas, setNotas] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Al abrir: fecha de hoy si se está viendo el mes actual; si no, el
  // primer día del mes que se está viendo.
  useEffect(() => {
    if (!abierto) return;
    const hoy = hoyISO();
    setFecha(hoy.slice(0, 7) === mesSugerido ? hoy : `${mesSugerido}-01`);
    setProyectoId("");
    setCantidad("5");
    setMonto("50");
    setNotas("");
    setError(null);
  }, [abierto, mesSugerido]);

  const ordenados = useMemo(
    () => proyectos.slice().sort((a, b) => a.nombre.localeCompare(b.nombre)),
    [proyectos],
  );

  const nCantidad = Number(cantidad);
  const nMonto = Number(monto);
  const valido =
    !!proyectoId &&
    Number.isInteger(nCantidad) &&
    nCantidad > 0 &&
    nCantidad <= 500 &&
    monto.trim() !== "" &&
    Number.isFinite(nMonto) &&
    nMonto >= 0 &&
    !!fecha;

  async function guardar() {
    if (!valido || guardando) return;
    const proyecto = proyectos.find((p) => p.id === proyectoId);
    if (!proyecto) return;
    setGuardando(true);
    setError(null);
    const { error: err } = await supabase.from("servicios_adicionales").insert({
      proyecto_id: proyecto.id,
      proyecto_nombre: proyecto.nombre,
      mes: `${fecha.slice(0, 7)}-01`,
      cantidad: nCantidad,
      monto: nMonto,
      fecha_incorporacion: fecha,
      notas: notas.trim() || null,
    });
    setGuardando(false);
    if (err) {
      setError(mensajeError(err, "No se pudo registrar el servicio."));
      return;
    }
    await onCreado(fecha.slice(0, 7));
  }

  const campo =
    "w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-accent";

  return (
    <Modal
      abierto={abierto}
      onClose={onClose}
      titulo="Registrar servicio adicional"
      ancho="max-w-lg"
      acciones={
        <>
          <button
            onClick={onClose}
            className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted hover:text-foreground"
          >
            Cancelar
          </button>
          <button
            onClick={guardar}
            disabled={!valido || guardando}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            {guardando ? "Guardando…" : "Registrar"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Proyecto</span>
          <select
            value={proyectoId}
            onChange={(e) => setProyectoId(e.target.value)}
            className={campo}
          >
            <option value="">Elige un proyecto…</option>
            {ordenados.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
                {p.cliente ? ` — ${p.cliente}` : ""}
              </option>
            ))}
          </select>
        </label>

        <div>
          <span className="mb-1 block text-sm font-medium">Paquete</span>
          <div className="flex flex-wrap gap-2">
            {PAQUETES.map((p) => {
              const activo =
                nCantidad === p.cantidad && nMonto === p.monto;
              return (
                <button
                  key={p.cantidad}
                  type="button"
                  onClick={() => {
                    setCantidad(String(p.cantidad));
                    setMonto(String(p.monto));
                  }}
                  className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                    activo
                      ? "border-accent bg-accent/10 text-accent"
                      : "border-border text-muted hover:text-foreground"
                  }`}
                >
                  {p.cantidad} cambios · ${p.monto}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-sm font-medium">
              Cantidad de cambios
            </span>
            <input
              type="number"
              min={1}
              max={500}
              step={1}
              inputMode="numeric"
              value={cantidad}
              onChange={(e) => setCantidad(e.target.value)}
              className={campo}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">
              Monto cobrado ($)
            </span>
            <input
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
              className={campo}
            />
          </label>
        </div>

        <label className="block">
          <span className="mb-1 block text-sm font-medium">
            Fecha de incorporación
          </span>
          <input
            type="date"
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
            className={campo}
          />
          {fecha && (
            <span className="mt-1 block text-xs text-muted">
              Vale para {etiquetaMes(fecha.slice(0, 7)).toLowerCase()} y vence
              el {formatFecha(ultimoDia(fecha.slice(0, 7)))}.
            </span>
          )}
        </label>

        <label className="block">
          <span className="mb-1 block text-sm font-medium">
            Notas <span className="font-normal text-muted">(opcional)</span>
          </span>
          <textarea
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            rows={2}
            maxLength={500}
            className={campo}
          />
        </label>

        {error && (
          <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
