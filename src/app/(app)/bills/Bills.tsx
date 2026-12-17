"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isoDate } from "@/lib/time";
import { money, parseAmount, safeUrl } from "@/lib/format";
import { Cell, ErrorBanner, NumCell, Stat, UndoBanner } from "@/components/ui";

type Status = "received" | "approved" | "paid";
type Bill = {
  id: string;
  person_id: string;
  project_id: string | null;
  description: string;
  amount: number;
  bill_date: string | null;
  paid_on: string | null;
  paid_through: string | null;
  status: Status;
  service_period: string | null;
  hours: number | null;
  invoice_url: string | null;
};
type Person = { id: string; name: string; role: string; needs_1099: boolean };
type Named = { id: string; name: string };

const STATUSES: [Status, string][] = [
  ["received", "Received"],
  ["approved", "Approved"],
  ["paid", "Paid"],
];
const STATUS_STYLE: Record<Status, string> = {
  received: "bg-[#FBF1EA] text-accent",
  approved: "bg-panel text-ink",
  paid: "bg-[#E7F4EC] text-good",
};
const COLS = "id,person_id,project_id,description,amount,bill_date,paid_on,paid_through,status,service_period,hours,invoice_url";

export default function Bills() {
  const supabase = useMemo(() => createClient(), []);
  const today = isoDate(new Date());
  const [bills, setBills] = useState<Bill[]>([]);
  const [refs, setRefs] = useState<{ people: Person[]; projects: Named[] }>({ people: [], projects: [] });
  const { people, projects } = refs;
  const [year, setYear] = useState(today.slice(0, 4));
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [removed, setRemoved] = useState<Bill | null>(null);
  const [draft, setDraft] = useState({ person_id: "", project_id: "", bill_date: today, description: "", amount: "" });

  const load = useCallback(async () => {
    const [b, pe, pr] = await Promise.all([
      supabase.from("contractor_bills").select(COLS).is("archived_at", null).order("bill_date", { ascending: false }),
      supabase.from("people").select("id,name,role,needs_1099").is("archived_at", null).order("name"),
      supabase.from("projects").select("id,name").is("archived_at", null).order("name"),
    ]);
    const err = b.error || pe.error || pr.error;
    if (err) return setError(err.message);
    setBills(b.data as Bill[]);
    setRefs({ people: pe.data as Person[], projects: pr.data as Named[] });
    setLoaded(true);
  }, [supabase, setBills, setRefs, setError, setLoaded]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const contractors = people.filter((p) => p.role !== "owner");
  const personById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  // A bill counts toward the year it was paid in, which is what a 1099 reports. Unpaid bills count by their bill date.
  const yearOf = (b: Bill) => (b.paid_on ?? b.bill_date ?? "").slice(0, 4);
  const years = useMemo(() => [...new Set([today.slice(0, 4), ...bills.map(yearOf).filter(Boolean)])].sort(), [bills, today]);
  const list = bills.filter((b) => yearOf(b) === year || (!yearOf(b) && year === today.slice(0, 4)));
  const paid = list.filter((b) => b.status === "paid");
  const unpaid = list.filter((b) => b.status !== "paid");
  const total = (l: Bill[]) => l.reduce((t, b) => t + Number(b.amount), 0);
  const byPerson = contractors
    .map((p) => ({ p, paid: total(paid.filter((b) => b.person_id === p.id)) }))
    .filter((x) => x.paid > 0)
    .sort((a, b) => b.paid - a.paid);

  async function patch(id: string, p: Partial<Bill>) {
    setError("");
    setBills((l) => l.map((b) => (b.id === id ? { ...b, ...p } : b)));
    const { error } = await supabase.from("contractor_bills").update(p).eq("id", id);
    if (error) {
      setError(error.message);
      load();
    }
  }

  function setStatus(b: Bill, status: Status) {
    patch(b.id, status === "paid" && !b.paid_on ? { status, paid_on: today } : { status });
  }

  async function add() {
    const amount = parseAmount(draft.amount);
    if (!draft.person_id) return setError("Pick a contractor for the new bill.");
    if (amount == null || Number.isNaN(amount)) return setError("Type the bill amount as a number.");
    setError("");
    const { error } = await supabase.from("contractor_bills").insert({
      person_id: draft.person_id,
      project_id: draft.project_id || null,
      bill_date: draft.bill_date || null,
      description: draft.description,
      amount,
      status: "received",
    });
    if (error) return setError(error.message);
    setDraft({ ...draft, description: "", amount: "" });
    if (draft.bill_date) setYear(draft.bill_date.slice(0, 4));
    load();
  }

  async function archive(b: Bill, archived: boolean) {
    setError("");
    const { error } = await supabase.from("contractor_bills").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", b.id);
    if (error) return setError(error.message);
    setRemoved(archived ? b : null);
    load();
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Contractor bills</h1>
        <div role="group" aria-label="Year" className="flex overflow-hidden rounded-md border border-line">
          {years.map((y) => (
            <button key={y} onClick={() => setYear(y)} aria-pressed={year === y} className={`px-4 py-2 text-[13px] ${year === y ? "bg-ink font-semibold text-white" : "bg-white"}`}>
              {y}
            </button>
          ))}
        </div>
      </div>

      <ErrorBanner text={error} />

      <div className="flex flex-wrap gap-3">
        <Stat label={`Paid in ${year}`} value={money(total(paid))} />
        <Stat label="Not paid yet" value={money(total(unpaid))} tone={unpaid.length ? "bad" : undefined} />
        {byPerson.map(({ p, paid }) => (
          <Stat key={p.id} label={`${p.name}${p.needs_1099 ? " (1099)" : ""}`} value={money(paid)} />
        ))}
      </div>

      <section className="card flex flex-wrap items-center gap-2 bg-panel !py-3">
        <select aria-label="Contractor" className="field" value={draft.person_id} onChange={(e) => setDraft({ ...draft, person_id: e.target.value })}>
          <option value="">Contractor</option>
          {contractors.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select aria-label="Project" className="field" value={draft.project_id} onChange={(e) => setDraft({ ...draft, project_id: e.target.value })}>
          <option value="">Project</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <input aria-label="Bill date" type="date" className="field" value={draft.bill_date} onChange={(e) => setDraft({ ...draft, bill_date: e.target.value })} />
        <input aria-label="Description" placeholder="Description" className="field min-w-40 flex-1" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add()} />
        <input aria-label="Amount" placeholder="Amount" inputMode="decimal" className="field w-28 text-right" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add()} />
        <button className="btn btn-dark" onClick={add}>
          Add bill
        </button>
      </section>

      {removed && <UndoBanner text={`Archived the ${money(Number(removed.amount))} bill from ${personById.get(removed.person_id)?.name ?? "contractor"}.`} onUndo={() => archive(removed, false)} />}

      {loaded && list.length === 0 && <p className="text-muted">No contractor bills for {year}.</p>}

      {list.length > 0 && (
        <section className="card overflow-x-auto !p-0">
          <table className="grid-table min-w-[1080px]">
            <thead>
              <tr>
                <th className="w-36">Bill date</th>
                <th className="w-44">Contractor</th>
                <th className="w-28">Project</th>
                <th>Description</th>
                <th className="w-28">Period</th>
                <th className="w-20 !text-right">Hours</th>
                <th className="w-28 !text-right">Amount</th>
                <th className="w-32">Status</th>
                <th className="w-36">Paid on</th>
                <th className="w-28">Paid through</th>
                <th className="w-40">Bill link</th>
                <th className="w-16" />
              </tr>
            </thead>
            <tbody>
              {list.map((b) => {
                const link = safeUrl(b.invoice_url);
                return (
                  <tr key={b.id}>
                    <td>
                      <Cell label="Bill date" type="date" value={b.bill_date} onSave={(v) => patch(b.id, { bill_date: v })} />
                    </td>
                    <td>
                      <select aria-label="Contractor" className="cell" value={b.person_id} onChange={(e) => patch(b.id, { person_id: e.target.value })}>
                        {people.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select aria-label="Project" className="cell" value={b.project_id ?? ""} onChange={(e) => patch(b.id, { project_id: e.target.value || null })}>
                        <option value="">None</option>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <Cell label="Description" value={b.description} onSave={(v) => patch(b.id, { description: v ?? "" })} />
                    </td>
                    <td>
                      <Cell label="Service period" value={b.service_period} onSave={(v) => patch(b.id, { service_period: v })} />
                    </td>
                    <td>
                      <NumCell label="Hours" value={b.hours == null ? null : Number(b.hours)} onSave={(v) => patch(b.id, { hours: v })} />
                    </td>
                    <td>
                      <NumCell label="Amount" value={Number(b.amount)} onSave={(v) => v != null && patch(b.id, { amount: v })} />
                    </td>
                    <td>
                      <select aria-label="Status" className={`cell pill !min-h-0 !w-auto !py-1 ${STATUS_STYLE[b.status]}`} value={b.status} onChange={(e) => setStatus(b, e.target.value as Status)}>
                        {STATUSES.map(([v, text]) => (
                          <option key={v} value={v}>
                            {text}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <Cell label="Paid on" type="date" value={b.paid_on} onSave={(v) => patch(b.id, { paid_on: v })} />
                    </td>
                    <td>
                      <Cell label="Paid through" placeholder="Upwork, ACH" value={b.paid_through} onSave={(v) => patch(b.id, { paid_through: v })} />
                    </td>
                    <td>
                      <div className="flex items-center">
                        <Cell label="Bill link" type="url" placeholder="https://" value={b.invoice_url} onSave={(v) => patch(b.id, { invoice_url: v })} />
                        {link && (
                          <a href={link} target="_blank" rel="noopener noreferrer" className="px-1 font-semibold text-accent underline">
                            Open
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="text-center">
                      <button className="text-xs text-muted underline" onClick={() => archive(b, true)}>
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
