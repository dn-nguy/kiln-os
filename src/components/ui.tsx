"use client";

import { parseAmount } from "@/lib/format";

type CellProps = {
  value: string | null;
  onSave: (v: string | null) => void;
  label: string;
  type?: "text" | "date" | "url" | "email";
  placeholder?: string;
  className?: string;
};

/** A table cell that is always editable. Saves on blur or Enter, Escape puts the old value back. */
export function Cell({ value, onSave, label, type = "text", placeholder, className = "" }: CellProps) {
  const shown = value ?? "";
  return (
    <input
      key={shown}
      aria-label={label}
      type={type}
      defaultValue={shown}
      placeholder={placeholder}
      className={`cell ${className}`}
      onBlur={(e) => {
        const v = e.target.value.trim();
        if (v !== shown) onSave(v === "" ? null : v);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.currentTarget.value = shown;
          e.currentTarget.blur();
        }
      }}
    />
  );
}

export function NumCell({
  value,
  onSave,
  label,
  decimals = 2,
  className = "",
  placeholder,
}: {
  value: number | null;
  onSave: (v: number | null) => void;
  label: string;
  decimals?: number;
  className?: string;
  placeholder?: string;
}) {
  const shown = value == null ? "" : value.toFixed(decimals);
  return (
    <input
      key={shown}
      aria-label={label}
      inputMode="decimal"
      defaultValue={shown}
      placeholder={placeholder}
      className={`cell text-right font-mono ${className}`}
      onBlur={(e) => {
        const n = parseAmount(e.target.value);
        if (Number.isNaN(n)) e.target.value = shown;
        else if (n !== value) onSave(n);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.currentTarget.value = shown;
          e.currentTarget.blur();
        }
      }}
    />
  );
}

export function AreaCell({ value, onSave, label, rows = 4 }: { value: string | null; onSave: (v: string | null) => void; label: string; rows?: number }) {
  const shown = value ?? "";
  return (
    <label className="block text-xs text-muted">
      {label}
      <textarea
        key={shown}
        defaultValue={shown}
        rows={rows}
        className="field mt-1 block w-full text-ink"
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v !== shown.trim()) onSave(v === "" ? null : v);
        }}
      />
    </label>
  );
}

/** A labelled field for the detail panel under a row. */
export function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 text-xs text-muted">
      {label}
      <div className="mt-1 rounded-md border border-line bg-white text-[13px] text-ink">{children}</div>
    </div>
  );
}

export function ErrorBanner({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p role="alert" className="rounded-md border border-bad bg-[#FDECEA] px-3 py-2 text-[13px] text-bad">
      {text}
    </p>
  );
}

export function UndoBanner({ text, onUndo }: { text: string; onUndo: () => void }) {
  return (
    <div className="flex items-center justify-between rounded-md bg-panel px-3 py-2 text-[13px]">
      <span>{text}</span>
      <button className="font-semibold text-accent underline" onClick={onUndo}>
        Undo
      </button>
    </div>
  );
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  return (
    <div className="card min-w-32 flex-1 !py-3">
      <div className="text-xs text-muted">{label}</div>
      <div className={`mt-1 font-mono text-xl font-bold ${tone === "good" ? "text-good" : tone === "bad" ? "text-bad" : ""}`}>{value}</div>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex overflow-hidden rounded-md border border-line">
      {options.map(([v, text]) => (
        <button key={v} onClick={() => onChange(v)} aria-pressed={value === v} className={`px-4 py-2 text-[13px] ${value === v ? "bg-ink font-semibold text-white" : "bg-white"}`}>
          {text}
        </button>
      ))}
    </div>
  );
}
