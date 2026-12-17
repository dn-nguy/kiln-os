"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { addDays, isoDate } from "@/lib/time";
import { money, monthLabel, parseAmount, safeUrl } from "@/lib/format";
import { AreaCell, Cell, ErrorBanner, Labeled, NumCell, Stat, UndoBanner } from "@/components/ui";

type Line = {
  id: string;
  invoice_id: string;
  position: number;
  description: string;
  quantity: number;
  rate: number;
  amount: number;
  archived_at: string | null;
};
type Status = "scheduled" | "draft" | "sent" | "paid" | "void";
type Invoice = {
  id: string;
  client_id: string;
  project_id: string | null;
  invoice_date: string;
  due_date: string | null;
  service_period: string | null;
  description: string;
  status: Status;
  square_url: string | null;
  square_invoice_number: string | null;
  sent_on: string | null;
  paid_on: string | null;
  notes: string | null;
  invoice_lines: Line[];
};
type Named = { id: string; name: string };
type Project = Named & { client_id: string | null };

const STATUSES: [Status, string][] = [
  ["scheduled", "Scheduled"],
  ["draft", "Draft"],
  ["sent", "Sent"],
  ["paid", "Paid"],
  ["void", "Void"],
];
const STATUS_STYLE: Record<Status, string> = {
  scheduled: "bg-panel text-muted",
  draft: "bg-panel text-ink",
  sent: "bg-[#FBF1EA] text-accent",
  paid: "bg-[#E7F4EC] text-good",
  void: "bg-panel text-muted line-through",
};
const NET_DAYS = 30;
const COLS =
  "id,client_id,project_id,invoice_date,due_date,service_period,description,status,square_url,square_invoice_number,sent_on,paid_on,notes,invoice_lines(id,invoice_id,position,description,quantity,rate,amount,archived_at)";

const lines = (i: Invoice) => i.invoice_lines.filter((l) => !l.archived_at).sort((a, b) => a.position - b.position);
const total = (i: Invoice) => lines(i).reduce((t, l) => t + Number(l.amount), 0);
const sum = (list: Invoice[]) => list.reduce((t, i) => t + (i.status === "void" ? 0 : total(i)), 0);

