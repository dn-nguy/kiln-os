-- Fields that exist in the Airtable base and need a home so nothing is lost in the move.
alter table public.clients
  add column sales_status text,
  add column referred_by text,
  add column signed_amount numeric(12,2),
  add column allocated_hours numeric(6,2),
  add column meeting_notes text;

alter table public.projects
  add column start_date date,
  add column end_date date,
  add column hourly_rate numeric(10,2),
  add column notes text;

alter table public.invoices
  add column service_period text;

alter table public.contractor_bills
  add column service_period text,
  add column due_date date,
  add column hours numeric(6,2),
  add column invoice_url text,
  add column notes text;
