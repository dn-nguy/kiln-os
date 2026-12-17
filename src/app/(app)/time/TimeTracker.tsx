"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { addDays, fmtClock, fmtMinutes, fromIso, isoDate, monthBounds, parseDuration, timerMinutes, weekStart } from "@/lib/time";

type Project = {
  id: string;
  name: string;
  type: string;
  status: "active" | "paused" | "complete";
  monthly_hours: number | null;
  monthly_fee: number | null;
  overage_rate: number | null;
  inactive_after: string | null;
  clients: { name: string } | null;
};
type Person = { id: string; name: string; role: string };
type Entry = {
  id: string;
  project_id: string;
  person_id: string;
  entry_date: string;
  minutes: number;
  activity: string;
  description: string;
  billable: boolean;
};
type Timer = {
  id: string;
  project_id: string | null;
  person_id: string | null;
  activity: string;
  description: string;
  billable: boolean;
  started_at: string;
};
type View = "day" | "week" | "projects";

const ACTIVITIES: [string, string][] = [
  ["build", "Build"],
  ["meeting", "Meeting"],
  ["email", "Email"],
  ["admin_pm", "Admin/PM"],
  ["other", "Other"],
];
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const ENTRY_COLS = "id,project_id,person_id,entry_date,minutes,activity,description,billable";

