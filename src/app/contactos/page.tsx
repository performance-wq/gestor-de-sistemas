"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useStore } from "@/lib/store";
import { createClient } from "@/lib/supabase/client";
import { Breadcrumb } from "@/components/Breadcrumb";
import { Toast } from "@/components/Toast";

// Libreta de contactos (módulo interno): por cada empresa, sus números
// de contacto (gestión, empresa, asistentes), el estado de uso de
// LexBrain y la marca de caso de éxito, con búsqueda rápida.

type EstadoUso =
  | "sin_definir"
  | "en_entrega"
  | "muy_bien"
  | "activo"
  | "con_problemas"
  | "no_usa"
  | "inactivo";

type TipoContacto =
  | "empresa"
  | "empresario"
  | "gestion"
  | "asistente"
  | "otro";

interface Contacto {
  id: string;
  proyectoId: string;
  tipo: TipoContacto;
  nombre: string | null;
  telefono: string;
  nota: string | null;
}

interface Ficha {
  estadoUso: EstadoUso;
  casoExito: boolean;
  // Nota de la última revisión de la cuenta en LexBrain (solo lectura aquí).
  nota: string | null;
}

// De mejor a peor: verde, azul, naranja oscuro, naranja, rojo.
const ESTADOS: {
  valor: EstadoUso;
  label: string;
  clase: string;
  punto: string;
}[] = [
  {
    valor: "muy_bien",
    label: "Lo usa muy bien",
    clase: "bg-emerald-100 text-emerald-800 ring-emerald-300",
    punto: "bg-emerald-500",
  },
  {
    valor: "activo",
    label: "Activo",
    clase: "bg-blue-100 text-blue-800 ring-blue-300",
    punto: "bg-blue-500",
  },
  {
    valor: "con_problemas",
    label: "Tiene problemas",
    clase: "bg-orange-200 text-orange-900 ring-orange-400",
    punto: "bg-orange-600",
  },
  {
    valor: "no_usa",
    label: "No usa LexBrain",
    clase: "bg-orange-50 text-orange-700 ring-orange-200",
    punto: "bg-orange-400",
  },
  {
    valor: "inactivo",
    label: "Inactivo",
    clase: "bg-red-100 text-red-800 ring-red-300",
    punto: "bg-red-500",
  },
  {
    valor: "en_entrega",
    label: "En entrega",
    clase: "bg-violet-100 text-violet-800 ring-violet-300",
    punto: "bg-violet-500",
  },
  {
    valor: "sin_definir",
    label: "Sin definir",
    clase: "bg-slate-50 text-slate-500 ring-slate-200",
    punto: "bg-slate-300",
  },
];

const TIPOS: { valor: TipoContacto; label: string }[] = [
  { valor: "empresa", label: "Empresa" },
  { valor: "empresario", label: "Empresario" },
  { valor: "gestion", label: "Gestión" },
  { valor: "asistente", label: "Asistente" },
  { valor: "otro", label: "Otro" },
];

const ORDEN_TIPO: Record<TipoContacto, number> = {
  empresa: 0,
  empresario: 1,
  gestion: 2,
  asistente: 3,
  otro: 4,
};

function estadoInfo(e: EstadoUso) {
  return ESTADOS.find((x) => x.valor === e) ?? ESTADOS[ESTADOS.length - 1];
}

function tipoLabel(t: TipoContacto): string {
  return TIPOS.find((x) => x.valor === t)?.label ?? "Otro";
}

