"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { addDays, isoDate } from "@/lib/time";
import { money, safeUrl } from "@/lib/format";
import { Cell, ErrorBanner, NumCell, Stat, UndoBanner } from "@/components/ui";

type Cycle = "monthly" | "annual" | "one_time";
type Status = "active" | "cancelled" | "paused";
type Sub = {
  id: string;
  name: string;
  billing_cycle: Cycle;
  cost: number;
  annual_cost: number | null;
  next_renewal: string | null;
  status: Status;
  manage_url: string | null;
  notes: string | null;
};

const CYCLES: [Cycle, string][] = [
  ["monthly", "Monthly"],
  ["annual", "Annual"],
  ["one_time", "One time"],
];
const STATUSES: [Status, string][] = [
  ["active", "Active"],
  ["paused", "Paused"],
  ["cancelled", "Cancelled"],
];
const STATUS_STYLE: Record<Status, string> = {
  active: "bg-[#E7F4EC] text-good",
  paused: "bg-panel text-ink",
  cancelled: "bg-panel text-muted",
};
const COLS = "id,name,billing_cycle,cost,annual_cost,next_renewal,status,manage_url,notes";

/** What a subscription costs over a year. A typed-in yearly figure wins over the calculated one. */
const perYear = (s: Sub) => (s.annual_cost != null ? Number(s.annual_cost) : s.billing_cycle === "monthly" ? Number(s.cost) * 12 : s.billing_cycle === "annual" ? Number(s.cost) : 0);

export default function Subscriptions() {
  const supabase = useMemo(() => createClient(), []);
  const today = isoDate(new Date());
  const soon = addDays(today, 30);
  const [subs, setSubs] = useState<Sub[]>([]);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [removed, setRemoved] = useState<Sub | null>(null);
  const [name, setName] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("subscriptions").select(COLS).is("archived_at", null).order("name");
    if (error) return setError(error.message);
    setSubs(data as Sub[]);
    setLoaded(true);
  }, [supabase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function patch(id: string, p: Partial<Sub>) {
    setError("");
    setSubs((l) => l.map((s) => (s.id === id ? { ...s, ...p } : s)));
    const { error } = await supabase.from("subscriptions").update(p).eq("id", id);
    if (error) {
      setError(error.message);
      load();
    }
  }

  async function add() {
    const n = name.trim();
    if (!n) return setError("Type a name for the new subscription.");
    setError("");
    const { error } = await supabase.from("subscriptions").insert({ name: n });
    if (error) return setError(error.message);
    setName("");
    load();
  }

  async function archive(s: Sub, archived: boolean) {
    setError("");
    const { error } = await supabase.from("subscriptions").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", s.id);
    if (error) return setError(error.message);
    setRemoved(archived ? s : null);
    load();
  }

  const active = subs.filter((s) => s.status === "active");
  const yearly = active.reduce((t, s) => t + perYear(s), 0);
  const dueSoon = active.filter((s) => s.next_renewal && s.next_renewal >= today && s.next_renewal <= soon);
  // Active first, soonest renewal on top, then everything that is paused or cancelled.
  const sorted = [...subs].sort(
    (a, b) => Number(a.status !== "active") - Number(b.status !== "active") || (a.next_renewal ?? "9999").localeCompare(b.next_renewal ?? "9999") || a.name.localeCompare(b.name),
  );

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-bold">Subscriptions</h1>

      <ErrorBanner text={error} />

      <div className="flex flex-wrap gap-3">
        <Stat label="Active" value={String(active.length)} />
        <Stat label="Per month" value={money(yearly / 12)} />
        <Stat label="Per year" value={money(yearly)} />
        <Stat label="Renewing in 30 days" value={`${dueSoon.length} · ${money(dueSoon.reduce((t, s) => t + Number(s.cost), 0))}`} />
      </div>

      <section className="card flex flex-wrap items-center gap-2 bg-panel !py-3">
        <input aria-label="Name" placeholder="New subscription name" className="field min-w-40 flex-1" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <button className="btn btn-dark" onClick={add}>
          Add subscription
        </button>
      </section>

      {removed && <UndoBanner text={`Archived ${removed.name}.`} onUndo={() => archive(removed, false)} />}

      {loaded && subs.length === 0 && <p className="text-muted">No subscriptions yet.</p>}

      {subs.length > 0 && (
        <section className="card overflow-x-auto !p-0">
          <table className="grid-table min-w-[960px]">
            <thead>
              <tr>
                <th>Name</th>
                <th className="w-28">Billed</th>
                <th className="w-28 !text-right">Cost</th>
                <th className="w-28 !text-right">Per year</th>
                <th className="w-44">Next renewal</th>
                <th className="w-32">Status</th>
                <th className="w-44">Manage link</th>
                <th>Notes</th>
                <th className="w-16" />
              </tr>
            </thead>
            <tbody>
              {sorted.map((s) => {
                const link = safeUrl(s.manage_url);
                const isSoon = s.status === "active" && !!s.next_renewal && s.next_renewal >= today && s.next_renewal <= soon;
                const isPast = s.status === "active" && !!s.next_renewal && s.next_renewal < today;
                return (
                  <tr key={s.id} className={s.status === "active" ? "" : "opacity-60"}>
                    <td>
                      <Cell label="Name" className="font-semibold" value={s.name} onSave={(v) => v && patch(s.id, { name: v })} />
                    </td>
                    <td>
                      <select aria-label="Billed" className="cell" value={s.billing_cycle} onChange={(e) => patch(s.id, { billing_cycle: e.target.value as Cycle })}>
                        {CYCLES.map(([v, text]) => (
                          <option key={v} value={v}>
                            {text}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <NumCell label="Cost" value={Number(s.cost)} onSave={(v) => patch(s.id, { cost: v ?? 0 })} />
                    </td>
                    <td>
                      <NumCell label="Per year" value={s.annual_cost == null ? null : Number(s.annual_cost)} placeholder={perYear(s).toFixed(2)} onSave={(v) => patch(s.id, { annual_cost: v })} />
                    </td>
                    <td>
                      <div className="flex items-center">
                        <Cell label="Next renewal" type="date" value={s.next_renewal} onSave={(v) => patch(s.id, { next_renewal: v })} />
                        {isSoon && <span className="pr-1 text-xs font-semibold text-accent">Soon</span>}
                        {isPast && <span className="pr-1 text-xs font-semibold text-bad">Past</span>}
                      </div>
                    </td>
                    <td>
                      <select aria-label="Status" className={`cell pill !min-h-0 !w-auto !py-1 ${STATUS_STYLE[s.status]}`} value={s.status} onChange={(e) => patch(s.id, { status: e.target.value as Status })}>
                        {STATUSES.map(([v, text]) => (
                          <option key={v} value={v}>
                            {text}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <div className="flex items-center">
                        <Cell label="Manage link" type="url" placeholder="https://" value={s.manage_url} onSave={(v) => patch(s.id, { manage_url: v })} />
                        {link && (
                          <a href={link} target="_blank" rel="noopener noreferrer" className="px-1 font-semibold text-accent underline">
                            Open
                          </a>
                        )}
                      </div>
                    </td>
                    <td>
                      <Cell label="Notes" value={s.notes} onSave={(v) => patch(s.id, { notes: v })} />
                    </td>
                    <td className="text-center">
                      <button className="text-xs text-muted underline" onClick={() => archive(s, true)}>
                        Archive
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