const sum = (list: Entry[]) => list.reduce((t, e) => t + e.minutes, 0);
const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export default function TimeTracker() {
  const supabase = useMemo(() => createClient(), []);
  const [view, setView] = useState<View>("day");
  const [date, setDate] = useState(() => isoDate(new Date()));
  const [projects, setProjects] = useState<Project[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [timer, setTimer] = useState<Timer | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [error, setError] = useState("");
  const [removed, setRemoved] = useState<Entry | null>(null);
  const [draft, setDraft] = useState({ project_id: "", person_id: "", activity: "build", description: "", hours: "", billable: true });
  const [idle, setIdle] = useState({ project_id: "", activity: "build", description: "", billable: true });

  const wk = weekStart(date);
  const [m0, m1] = monthBounds(date);
  const from = wk < m0 ? wk : m0;
  const to = addDays(wk, 6) > m1 ? addDays(wk, 6) : m1;

  const fail = (e: { message: string } | null) => {
    if (e) setError(e.message);
    return !!e;
  };

  const loadEntries = useCallback(async () => {
    const { data, error } = await supabase
      .from("time_entries")
      .select(ENTRY_COLS)
      .is("archived_at", null)
      .gte("entry_date", from)
      .lte("entry_date", to)
      .order("created_at");
    if (error) setError(error.message);
    else setEntries(data as Entry[]);
  }, [supabase, from, to]);

  const loadBase = useCallback(async () => {
    const [p, pe, t] = await Promise.all([
      supabase.from("projects").select("id,name,type,status,monthly_hours,monthly_fee,overage_rate,inactive_after,clients(name)").is("archived_at", null).order("name"),
      supabase.from("people").select("id,name,role").is("archived_at", null).order("name"),
      supabase.from("timers").select("*").maybeSingle(),
    ]);
    const err = p.error || pe.error || t.error;
    if (err) return setError(err.message);
    setProjects(p.data as unknown as Project[]);
    setPeople(pe.data as Person[]);
    setTimer(t.data as Timer | null);
  }, [supabase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadBase();
  }, [loadBase]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadEntries();
  }, [loadEntries]);
  useEffect(() => {
    if (!timer) return;
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, [timer]);

  const owner = people.find((p) => p.role === "owner") ?? people[0];
  const activeProjects = projects.filter((p) => p.status === "active" && (!p.inactive_after || p.inactive_after >= date));
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  // ----- timer -----
  async function startTimer(seed = idle) {
    if (!seed.project_id) return setError("Pick a project before starting the timer.");
    setError("");
    const { data, error } = await supabase
      .from("timers")
      .insert({ ...seed, person_id: owner?.id ?? null, started_at: new Date().toISOString() })
      .select()
      .single();
    if (!fail(error)) {
      setNow(new Date());
      setTimer(data as Timer);
    }
  }
  async function patchTimer(patch: Partial<Timer>) {
    if (!timer) return;
    setTimer({ ...timer, ...patch });
    fail((await supabase.from("timers").update(patch).eq("id", timer.id)).error);
  }
  async function stopTimer() {
    if (!timer) return;
    if (!timer.project_id || !timer.person_id) return setError("The timer needs a project before it can be saved.");
    const stopped = new Date();
    const { error } = await supabase.from("time_entries").insert({
      project_id: timer.project_id,
      person_id: timer.person_id,
      entry_date: isoDate(stopped),
      minutes: timerMinutes(timer.started_at, stopped),
      activity: timer.activity,
      description: timer.description,
      billable: timer.billable,
    });
    if (fail(error)) return; // keep the timer if the entry did not save
    await discardTimer();
    loadEntries();
  }
  async function discardTimer() {
    if (!timer) return;
    if (!fail((await supabase.from("timers").delete().eq("id", timer.id)).error)) setTimer(null);
  }

  // ----- entries -----
  async function addEntry() {
    const minutes = parseDuration(draft.hours);
    const person_id = draft.person_id || owner?.id;
    if (!draft.project_id || !person_id) return setError("Pick a project.");
    if (minutes === null) return setError("Enter time as h:mm, for example 1:30.");
    setError("");
    const { error } = await supabase.from("time_entries").insert({
      project_id: draft.project_id,
      person_id,
      entry_date: date,
      minutes,
      activity: draft.activity,
      description: draft.description,
      billable: draft.billable,
    });
    if (fail(error)) return;
    setDraft({ ...draft, description: "", hours: "" });
    loadEntries();
  }
  async function patchEntry(id: string, patch: Partial<Entry>) {
    setEntries((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));
    if (fail((await supabase.from("time_entries").update(patch).eq("id", id)).error)) loadEntries();
  }
  async function removeEntry(e: Entry) {
    // Archived, never deleted, so it can be brought back.
    if (fail((await supabase.from("time_entries").update({ archived_at: new Date().toISOString() }).eq("id", e.id)).error)) return;
    setEntries((list) => list.filter((x) => x.id !== e.id));
    setRemoved(e);
  }
  async function undoRemove() {
    if (!removed) return;
    if (!fail((await supabase.from("time_entries").update({ archived_at: null }).eq("id", removed.id)).error)) {
      setRemoved(null);
      loadEntries();
    }
  }
  async function patchProject(id: string, patch: Partial<Project>) {
    setProjects((list) => list.map((p) => (p.id === id ? { ...p, ...patch } : p)));
    if (fail((await supabase.from("projects").update(patch).eq("id", id)).error)) loadBase();
  }

  // ----- derived -----
  const dayEntries = entries.filter((e) => e.entry_date === date);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(wk, i));
  const weekEntries = entries.filter((e) => e.entry_date >= wk && e.entry_date <= weekDays[6]);
  const monthEntries = entries.filter((e) => e.entry_date >= m0 && e.entry_date <= m1);
  const monthLabel = fromIso(date).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const short = (s: string) => fromIso(s).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const step = view === "projects" ? null : view === "week" ? 7 : 1;
  const shift = (dir: 1 | -1) => {
    if (step) return setDate(addDays(date, dir * step));
    const d = fromIso(date);
    setDate(isoDate(new Date(d.getFullYear(), d.getMonth() + dir, 1)));
  };
  const groups = [...new Set(dayEntries.map((e) => e.project_id))].map((pid) => ({
    project: projectById.get(pid),
    rows: dayEntries.filter((e) => e.project_id === pid),
  }));
  const running = timer ? Math.floor((now.getTime() - new Date(timer.started_at).getTime()) / 1000) : 0;
  const t = timer ?? idle;
  const setT = (patch: Partial<typeof idle>) => (timer ? patchTimer(patch) : setIdle({ ...idle, ...patch }));

  const projectOptions = (list: Project[]) => (
    <>
      <option value="">Project</option>
      {list.map((p) => (
        <option key={p.id} value={p.id}>{p.name}</option>
      ))}
    </>
  );
  const activityOptions = ACTIVITIES.map(([v, l]) => <option key={v} value={v}>{l}</option>);

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Time Tracker</h1>
        <button className="btn" onClick={() => { loadBase(); loadEntries(); }}>Reload</button>
      </header>

      {error && (
        <div role="alert" className="flex justify-between rounded-md border border-bad/40 bg-bad/5 px-3 py-2 text-bad">
          <span>{error}</span>
          <button onClick={() => setError("")} aria-label="Dismiss">✕</button>
        </div>
      )}

      <section className="card">
        <div className="mb-2 text-xs font-semibold text-muted">Active timer</div>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Timer project" className="field" value={t.project_id ?? ""} onChange={(e) => setT({ project_id: e.target.value })}>
            {projectOptions(activeProjects)}
          </select>
          <input
            aria-label="What are you working on?"
            placeholder="What are you working on?"
            className="field min-w-40 flex-1"
            value={t.description}
            onChange={(e) => (timer ? setTimer({ ...timer, description: e.target.value }) : setIdle({ ...idle, description: e.target.value }))}
            onBlur={(e) => timer && patchTimer({ description: e.target.value })}
          />
          <label className="flex items-center gap-1.5 text-[13px]">
            <input type="checkbox" checked={t.billable} onChange={(e) => setT({ billable: e.target.checked })} /> Billable
          </label>
          <select aria-label="Timer activity" className="field" value={t.activity} onChange={(e) => setT({ activity: e.target.value })}>
            {activityOptions}
          </select>
        </div>
        <div className={`my-3 text-center font-mono text-5xl font-bold ${timer ? "text-accent" : "text-muted"}`} aria-live="off">
          {fmtClock(running)}
        </div>
        <div className="flex justify-center gap-2">
          {timer ? (
            <>
              <button className="btn btn-primary" onClick={stopTimer}>Stop</button>
              <button className="btn" onClick={discardTimer}>Discard</button>
            </>
          ) : (
            <button className="btn btn-primary" onClick={() => startTimer()}>Start</button>
          )}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="View" className="flex overflow-hidden rounded-md border border-line">
          {(["day", "week", "projects"] as View[]).map((v) => (
            <button key={v} onClick={() => setView(v)} aria-pressed={view === v} className={`px-4 py-2 text-[13px] capitalize ${view === v ? "bg-ink font-semibold text-white" : "bg-white"}`}>
              {v}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="text-muted">
            This month <strong className="text-ink">{fmtMinutes(sum(monthEntries))}</strong> · Billable{" "}
            <strong className="text-ink">{fmtMinutes(sum(monthEntries.filter((e) => e.billable)))}</strong>
          </span>
          <button className="btn" aria-label="Previous" onClick={() => shift(-1)}>‹</button>
          <button className="btn" onClick={() => setDate(isoDate(new Date()))}>Today</button>
          <button className="btn" aria-label="Next" onClick={() => shift(1)}>›</button>
          <strong>{view === "projects" ? monthLabel : `${short(wk)} to ${short(weekDays[6])}`}</strong>
        </div>
      </div>

      {view !== "projects" && (
        <section className="card flex gap-1 !px-3 !pb-0 !pt-2">
          {weekDays.map((d, i) => {
            const on = d === date;
            const mins = sum(entries.filter((e) => e.entry_date === d));
            return (
              <button key={d} onClick={() => { setDate(d); setView("day"); }} aria-pressed={on} className={`flex-1 rounded-t-md border-b-[3px] px-1 pb-2 pt-2.5 text-center ${on ? "border-accent bg-[#FBF1EA]" : "border-transparent"}`}>
                <div className="text-xs text-muted">{DAY_NAMES[i]}</div>
                <div className={`text-lg ${on ? "font-bold" : "font-medium"}`}>{fromIso(d).getDate()}</div>
                <div className="font-mono text-xs text-muted">{fmtMinutes(mins)}</div>
              </button>
            );
          })}
          <div className="flex-1 border-l border-line px-1 pb-2 pt-2.5 text-center">
            <div className="text-xs text-muted">Week</div>
            <div className="mt-2 font-mono text-lg font-bold">{fmtMinutes(sum(weekEntries))}</div>
          </div>
        </section>
      )}

      {view === "day" && (
        <>
          <section className="card flex flex-wrap items-center gap-2 bg-panel !py-3">
            <select aria-label="Project" className="field" value={draft.project_id} onChange={(e) => setDraft({ ...draft, project_id: e.target.value })}>
              {projectOptions(activeProjects)}
            </select>
            <select aria-label="Person" className="field" value={draft.person_id || owner?.id || ""} onChange={(e) => setDraft({ ...draft, person_id: e.target.value })}>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select aria-label="Activity" className="field" value={draft.activity} onChange={(e) => setDraft({ ...draft, activity: e.target.value })}>
              {activityOptions}
            </select>
            <input aria-label="Description" placeholder="Description" className="field min-w-40 flex-1" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} onKeyDown={(e) => e.key === "Enter" && addEntry()} />
            <input aria-label="Time, h:mm" placeholder="h:mm" className="field w-16" value={draft.hours} onChange={(e) => setDraft({ ...draft, hours: e.target.value })} onKeyDown={(e) => e.key === "Enter" && addEntry()} />
            <label className="flex items-center gap-1.5 text-[13px]">
              <input type="checkbox" checked={draft.billable} onChange={(e) => setDraft({ ...draft, billable: e.target.checked })} /> Billable
            </label>
            <button className="btn btn-dark" onClick={addEntry}>Add</button>
          </section>

          {removed && (
            <div className="flex items-center justify-between rounded-md bg-panel px-3 py-2 text-[13px]">
              <span>Entry removed.</span>
              <button className="font-semibold text-accent underline" onClick={undoRemove}>Undo</button>
            </div>
          )}

          {groups.length === 0 && <p className="text-muted">No time logged for this day yet.</p>}
          {groups.map(({ project, rows }) => (
            <section key={project?.id ?? "none"} className="card !pb-2">
              <div className="mb-2 flex items-baseline justify-between">
                <div>
                  <strong>{project?.name ?? "Unknown project"}</strong>
                  {project?.clients && <span className="text-[13px] text-muted"> · {project.clients.name}</span>}
                </div>
                <strong className="font-mono">{fmtMinutes(sum(rows))}</strong>
              </div>
              {rows.map((e) => (
                <EntryRow key={e.id} entry={e} people={people} onPatch={(p) => patchEntry(e.id, p)} onRemove={() => removeEntry(e)}
                  onResume={timer ? undefined : () => startTimer({ project_id: e.project_id, activity: e.activity, description: e.description, billable: e.billable })}
                  onBadTime={() => setError("Enter time as h:mm, for example 1:30.")} />
              ))}
            </section>
          ))}
          <section className="card flex justify-between">
            <strong>Day total</strong>
            <strong className="font-mono">{fmtMinutes(sum(dayEntries))}</strong>
          </section>
        </>
      )}

      {view === "week" && (
        <section className="card overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="px-2 py-2 font-semibold">Project</th>
                {weekDays.map((d, i) => <th key={d} className="px-2 py-2 text-right font-semibold">{DAY_NAMES[i]} {fromIso(d).getDate()}</th>)}
                <th className="px-2 py-2 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody>
              {[...new Set(weekEntries.map((e) => e.project_id))].map((pid) => {
                const rows = weekEntries.filter((e) => e.project_id === pid);
                return (
                  <tr key={pid} className="border-t border-line">
                    <td className="px-2 py-2.5 font-semibold">{projectById.get(pid)?.name ?? "Unknown"}</td>
                    {weekDays.map((d) => {
                      const mins = sum(rows.filter((e) => e.entry_date === d));
                      return <td key={d} className="px-2 py-2.5 text-right font-mono">{mins ? fmtMinutes(mins) : ""}</td>;
                    })}
                    <td className="px-2 py-2.5 text-right font-mono font-semibold">{fmtMinutes(sum(rows))}</td>
                  </tr>
                );
              })}
              <tr className="border-t border-line font-semibold">
                <td className="px-2 py-2.5">Total</td>
                {weekDays.map((d) => <td key={d} className="px-2 py-2.5 text-right font-mono">{fmtMinutes(sum(weekEntries.filter((e) => e.entry_date === d)))}</td>)}
                <td className="px-2 py-2.5 text-right font-mono">{fmtMinutes(sum(weekEntries))}</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted">Click a day above to edit its entries.</p>
        </section>
      )}

      {view === "projects" && (
        <>
          <section className="card">
            <h2 className="mb-3 text-[15px] font-semibold">Project burn-down, {monthLabel}</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {projects.filter((p) => p.monthly_hours && (p.status === "active" || monthEntries.some((e) => e.project_id === p.id))).map((p) => {
                const cap = Math.round((p.monthly_hours ?? 0) * 60);
                const used = sum(monthEntries.filter((e) => e.project_id === p.id && e.billable));
                const pct = cap ? Math.round((used / cap) * 100) : 0;
                const over = used - cap;
                return (
                  <div key={p.id} className="rounded-lg border border-line p-3.5">
                    <div className="flex items-baseline justify-between">
                      <strong>{p.name}</strong>
                      <span className="text-xs text-muted">{p.clients?.name}</span>
                    </div>
                    <div className="my-2.5 flex gap-7">
                      <Stat label="Retainer" value={fmtMinutes(cap)} />
                      <Stat label="Used" value={fmtMinutes(used)} />
                      <Stat label="Left" value={fmtMinutes(cap - used)} bad={over > 0} />
                    </div>
                    <div className="h-2 overflow-hidden rounded bg-[#ECEEF0]">
                      <div className={`h-2 ${pct > 100 ? "bg-bad" : pct >= 80 ? "bg-[#B7791F]" : "bg-good"}`} style={{ width: `${Math.min(pct, 100)}%` }} />
                    </div>
                    <div className="mt-1.5 text-xs text-muted">
                      {pct}% used
                      {over > 0 && p.overage_rate ? ` · over by ${fmtMinutes(over)}, ${money((over / 60) * p.overage_rate)} at ${money(p.overage_rate)}/hr` : ""}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
          <section className="card overflow-x-auto">
            <h2 className="mb-2 text-[15px] font-semibold">Projects</h2>
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-xs text-muted">
                  {["Project", "Client", "Hours / month", "Monthly fee", "Overage rate", "Status", "Inactive after"].map((h) => <th key={h} className="px-2 py-2 font-semibold">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr key={p.id} className="border-t border-line">
                    <td className="px-2 py-2 font-semibold">{p.name}</td>
                    <td className="px-2 py-2">{p.clients?.name}</td>
                    {(["monthly_hours", "monthly_fee", "overage_rate"] as const).map((k) => (
                      <td key={k} className="px-2 py-2">
                        <NumberCell label={`${p.name} ${k.replace("_", " ")}`} value={p[k]} onSave={(v) => patchProject(p.id, { [k]: v })} />
                      </td>
                    ))}
                    <td className="px-2 py-2">
                      <select aria-label={`${p.name} status`} className="field" value={p.status} onChange={(e) => patchProject(p.id, { status: e.target.value as Project["status"] })}>
                        <option value="active">Active</option>
                        <option value="paused">Paused</option>
                        <option value="complete">Complete</option>
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <input aria-label={`${p.name} inactive after`} type="date" className="field" value={p.inactive_after ?? ""} onChange={(e) => patchProject(p.id, { inactive_after: e.target.value || null })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <div>
      <div className="text-[11px] font-semibold text-muted">{label}</div>
      <div className={`font-mono text-lg font-bold ${bad ? "text-bad" : ""}`}>{value}</div>
    </div>
  );
}

function NumberCell({ label, value, onSave }: { label: string; value: number | null; onSave: (v: number | null) => void }) {
  return (
    <input
      aria-label={label}
      className="field w-24 text-right"
      inputMode="decimal"
      defaultValue={value ?? ""}
      key={value ?? "empty"}
      onBlur={(e) => {
        const raw = e.target.value.trim();
        const v = raw === "" ? null : Number(raw);
        if (v !== null && !Number.isFinite(v)) return void (e.target.value = String(value ?? ""));
        if (v !== value) onSave(v);
      }}
    />
  );
}

function EntryRow({ entry, people, onPatch, onRemove, onResume, onBadTime }: {
  entry: Entry;
  people: Person[];
  onPatch: (p: Partial<Entry>) => void;
  onRemove: () => void;
  onResume?: () => void;
  onBadTime: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-[#ECEEF0] py-2">
      <select aria-label="Person" className="field" value={entry.person_id} onChange={(e) => onPatch({ person_id: e.target.value })}>
        {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <select aria-label="Activity" className="field" value={entry.activity} onChange={(e) => onPatch({ activity: e.target.value })}>
        {ACTIVITIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <input aria-label="Description" className="field min-w-40 flex-1" defaultValue={entry.description} onBlur={(e) => e.target.value !== entry.description && onPatch({ description: e.target.value })} />
      <input
        aria-label="Time, h:mm"
        className="field w-16 text-right font-mono"
        defaultValue={fmtMinutes(entry.minutes)}
        key={entry.minutes}
        onBlur={(e) => {
          const m = parseDuration(e.target.value);
          if (m === null) {
            e.target.value = fmtMinutes(entry.minutes);
            return onBadTime();
          }
          if (m !== entry.minutes) onPatch({ minutes: m });
        }}
      />
      <input aria-label="Billable" type="checkbox" checked={entry.billable} onChange={(e) => onPatch({ billable: e.target.checked })} />
      <button aria-label="Resume timer for this entry" className="btn !px-2.5" disabled={!onResume} onClick={onResume}>▶</button>
      <button aria-label="Remove entry" className="btn !px-2.5" onClick={onRemove}>✕</button>
    </div>
  );
}