function norm(t: string | null | undefined): string {
  return (t ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function soloDigitos(t: string): string {
  return t.replace(/\D/g, "");
}

function mensajeError(e: unknown, respaldo: string): string {
  if (e && typeof e === "object" && "message" in e) {
    const m = (e as { message?: unknown }).message;
    if (typeof m === "string" && m.trim()) return m;
  }
  return respaldo;
}

const FICHA_VACIA: Ficha = {
  estadoUso: "sin_definir",
  casoExito: false,
  nota: null,
};

export default function LibretaContactos() {
  const { proyectos, cargado } = useStore();
  const supabase = useMemo(() => createClient(), []);

  const [fichas, setFichas] = useState<Record<string, Ficha>>({});
  const [contactos, setContactos] = useState<Contacto[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [fEstado, setFEstado] = useState<EstadoUso | "todos">("todos");
  const [soloExito, setSoloExito] = useState(false);
  const [abierto, setAbierto] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const [rf, rc] = await Promise.all([
      supabase
        .from("empresa_fichas")
        .select("proyecto_id,estado_uso,caso_exito,nota")
        .limit(5000),
      supabase
        .from("empresa_contactos")
        .select("id,proyecto_id,tipo,nombre,telefono,nota,created_at")
        .order("created_at", { ascending: true })
        .limit(10000),
    ]);
    if (rf.error || rc.error) {
      setError(
        "No se pudo cargar el directorio. Revisa tu conexión e inténtalo de nuevo.",
      );
      setCargando(false);
      return;
    }
    const f: Record<string, Ficha> = {};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const r of (rf.data ?? []) as any[]) {
      f[r.proyecto_id] = {
        estadoUso: r.estado_uso as EstadoUso,
        casoExito: !!r.caso_exito,
        nota: r.nota ?? null,
      };
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const c: Contacto[] = ((rc.data ?? []) as any[]).map((r) => ({
      id: r.id,
      proyectoId: r.proyecto_id,
      tipo: r.tipo as TipoContacto,
      nombre: r.nombre ?? null,
      telefono: r.telefono,
      nota: r.nota ?? null,
    }));
    setFichas(f);
    setContactos(c);
    setError(null);
    setCargando(false);
  }, [supabase]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const contactosPorProyecto = useMemo(() => {
    const m = new Map<string, Contacto[]>();
    for (const c of contactos) {
      const l = m.get(c.proyectoId);
      if (l) l.push(c);
      else m.set(c.proyectoId, [c]);
    }
    for (const l of m.values())
      l.sort((a, b) => ORDEN_TIPO[a.tipo] - ORDEN_TIPO[b.tipo]);
    return m;
  }, [contactos]);

  const empresas = useMemo(
    () =>
      proyectos
        .slice()
        .sort((a, b) => a.nombre.localeCompare(b.nombre))
        .map((p) => ({
          id: p.id,
          nombre: p.nombre,
          cliente: p.cliente ?? "",
          ficha: fichas[p.id] ?? FICHA_VACIA,
          contactos: contactosPorProyecto.get(p.id) ?? [],
        })),
    [proyectos, fichas, contactosPorProyecto],
  );

  const conteo = useMemo(() => {
    const m: Record<string, number> = { exito: 0 };
    for (const e of empresas) {
      m[e.ficha.estadoUso] = (m[e.ficha.estadoUso] ?? 0) + 1;
      if (e.ficha.casoExito) m.exito += 1;
    }
    return m;
  }, [empresas]);

  const visibles = useMemo(() => {
    const texto = norm(q.trim());
    const digitos = soloDigitos(q);
    return empresas.filter((e) => {
      if (soloExito && !e.ficha.casoExito) return false;
      if (fEstado !== "todos" && e.ficha.estadoUso !== fEstado) return false;
      if (!texto) return true;
      if (norm(e.nombre).includes(texto) || norm(e.cliente).includes(texto))
        return true;
      return e.contactos.some(
        (c) =>
          norm(c.nombre).includes(texto) ||
          (digitos.length >= 3 && soloDigitos(c.telefono).includes(digitos)),
      );
    });
  }, [empresas, q, fEstado, soloExito]);

  async function guardarFicha(proyectoId: string, cambio: Partial<Ficha>) {
    const actual = fichas[proyectoId] ?? FICHA_VACIA;
    const nueva = { ...actual, ...cambio };
    setFichas((prev) => ({ ...prev, [proyectoId]: nueva }));
    const { error: err } = await supabase.from("empresa_fichas").upsert(
      {
        proyecto_id: proyectoId,
        estado_uso: nueva.estadoUso,
        caso_exito: nueva.casoExito,
      },
      { onConflict: "proyecto_id" },
    );
    if (err) {
      setFichas((prev) => ({ ...prev, [proyectoId]: actual }));
      setError(mensajeError(err, "No se pudo guardar el estado."));
      return;
    }
    setToast(
      cambio.casoExito === undefined
        ? "Estado actualizado"
        : nueva.casoExito
          ? "Marcado como caso de éxito"
          : "Ya no es caso de éxito",
    );
  }

  const chip = (activo: boolean) =>
    `rounded-full px-3 py-1.5 text-xs font-medium ring-1 ring-inset transition-colors ${
      activo
        ? "bg-accent text-white ring-accent"
        : "bg-surface text-muted ring-border hover:text-foreground"
    }`;

  return (
    <div>
      <Breadcrumb items={[{ label: "Directorio" }]} />
      <div className="mt-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          Directorio
        </h1>
        <p className="mt-1 max-w-xl text-sm text-muted">
          Los números de cada empresa, cómo está usando LexBrain y cuáles son
          casos de éxito. Busca por empresa, empresario, nombre del contacto o
          número.
        </p>
      </div>

      <div className="mt-5">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar empresa, persona o número…"
          aria-label="Buscar en el directorio"
          className="w-full rounded-xl border border-border bg-surface px-4 py-3 text-sm shadow-sm outline-none focus:border-accent"
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          onClick={() => setFEstado("todos")}
          className={chip(fEstado === "todos")}
        >
          Todas · {empresas.length}
        </button>
        {ESTADOS.map((e) => (
          <button
            key={e.valor}
            onClick={() => setFEstado(fEstado === e.valor ? "todos" : e.valor)}
            className={chip(fEstado === e.valor)}
          >
            <span
              className={`mr-1.5 inline-block h-2 w-2 rounded-full ${e.punto}`}
              aria-hidden
            />
            {e.label} · {conteo[e.valor] ?? 0}
          </button>
        ))}
        <button
          onClick={() => setSoloExito(!soloExito)}
          aria-pressed={soloExito}
          className={`rounded-full px-3 py-1.5 text-xs font-medium ring-1 ring-inset transition-colors ${
            soloExito
              ? "bg-amber-400 text-amber-950 ring-amber-400"
              : "bg-surface text-muted ring-border hover:text-foreground"
          }`}
        >
          ★ Casos de éxito · {conteo.exito}
        </button>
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
      ) : visibles.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-border bg-surface px-5 py-12 text-center">
          <p className="text-sm font-medium">No hay empresas que coincidan</p>
          <p className="mt-1 text-sm text-muted">
            Prueba con otro nombre o quita los filtros.
          </p>
        </div>
      ) : (
        <>
          <p className="mt-4 text-xs text-muted">
            {visibles.length === empresas.length
              ? `${empresas.length} empresas`
              : `${visibles.length} de ${empresas.length} empresas`}
          </p>
          <ul className="mt-2 space-y-2.5">
            {visibles.map((e) => (
              <TarjetaEmpresa
                key={e.id}
                id={e.id}
                nombre={e.nombre}
                cliente={e.cliente}
                ficha={e.ficha}
                contactos={e.contactos}
                abierto={abierto === e.id}
                onToggle={() => setAbierto(abierto === e.id ? null : e.id)}
                onFicha={(c) => guardarFicha(e.id, c)}
                onCambio={async (msg) => {
                  setToast(msg);
                  await cargar();
                }}
                onError={setError}
                onCopiado={() => setToast("Número copiado")}
              />
            ))}
          </ul>
        </>
      )}

      {toast && <Toast mensaje={toast} onClose={() => setToast(null)} />}
    </div>
  );
}