export default function Invoices() {
  const supabase = useMemo(() => createClient(), []);
  const today = isoDate(new Date());
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [refs, setRefs] = useState<{ clients: Named[]; projects: Project[] }>({ clients: [], projects: [] });
  const { clients, projects } = refs;
  const [year, setYear] = useState(today.slice(0, 4));
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [removed, setRemoved] = useState<Invoice | null>(null);
  const [draft, setDraft] = useState({ client_id: "", invoice_date: today, description: "", amount: "" });

  const load = useCallback(async () => {
    const [i, c, p] = await Promise.all([
      supabase.from("invoices").select(COLS).is("archived_at", null).order("invoice_date").order("created_at"),
      supabase.from("clients").select("id,name").is("archived_at", null).order("name"),
      supabase.from("projects").select("id,name,client_id").is("archived_at", null).order("name"),
    ]);
    const err = i.error || c.error || p.error;
    if (err) return setError(err.message);
    setInvoices(i.data as unknown as Invoice[]);
    setRefs({ clients: c.data as Named[], projects: p.data as Project[] });
    setLoaded(true);
  }, [supabase, setInvoices, setRefs, setError, setLoaded]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const clientName = useMemo(() => new Map(clients.map((c) => [c.id, c.name])), [clients]);
  const years = useMemo(() => [...new Set([today.slice(0, 4), ...invoices.map((i) => i.invoice_date.slice(0, 4))])].sort(), [invoices, today]);
  const inYear = invoices.filter((i) => i.invoice_date.startsWith(year));
  const months = [...new Set(inYear.map((i) => i.invoice_date.slice(0, 7)))].sort();
  const overdue = (i: Invoice) => i.status === "sent" && !!i.due_date && i.due_date < today;

  // Saves a change, and reloads if the database refuses it so the screen never shows something that was not saved.
  async function patch(id: string, p: Partial<Invoice>) {
    setError("");
    setInvoices((list) => list.map((i) => (i.id === id ? { ...i, ...p } : i)));
    const { error } = await supabase.from("invoices").update(p).eq("id", id);
    if (error) {
      setError(error.message);
      load();
    }
  }

  function setStatus(i: Invoice, status: Status) {
    const p: Partial<Invoice> = { status };
    if (status === "sent" && !i.sent_on) p.sent_on = today;
    if (status === "paid" && !i.paid_on) p.paid_on = today;
    patch(i.id, p);
  }

  function setDate(i: Invoice, invoice_date: string | null) {
    if (!invoice_date) return;
    const p: Partial<Invoice> = { invoice_date };
    // Keep net 30 in step unless the due date was set by hand.
    if (!i.due_date || i.due_date === addDays(i.invoice_date, NET_DAYS)) p.due_date = addDays(invoice_date, NET_DAYS);
    patch(i.id, p);
  }

  async function patchLine(inv: Invoice, id: string, p: Partial<Line>) {
    setError("");
    const { data, error } = await supabase.from("invoice_lines").update(p).eq("id", id).select("id,invoice_id,position,description,quantity,rate,amount,archived_at").single();
    if (error) return setError(error.message);
    setInvoices((list) => list.map((i) => (i.id === inv.id ? { ...i, invoice_lines: i.invoice_lines.map((l) => (l.id === id ? (data as Line) : l)) } : i)));
  }

  async function addLine(inv: Invoice, seed: { description?: string; rate?: number } = {}) {
    setError("");
    const position = Math.max(-1, ...lines(inv).map((l) => l.position)) + 1;
    const { data, error } = await supabase
      .from("invoice_lines")
      .insert({ invoice_id: inv.id, position, description: seed.description ?? "", quantity: 1, rate: seed.rate ?? 0 })
      .select("id,invoice_id,position,description,quantity,rate,amount,archived_at")
      .single();
    if (error) return setError(error.message);
    setInvoices((list) => list.map((i) => (i.id === inv.id ? { ...i, invoice_lines: [...i.invoice_lines, data as Line] } : i)));
  }

  // The amount in the row edits the invoice's only line. With several lines it is edited line by line below the row.
  function setAmount(inv: Invoice, amount: number | null) {
    const ls = lines(inv);
    if (amount == null) return;
    if (ls.length === 0) return addLine(inv, { description: inv.description, rate: amount });
    if (ls.length === 1) return patchLine(inv, ls[0].id, { quantity: 1, rate: amount });
  }

  async function addInvoice() {
    const amount = parseAmount(draft.amount);
    if (!draft.client_id) return setError("Pick a client for the new invoice.");
    if (!draft.invoice_date) return setError("Pick a date for the new invoice.");
    if (Number.isNaN(amount)) return setError("The amount is not a number.");
    setError("");
    const project = projects.find((p) => p.client_id === draft.client_id);
    const { data, error } = await supabase
      .from("invoices")
      .insert({
        client_id: draft.client_id,
        project_id: project?.id ?? null,
        invoice_date: draft.invoice_date,
        due_date: addDays(draft.invoice_date, NET_DAYS),
        description: draft.description,
        status: "scheduled",
      })
      .select("id")
      .single();
    if (error) return setError(error.message);
    if (amount != null) {
      const res = await supabase.from("invoice_lines").insert({ invoice_id: data.id, position: 0, description: draft.description, quantity: 1, rate: amount });
      if (res.error) setError(res.error.message);
    }
    setDraft({ ...draft, description: "", amount: "" });
    setYear(draft.invoice_date.slice(0, 4));
    load();
  }

  async function archive(inv: Invoice, archived: boolean) {
    setError("");
    const { error } = await supabase.from("invoices").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", inv.id);
    if (error) return setError(error.message);
    setRemoved(archived ? inv : null);
    setOpen(null);
    load();
  }

  const live = inYear.filter((i) => i.status !== "void");
  const paid = live.filter((i) => i.status === "paid");
  const outstanding = live.filter((i) => i.status === "sent");
  const upcoming = live.filter((i) => i.status === "scheduled" || i.status === "draft");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Invoices</h1>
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
        <Stat label={`${year} total`} value={money(sum(live))} />
        <Stat label="Paid" value={money(sum(paid))} tone="good" />
        <Stat label="Sent, not paid" value={money(sum(outstanding))} tone={outstanding.some(overdue) ? "bad" : undefined} />
        <Stat label="Scheduled" value={money(sum(upcoming))} />
      </div>

      <section className="card flex flex-wrap items-center gap-2 bg-panel !py-3">
        <select aria-label="Client" className="field" value={draft.client_id} onChange={(e) => setDraft({ ...draft, client_id: e.target.value })}>
          <option value="">Client</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <input aria-label="Invoice date" type="date" className="field" value={draft.invoice_date} onChange={(e) => setDraft({ ...draft, invoice_date: e.target.value })} />
        <input aria-label="Description" placeholder="Description" className="field min-w-40 flex-1" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} onKeyDown={(e) => e.key === "Enter" && addInvoice()} />
        <input aria-label="Amount" placeholder="Amount" inputMode="decimal" className="field w-28 text-right" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} onKeyDown={(e) => e.key === "Enter" && addInvoice()} />
        <button className="btn btn-dark" onClick={addInvoice}>
          Add invoice
        </button>
      </section>

      {removed && <UndoBanner text={`Archived the ${removed.invoice_date} invoice for ${clientName.get(removed.client_id) ?? "client"}.`} onUndo={() => archive(removed, false)} />}

      {loaded && months.length === 0 && <p className="text-muted">No invoices dated {year}.</p>}

      {months.map((m) => {
        const list = inYear.filter((i) => i.invoice_date.startsWith(m));
        return (
          <section key={m} className="card !p-0">
            <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line bg-panel px-4 py-2.5">
              <h2 className="text-sm font-bold">{monthLabel(m)}</h2>
              <p className="text-[13px] text-muted">
                {list.length} {list.length === 1 ? "invoice" : "invoices"} · <strong className="font-mono text-ink">{money(sum(list))}</strong> · Paid{" "}
                <strong className="font-mono text-good">{money(sum(list.filter((i) => i.status === "paid")))}</strong>
              </p>
            </header>
            <div className="overflow-x-auto">
              <table className="grid-table min-w-[900px]">
                <thead>
                  <tr>
                    <th className="w-36">Date</th>
                    <th className="w-40">Client</th>
                    <th>Description</th>
                    <th className="w-32">Period</th>
                    <th className="w-28 !text-right">Amount</th>
                    <th className="w-32">Status</th>
                    <th className="w-36">Sent</th>
                    <th className="w-36">Paid</th>
                    <th className="w-16">Square</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody>
                  {list.map((i) => {
                    const ls = lines(i);
                    const link = safeUrl(i.square_url);
                    const isOpen = open === i.id;
                    return (
                      <Fragment key={i.id}>
                        <tr className={i.status === "void" ? "opacity-60" : ""}>
                          <td>
                            <Cell label="Invoice date" type="date" value={i.invoice_date} onSave={(v) => setDate(i, v)} />
                          </td>
                          <td>
                            <select aria-label="Client" className="cell" value={i.client_id} onChange={(e) => patch(i.id, { client_id: e.target.value })}>
                              {clients.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <Cell label="Description" value={i.description} onSave={(v) => patch(i.id, { description: v ?? "" })} />
                          </td>
                          <td>
                            <Cell label="Service period" value={i.service_period} onSave={(v) => patch(i.id, { service_period: v })} />
                          </td>
                          <td>
                            {ls.length > 1 ? (
                              <button className="cell text-right font-mono" title="Several line items. Open the row to edit them." onClick={() => setOpen(i.id)}>
                                {money(total(i), true)}
                              </button>
                            ) : (
                              <NumCell label="Amount" value={ls.length ? total(i) : null} placeholder="0.00" onSave={(v) => setAmount(i, v)} />
                            )}
                          </td>
                          <td>
                            <select aria-label="Status" className={`cell pill !min-h-0 !w-auto !py-1 ${STATUS_STYLE[i.status]}`} value={i.status} onChange={(e) => setStatus(i, e.target.value as Status)}>
                              {STATUSES.map(([v, text]) => (
                                <option key={v} value={v}>
                                  {text}
                                </option>
                              ))}
                            </select>
                            {overdue(i) && <span className="ml-1 text-xs font-semibold text-bad">Overdue</span>}
                          </td>
                          <td>
                            <Cell label="Sent on" type="date" value={i.sent_on} onSave={(v) => patch(i.id, { sent_on: v })} />
                          </td>
                          <td>
                            <Cell label="Paid on" type="date" value={i.paid_on} onSave={(v) => patch(i.id, { paid_on: v })} />
                          </td>
                          <td className="!px-2">
                            {link ? (
                              <a href={link} target="_blank" rel="noopener noreferrer" className="font-semibold text-accent underline">
                                Open
                              </a>
                            ) : (
                              <button className="text-muted underline" onClick={() => setOpen(i.id)}>
                                Add
                              </button>
                            )}
                          </td>
                          <td>
                            <button className="cell text-center" aria-expanded={isOpen} aria-label={isOpen ? "Close details" : "Open details"} onClick={() => setOpen(isOpen ? null : i.id)}>
                              {isOpen ? "▾" : "▸"}
                            </button>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr>
                            <td colSpan={10} className="!p-0">
                              <div className="flex flex-col gap-3 bg-panel p-4">
                                <table className="grid-table max-w-3xl bg-white">
                                  <thead>
                                    <tr>
                                      <th>Line item</th>
                                      <th className="w-20 !text-right">Qty</th>
                                      <th className="w-28 !text-right">Rate</th>
                                      <th className="w-28 !text-right">Amount</th>
                                      <th className="w-20" />
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {ls.map((l) => (
                                      <tr key={l.id}>
                                        <td>
                                          <Cell label="Line description" value={l.description} onSave={(v) => patchLine(i, l.id, { description: v ?? "" })} />
                                        </td>
                                        <td>
                                          <NumCell label="Quantity" value={Number(l.quantity)} onSave={(v) => v != null && patchLine(i, l.id, { quantity: v })} />
                                        </td>
                                        <td>
                                          <NumCell label="Rate" value={Number(l.rate)} onSave={(v) => v != null && patchLine(i, l.id, { rate: v })} />
                                        </td>
                                        <td className="!px-2 text-right font-mono">{money(Number(l.amount), true)}</td>
                                        <td className="text-center">
                                          <button className="text-xs text-muted underline" onClick={() => patchLine(i, l.id, { archived_at: new Date().toISOString() })}>
                                            Remove
                                          </button>
                                        </td>
                                      </tr>
                                    ))}
                                    <tr>
                                      <td colSpan={3} className="!px-2 !py-2">
                                        <button className="text-[13px] font-semibold text-accent underline" onClick={() => addLine(i)}>
                                          Add line item
                                        </button>
                                      </td>
                                      <td className="!px-2 text-right font-mono font-bold">{money(total(i), true)}</td>
                                      <td />
                                    </tr>
                                  </tbody>
                                </table>
                                <div className="grid max-w-3xl grid-cols-2 gap-3 md:grid-cols-4">
                                  <Labeled label="Due date">
                                    <Cell label="Due date" type="date" value={i.due_date} onSave={(v) => patch(i.id, { due_date: v })} />
                                  </Labeled>
                                  <Labeled label="Square invoice number">
                                    <Cell label="Square invoice number" value={i.square_invoice_number} onSave={(v) => patch(i.id, { square_invoice_number: v })} />
                                  </Labeled>
                                  <Labeled label="Project">
                                    <select aria-label="Project" className="cell" value={i.project_id ?? ""} onChange={(e) => patch(i.id, { project_id: e.target.value || null })}>
                                      <option value="">None</option>
                                      {projects.map((p) => (
                                        <option key={p.id} value={p.id}>
                                          {p.name}
                                        </option>
                                      ))}
                                    </select>
                                  </Labeled>
                                  <div className="col-span-2 md:col-span-4">
                                    <Labeled label="Square link">
                                      <Cell label="Square link" type="url" placeholder="https://" value={i.square_url} onSave={(v) => patch(i.id, { square_url: v })} />
                                    </Labeled>
                                  </div>
                                </div>
                                <div className="max-w-3xl">
                                  <AreaCell label="Notes" rows={2} value={i.notes} onSave={(v) => patch(i.id, { notes: v })} />
                                </div>
                                <div>
                                  <button className="btn" onClick={() => archive(i, true)}>
                                    Archive invoice
                                  </button>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}
