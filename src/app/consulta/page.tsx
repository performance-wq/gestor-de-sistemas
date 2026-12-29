"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ProgressBar } from "@/components/ProgressBar";
import { estadoStyles, formatFecha, formatFechaHora } from "@/lib/ui";
import type { ChecklistItem, Estado } from "@/lib/types";
import { bloques, contarHojas, estructurar } from "@/lib/checklist";

// Consulta pública de avance (mentor / equipo de tráfico).
// No lista proyectos: solo muestra los que coinciden con la búsqueda.

const MIN_LETRAS = 3;
const TITULO_ENTREGA = "Proyecto Entregado";

interface Tarea {
  orden: number;
  titulo: string;
  completado: boolean;
  completadoEn: string | null;
  esGrupo?: boolean;
  grupo?: string | null;
}
interface Resultado {
  proyecto: string;
  cliente: string | null;
  estado: Estado;
  fechaIncorporacion: string;
  items: Tarea[];
}
interface Etapa {
  numero: string;
  titulo: string;
  completa: boolean;
  hechas: number;
  total: number;
}

type Fase = "inicio" | "buscando" | "listo" | "error";

export default function ConsultaPublica() {
  const [supabase] = useState(() => createClient());
  const [texto, setTexto] = useState("");
  const [buscado, setBuscado] = useState("");
  const [fase, setFase] = useState<Fase>("inicio");
  const [resultados, setResultados] = useState<Resultado[]>([]);

  const limpio = texto.trim();
  const puedeBuscar = limpio.length >= MIN_LETRAS && fase !== "buscando";

  async function buscar(e: React.FormEvent) {
    e.preventDefault();
    if (!puedeBuscar) return;
    setFase("buscando");
    const { data, error } = await supabase.rpc("consulta_buscar", {
      p_q: limpio,
    });
    if (error) {
      setFase("error");
      return;
    }
    setResultados((data as Resultado[] | null) ?? []);
    setBuscado(limpio);
    setFase("listo");
  }

  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
        {/* Marca */}
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-sm font-bold text-white">
            S
          </span>
          <span className="text-sm font-semibold tracking-tight text-muted">
            Systems PEX
          </span>
        </div>

        <h1 className="mt-6 text-2xl font-semibold tracking-tight sm:text-3xl">
          Consulta de proyectos
        </h1>
        <p className="mt-2 text-sm text-muted">
          Escribe el nombre del negocio o del empresario para ver en qué etapa
          está su proyecto.
        </p>

        {/* Buscador */}
        <form onSubmit={buscar} className="mt-5 flex gap-2">
          <label htmlFor="consulta-q" className="sr-only">
            Nombre del negocio o del empresario
          </label>
          <input
            id="consulta-q"
            type="search"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Nombre del negocio o del empresario"
            autoComplete="off"
            autoFocus
            maxLength={80}
            className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-4 py-3 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
          />
          <button
            type="submit"
            disabled={!puedeBuscar}
            className="shrink-0 rounded-xl bg-accent px-5 py-3 text-sm font-medium text-white transition disabled:cursor-not-allowed disabled:opacity-50"
          >
            {fase === "buscando" ? "Buscando…" : "Buscar"}
          </button>
        </form>
        {limpio.length > 0 && limpio.length < MIN_LETRAS && (
          <p className="mt-2 text-xs text-muted">
            Escribe al menos {MIN_LETRAS} letras.
          </p>
        )}

        {/* Resultados */}
        <div className="mt-6 space-y-4" aria-live="polite">
          {fase === "error" && (
            <Aviso
              titulo="No se pudo consultar"
              texto="Revisa tu conexión e inténtalo de nuevo."
            />
          )}

          {fase === "listo" && resultados.length === 0 && (
            <Aviso
              titulo="No se encontró ese proyecto"
              texto={`No hay proyectos que coincidan con “${buscado}”. Revisa cómo está escrito el nombre o prueba con el del empresario.`}
            />
          )}

          {fase === "listo" &&
            resultados.map((r, i) => (
              <Tarjeta key={`${r.proyecto}-${i}`} datos={r} />
            ))}

          {fase === "listo" && resultados.length >= 5 && (
            <p className="text-center text-xs text-muted">
              Se muestran las primeras 5 coincidencias. Escribe el nombre más
              completo para afinar la búsqueda.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function Tarjeta({ datos }: { datos: Resultado }) {
  const items: ChecklistItem[] = datos.items.map((t) => ({
    id: String(t.orden),
    categoria: "",
    titulo: t.titulo,
    orden: t.orden,
    completado: t.completado,
    esGrupo: !!t.esGrupo,
    grupo: t.grupo,
    completadoEn: t.completadoEn,
  }));

  // Etapas = tareas principales; una etapa con subtareas está completa
  // cuando lo están todas.
  const etapas: Etapa[] = bloques(estructurar(items)).map((b) => {
    const total = b.subs.length;
    const hechas = b.subs.filter((s) => s.item.completado).length;
    return {
      numero: b.principal.numero,
      titulo: b.principal.item.titulo,
      completa: total ? hechas === total : b.principal.item.completado,
      hechas,
      total,
    };
  });

  const { pct } = contarHojas(items);
  const actual = etapas.find((e) => !e.completa) ?? null;
  const entregado =
    items.some((i) => i.titulo === TITULO_ENTREGA && i.completado) ||
    (etapas.length > 0 && !actual);
  const ultimoAvance = items
    .map((i) => i.completadoEn)
    .filter((f): f is string => !!f)
    .sort()
    .pop();
  const badge = estadoStyles[datos.estado] ?? estadoStyles.Pendiente;

  return (
    <article className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6">
      {/* Nombre */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold tracking-tight">
            {datos.proyecto}
          </h2>
          {datos.cliente && (
            <p className="mt-0.5 text-sm text-muted">{datos.cliente}</p>
          )}
        </div>
        <span
          className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
            entregado
              ? "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200"
              : "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200"
          }`}
        >
          {entregado ? "✓ Entregado" : "Aún no entregado"}
        </span>
      </div>

      {/* Incorporación y estado */}
      <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <div className="flex items-center gap-2">
          <dt className="text-muted">Incorporación:</dt>
          <dd className="font-medium">
            {formatFecha(datos.fechaIncorporacion)}
          </dd>
        </div>
        <div className="flex items-center gap-2">
          <dt className="text-muted">Estado:</dt>
          <dd>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.badge}`}
            >
              {datos.estado}
            </span>
          </dd>
        </div>
      </dl>

      {/* Tracker */}
      <div className="mt-5 border-t border-border pt-5">
        {etapas.length === 0 ? (
          <p className="text-sm text-muted">
            Este proyecto todavía no tiene avance registrado.
          </p>
        ) : (
          <>
            <p className="text-xs font-medium uppercase tracking-widest text-accent">
              Etapa actual
            </p>
            <p className="mt-1 text-lg font-semibold">
              {actual
                ? `${actual.numero}. ${actual.titulo}`
                : "Proyecto entregado"}
            </p>

            <div className="mt-3">
              <div className="mb-1.5 flex items-end justify-between text-sm">
                <span className="text-muted">Avance general</span>
                <span className="font-semibold">{pct}%</span>
              </div>
              <ProgressBar pct={pct} color={badge.bar} />
            </div>

            <ol className="mt-4 space-y-1.5">
              {etapas.map((e) => {
                const esActual = actual?.numero === e.numero;
                return (
                  <li
                    key={e.numero}
                    aria-current={esActual ? "step" : undefined}
                    className={`flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm ${
                      esActual ? "bg-accent/10" : ""
                    }`}
                  >
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs ${
                        e.completa
                          ? "bg-emerald-100 text-emerald-600"
                          : esActual
                            ? "bg-accent text-white"
                            : "bg-slate-100 text-slate-400"
                      }`}
                    >
                      {e.completa ? "✓" : e.numero}
                    </span>
                    <span
                      className={`min-w-0 flex-1 ${
                        e.completa
                          ? "text-muted"
                          : esActual
                            ? "font-semibold"
                            : ""
                      }`}
                    >
                      {e.titulo}
                    </span>
                    {e.total > 0 && (
                      <span className="shrink-0 text-xs tabular-nums text-muted">
                        {e.hechas}/{e.total}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>

            {ultimoAvance && (
              <p className="mt-4 text-xs text-muted">
                Último avance: {formatFechaHora(ultimoAvance)}
              </p>
            )}
          </>
        )}
      </div>
    </article>
  );
}

function Aviso({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface p-6 text-center shadow-sm">
      <p className="font-semibold">{titulo}</p>
      <p className="mt-1 text-sm text-muted">{texto}</p>
    </div>
  );
}
