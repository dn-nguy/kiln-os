"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { safeUrl } from "@/lib/format";
import { AreaCell, Cell, ErrorBanner, Labeled, NumCell, Tabs, UndoBanner } from "@/components/ui";

type Status = "lead" | "proposal" | "contract" | "active" | "offboarding" | "former" | "lost";
type Contact = {
  id: string;
  client_id: string;
  name: string;
  email: string | null;
  title: string | null;
  is_primary: boolean;
  archived_at: string | null;
};
type Client = {
  id: string;
  name: string;
  status: Status;
  lead_source: string | null;
  warmth: string | null;
  next_step: string | null;
  next_step_date: string | null;
  website: string | null;
  proposal_url: string | null;
  contract_url: string | null;
  notes: string | null;
  sales_status: string | null;
  referred_by: string | null;
  signed_amount: number | null;
  allocated_hours: number | null;
  meeting_notes: string | null;
  contacts: Contact[];
};
type Tab = "clients" | "pipeline" | "past";

const STATUSES: [Status, string][] = [
  ["lead", "Lead"],
  ["proposal", "Proposal"],
  ["contract", "Contract"],
  ["active", "Active"],
  ["offboarding", "Offboarding"],
  ["former", "Former"],
  ["lost", "Lost"],
];
const TAB_OF: Record<Status, Tab> = {
  lead: "pipeline",
  proposal: "pipeline",
  contract: "pipeline",
  active: "clients",
  offboarding: "clients",
  former: "past",
  lost: "past",
};
const STATUS_STYLE: Record<Status, string> = {
  lead: "bg-panel text-ink",
  proposal: "bg-[#FBF1EA] text-accent",
  contract: "bg-[#FBF1EA] text-accent",
  active: "bg-[#E7F4EC] text-good",
  offboarding: "bg-panel text-muted",
  former: "bg-panel text-muted",
  lost: "bg-panel text-muted",
};
const CONTACT_COLS = "id,client_id,name,email,title,is_primary,archived_at";
const COLS = `id,name,status,lead_source,warmth,next_step,next_step_date,website,proposal_url,contract_url,notes,sales_status,referred_by,signed_amount,allocated_hours,meeting_notes,contacts(${CONTACT_COLS})`;

const contactsOf = (c: Client) => c.contacts.filter((x) => !x.archived_at).sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.name.localeCompare(b.name));

