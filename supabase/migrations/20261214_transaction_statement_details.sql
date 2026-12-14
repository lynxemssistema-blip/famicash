-- FamiCash: Detalhes ricos extraídos de extratos bancários (destinatário, CPF/CNPJ, banco contraparte, meio e complemento)
alter table public.transactions
  add column if not exists counterparty_name text;

alter table public.transactions
  add column if not exists counterparty_document text;

alter table public.transactions
  add column if not exists counterparty_bank text;

alter table public.transactions
  add column if not exists payment_method text;

alter table public.transactions
  add column if not exists statement_details text;

create index if not exists idx_transactions_counterparty_name
  on public.transactions (counterparty_name)
  where counterparty_name is not null;