function TarjetaEmpresa({
  id,
  nombre,
  cliente,
  ficha,
  contactos,
  abierto,
  onToggle,
  onFicha,
  onCambio,
  onError,
  onCopiado,
}: {
  id: string;
  nombre: string;
  cliente: string;
  ficha: Ficha;
  contactos: Contacto[];
  abierto: boolean;
  onToggle: () => void;
  onFicha: (cambio: Partial<Ficha>) => void;
  onCambio: (mensaje: string) => Promise<void>;
  onError: (mensaje: string) => void;
  onCopiado: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const info = estadoInfo(ficha.estadoUso);
  const [tipo, setTipo] = useState<TipoContacto>("empresa");
  const [persona, setPersona] = useState("");
  const [telefono, setTelefono] = useState("");
  const [nota, setNota] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [quitar, setQuitar] = useState<string | null>(null);

  const telefonoValido = soloDigitos(telefono).length >= 5;

  async function agregar(e: React.FormEvent) {
    e.preventDefault();
    if (!telefonoValido || guardando) return;
    setGuardando(true);
    const { error } = await supabase.from("empresa_contactos").insert({
      proyecto_id: id,
      tipo,
      nombre: persona.trim() || null,
      telefono: telefono.trim(),
      nota: nota.trim() || null,
    });
    setGuardando(false);
    if (error) {
      onError(mensajeError(error, "No se pudo guardar el contacto."));
      return;
    }
    setPersona("");
    setTelefono("");
    setNota("");
    await onCambio("Contacto guardado");
  }

  async function eliminar(c: Contacto) {
    const { error } = await supabase
      .from("empresa_contactos")
      .delete()
      .eq("id", c.id);
    setQuitar(null);
    if (error) {
      onError(mensajeError(error, "No se pudo quitar el contacto."));
      return;
    }
    await onCambio("Contacto quitado");
  }

  async function copiar(numero: string) {
    try {
      await navigator.clipboard.writeText(numero);
      onCopiado();
    } catch {
      onError("No se pudo copiar el número.");
    }
  }

  const campo =
    "rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-accent";

  return (
    <li className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-5">
        <button
          onClick={onToggle}
          aria-expanded={abierto}
          className="min-w-0 flex-1 basis-56 text-left"
        >
          <div className="flex items-center gap-2">
            <span className="truncate font-semibold">{nombre}</span>
            {ficha.casoExito && (
              <span
                className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800"
                title="Caso de éxito"
              >
                ★ Caso de éxito
              </span>
            )}
          </div>
          <div className="mt-0.5 truncate text-xs text-muted">
            {cliente || "Sin empresario registrado"} ·{" "}
            {contactos.length === 0
              ? "sin números"
              : contactos.length === 1
                ? "1 número"
                : `${contactos.length} números`}
          </div>
        </button>

        <select
          value={ficha.estadoUso}
          onChange={(e) => onFicha({ estadoUso: e.target.value as EstadoUso })}
          aria-label={`Estado de ${nombre}`}
          className={`rounded-full px-3 py-1.5 text-xs font-medium outline-none ring-1 ring-inset ${info.clase}`}
        >
          {ESTADOS.map((e) => (
            <option key={e.valor} value={e.valor}>
              {e.label}
            </option>
          ))}
        </select>

        <button
          onClick={() => onFicha({ casoExito: !ficha.casoExito })}
          aria-pressed={ficha.casoExito}
          aria-label={
            ficha.casoExito
              ? "Quitar de casos de éxito"
              : "Marcar como caso de éxito"
          }
          title={
            ficha.casoExito
              ? "Quitar de casos de éxito"
              : "Marcar como caso de éxito"
          }
          className={`rounded-lg px-2 py-1 text-lg leading-none transition-colors ${
            ficha.casoExito
              ? "text-amber-500"
              : "text-slate-300 hover:text-amber-400"
          }`}
        >
          ★
        </button>

        <button
          onClick={onToggle}
          aria-label={abierto ? "Cerrar" : "Abrir"}
          className="rounded-lg px-2 py-1 text-muted hover:text-foreground"
        >
          {abierto ? "▾" : "▸"}
        </button>
      </div>

      {ficha.nota && (
        <p className="border-t border-border px-4 py-2 text-xs text-muted sm:px-5">
          <span className="font-medium text-foreground">Nota:</span>{" "}
          {ficha.nota}
        </p>
      )}

      {/* Números a la vista sin abrir la tarjeta: es una libreta rápida. */}
      {!abierto && contactos.length > 0 && (
        <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-border px-4 py-2 text-sm sm:px-5">
          {contactos.slice(0, 3).map((c) => (
            <span key={c.id} className="whitespace-nowrap">
              <span className="text-xs text-muted">{tipoLabel(c.tipo)}:</span>{" "}
              <button
                onClick={() => copiar(c.telefono)}
                title="Copiar número"
                className="font-medium tabular-nums hover:text-accent hover:underline"
              >
                {c.telefono}
              </button>
            </span>
          ))}
          {contactos.length > 3 && (
            <button
              onClick={onToggle}
              className="text-xs font-medium text-accent hover:underline"
            >
              +{contactos.length - 3} más
            </button>
          )}
        </div>
      )}

      {abierto && (
        <div className="border-t border-border px-4 py-4 sm:px-5">
          {contactos.length === 0 ? (
            <p className="text-sm text-muted">
              Esta empresa todavía no tiene números guardados.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {contactos.map((c) => {
                return (
                  <li
                    key={c.id}
                    className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5"
                  >
                    <span className="w-24 shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-center text-xs font-medium text-slate-600">
                      {tipoLabel(c.tipo)}
                    </span>
                    <div className="min-w-0 flex-1 basis-48">
                      <div className="text-sm font-medium tabular-nums">
                        <button
                          onClick={() => copiar(c.telefono)}
                          title="Copiar número"
                          className="hover:text-accent hover:underline"
                        >
                          {c.telefono}
                        </button>
                        {c.nombre ? (
                          <span className="font-normal text-muted">
                            {" "}
                            · {c.nombre}
                          </span>
                        ) : null}
                      </div>
                      {c.nota && (
                        <div className="mt-0.5 text-xs text-muted">
                          {c.nota}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 text-xs font-medium">
                      <button
                        onClick={() => copiar(c.telefono)}
                        className="rounded-lg bg-accent/10 px-2.5 py-1 text-accent hover:bg-accent/20"
                      >
                        Copiar
                      </button>
                      {quitar === c.id ? (
                        <>
                          <button
                            onClick={() => eliminar(c)}
                            className="rounded-lg bg-rose-600 px-2 py-1 text-white"
                          >
                            Sí, quitar
                          </button>
                          <button
                            onClick={() => setQuitar(null)}
                            className="rounded-lg px-2 py-1 text-muted hover:text-foreground"
                          >
                            No
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={() => setQuitar(c.id)}
                          className="rounded-lg px-2 py-1 text-muted hover:bg-rose-50 hover:text-rose-600"
                        >
                          Quitar
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <form
            onSubmit={agregar}
            className="mt-3 grid grid-cols-1 gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-[auto_1fr_1fr]"
          >
            <select
              value={tipo}
              onChange={(e) => setTipo(e.target.value as TipoContacto)}
              aria-label="Tipo de contacto"
              className={campo}
            >
              {TIPOS.map((t) => (
                <option key={t.valor} value={t.valor}>
                  {t.label}
                </option>
              ))}
            </select>
            <input
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              placeholder="Número, con código de país"
              aria-label="Número de contacto"
              inputMode="tel"
              maxLength={40}
              className={campo}
            />
            <input
              value={persona}
              onChange={(e) => setPersona(e.target.value)}
              placeholder="Nombre de la persona (opcional)"
              aria-label="Nombre de la persona"
              maxLength={80}
              className={campo}
            />
            <input
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder="Nota (opcional): cargo, horario…"
              aria-label="Nota"
              maxLength={200}
              className={`${campo} sm:col-span-2`}
            />
            <button
              type="submit"
              disabled={!telefonoValido || guardando}
              className="rounded-lg bg-accent px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-40"
            >
              {guardando ? "Guardando…" : "Agregar número"}
            </button>
          </form>

          <div className="mt-3 text-right">
            <Link
              href={`/proyecto/${id}`}
              className="text-xs font-medium text-accent hover:underline"
            >
              Abrir el proyecto →
            </Link>
          </div>
        </div>
      )}
    </li>
  );
}