export default function Clients() {
  const supabase = useMemo(() => createClient(), []);
  const [clients, setClients] = useState<Client[]>([]);
  const [tab, setTab] = useState<Tab>("clients");
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [removed, setRemoved] = useState<Client | null>(null);
  const [name, setName] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("clients").select(COLS).is("archived_at", null).order("name");
    if (error) return setError(error.message);
    setClients(data as unknown as Client[]);
    setLoaded(true);
  }, [supabase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  async function patch(id: string, p: Partial<Client>) {
    setError("");
    setClients((list) => list.map((c) => (c.id === id ? { ...c, ...p } : c)));
    const { error } = await supabase.from("clients").update(p).eq("id", id);
    if (error) {
      setError(error.message);
      load();
    }
  }

  async function patchContact(id: string, p: Partial<Contact>) {
    setError("");
    const { error } = await supabase.from("contacts").update(p).eq("id", id);
    if (error) setError(error.message);
    load();
  }

  async function addContact(c: Client) {
    setError("");
    const { error } = await supabase.from("contacts").insert({ client_id: c.id, name: "New contact", is_primary: contactsOf(c).length === 0 });
    if (error) setError(error.message);
    load();
  }

  async function add() {
    const n = name.trim();
    if (!n) return setError(tab === "pipeline" ? "Type a name for the new lead." : "Type a name for the new client.");
    setError("");
    const status: Status = tab === "pipeline" ? "lead" : tab === "past" ? "former" : "active";
    const { data, error } = await supabase.from("clients").insert({ name: n, status }).select("id").single();
    if (error) return setError(error.message);
    setName("");
    setOpen(data.id);
    load();
  }

  async function archive(c: Client, archived: boolean) {
    setError("");
    const { error } = await supabase.from("clients").update({ archived_at: archived ? new Date().toISOString() : null }).eq("id", c.id);
    if (error) return setError(error.message);
    setRemoved(archived ? c : null);
    setOpen(null);
    load();
  }

  const count = (t: Tab) => clients.filter((c) => TAB_OF[c.status] === t).length;
  const list = clients.filter((c) => TAB_OF[c.status] === tab);
  const pipeline = tab === "pipeline";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Clients and leads</h1>
        <Tabs
          label="Group"
          value={tab}
          onChange={(t) => {
            setTab(t);
            setOpen(null);
          }}
          options={[
            ["clients", `Clients (${count("clients")})`],
            ["pipeline", `Leads (${count("pipeline")})`],
            ["past", `Past (${count("past")})`],
          ]}
        />
      </div>

      <ErrorBanner text={error} />

      <section className="card flex flex-wrap items-center gap-2 bg-panel !py-3">
        <input aria-label="Name" placeholder={pipeline ? "New lead name" : "New client name"} className="field min-w-40 flex-1" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <button className="btn btn-dark" onClick={add}>
          {pipeline ? "Add lead" : "Add client"}
        </button>
      </section>

      {removed && <UndoBanner text={`Archived ${removed.name}.`} onUndo={() => archive(removed, false)} />}

      {loaded && list.length === 0 && <p className="text-muted">Nothing here yet.</p>}

      {list.length > 0 && (
        <section className="card overflow-x-auto !p-0">
          <table className="grid-table min-w-[820px]">
            <thead>
              <tr>
                <th>Name</th>
                <th className="w-36">Status</th>
                <th className="w-56">Primary contact</th>
                <th>Next step</th>
                <th className="w-36">By</th>
                {pipeline && <th className="w-36">Source</th>}
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {list.map((c) => {
                const people = contactsOf(c);
                const primary = people[0];
                const isOpen = open === c.id;
                return (
                  <Fragment key={c.id}>
                    <tr>
                      <td>
                        <Cell label="Name" className="font-semibold" value={c.name} onSave={(v) => v && patch(c.id, { name: v })} />
                      </td>
                      <td>
                        <select aria-label="Status" className={`cell pill !min-h-0 !w-auto !py-1 ${STATUS_STYLE[c.status]}`} value={c.status} onChange={(e) => patch(c.id, { status: e.target.value as Status })}>
                          {STATUSES.map(([v, text]) => (
                            <option key={v} value={v}>
                              {text}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="!px-2">
                        {primary ? (
                          <>
                            <div>{primary.name}</div>
                            {primary.email && (
                              <a className="text-xs text-muted underline" href={`mailto:${primary.email}`}>
                                {primary.email}
                              </a>
                            )}
                          </>
                        ) : (
                          <span className="text-muted">None</span>
                        )}
                      </td>
                      <td>
                        <Cell label="Next step" value={c.next_step} onSave={(v) => patch(c.id, { next_step: v })} />
                      </td>
                      <td>
                        <Cell label="Next step date" type="date" value={c.next_step_date} onSave={(v) => patch(c.id, { next_step_date: v })} />
                      </td>
                      {pipeline && (
                        <td>
                          <Cell label="Lead source" value={c.lead_source} onSave={(v) => patch(c.id, { lead_source: v })} />
                        </td>
                      )}
                      <td>
                        <button className="cell text-center" aria-expanded={isOpen} aria-label={isOpen ? "Close details" : "Open details"} onClick={() => setOpen(isOpen ? null : c.id)}>
                          {isOpen ? "▾" : "▸"}
                        </button>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={pipeline ? 7 : 6} className="!p-0">
                          <div className="flex flex-col gap-3 bg-panel p-4">
                            <table className="grid-table max-w-3xl bg-white">
                              <thead>
                                <tr>
                                  <th>Contact</th>
                                  <th>Email</th>
                                  <th>Title</th>
                                  <th className="w-20">Primary</th>
                                  <th className="w-20" />
                                </tr>
                              </thead>
                              <tbody>
                                {people.map((p) => (
                                  <tr key={p.id}>
                                    <td>
                                      <Cell label="Contact name" value={p.name} onSave={(v) => v && patchContact(p.id, { name: v })} />
                                    </td>
                                    <td>
                                      <Cell label="Contact email" type="email" value={p.email} onSave={(v) => patchContact(p.id, { email: v })} />
                                    </td>
                                    <td>
                                      <Cell label="Contact title" value={p.title} onSave={(v) => patchContact(p.id, { title: v })} />
                                    </td>
                                    <td className="text-center">
                                      <input type="checkbox" aria-label="Primary contact" checked={p.is_primary} onChange={(e) => patchContact(p.id, { is_primary: e.target.checked })} />
                                    </td>
                                    <td className="text-center">
                                      <button className="text-xs text-muted underline" onClick={() => patchContact(p.id, { archived_at: new Date().toISOString() })}>
                                        Remove
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                                <tr>
                                  <td colSpan={5} className="!px-2 !py-2">
                                    <button className="text-[13px] font-semibold text-accent underline" onClick={() => addContact(c)}>
                                      Add contact
                                    </button>
                                  </td>
                                </tr>
                              </tbody>
                            </table>
                            <div className="grid max-w-3xl grid-cols-2 gap-3 md:grid-cols-4">
                              <Labeled label="Lead source">
                                <Cell label="Lead source" value={c.lead_source} onSave={(v) => patch(c.id, { lead_source: v })} />
                              </Labeled>
                              <Labeled label="Referred by">
                                <Cell label="Referred by" value={c.referred_by} onSave={(v) => patch(c.id, { referred_by: v })} />
                              </Labeled>
                              <Labeled label="Warmth">
                                <Cell label="Warmth" value={c.warmth} onSave={(v) => patch(c.id, { warmth: v })} />
                              </Labeled>
                              <Labeled label="Sales stage">
                                <Cell label="Sales stage" value={c.sales_status} onSave={(v) => patch(c.id, { sales_status: v })} />
                              </Labeled>
                              <Labeled label="Signed amount">
                                <NumCell label="Signed amount" value={c.signed_amount} onSave={(v) => patch(c.id, { signed_amount: v })} />
                              </Labeled>
                              <Labeled label="Hours per month">
                                <NumCell label="Hours per month" value={c.allocated_hours} onSave={(v) => patch(c.id, { allocated_hours: v })} />
                              </Labeled>
                              {(
                                [
                                  ["website", "Website"],
                                  ["proposal_url", "Proposal link"],
                                  ["contract_url", "Contract link"],
                                ] as const
                              ).map(([key, label]) => {
                                const link = safeUrl(c[key]);
                                return (
                                  <div key={key} className="col-span-2">
                                    <Labeled label={label}>
                                      <div className="flex items-center">
                                        <Cell label={label} type="url" placeholder="https://" value={c[key]} onSave={(v) => patch(c.id, { [key]: v })} />
                                        {link && (
                                          <a href={link} target="_blank" rel="noopener noreferrer" className="px-2 font-semibold text-accent underline">
                                            Open
                                          </a>
                                        )}
                                      </div>
                                    </Labeled>
                                  </div>
                                );
                              })}
                            </div>
                            <div className="grid max-w-3xl gap-3 md:grid-cols-2">
                              <AreaCell label="Notes" rows={6} value={c.notes} onSave={(v) => patch(c.id, { notes: v })} />
                              <AreaCell label="Meeting notes" rows={6} value={c.meeting_notes} onSave={(v) => patch(c.id, { meeting_notes: v })} />
                            </div>
                            <div>
                              <button className="btn" onClick={() => archive(c, true)}>
                                Archive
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
        </section>
      )}
    </div>
  );
}
