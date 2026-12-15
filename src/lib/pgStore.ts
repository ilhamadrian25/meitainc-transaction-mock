import { Pool } from "pg";

/**
 * Self-hosted backend for `mock_rules`: plain Postgres via DATABASE_URL.
 * Used instead of Supabase when DATABASE_URL is set (e.g. the Payterra dev
 * server). The table is created on first use, without the Supabase RLS bits.
 */
let pool: Pool | null = null;
let ready: Promise<void> | null = null;

export function pgEnabled(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

function getPool(): Pool {
  if (!pool) pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
  return pool;
}

async function ensureSchema(): Promise<void> {
  if (!ready) {
    ready = getPool()
      .query(
        `create table if not exists mock_rules (
           id          text primary key,
           source      text not null default 'default',
           description text,
           enabled     boolean not null default true,
           priority    integer not null default 0,
           request     jsonb not null,
           response    jsonb not null default '{}'::jsonb,
           sequence    jsonb,
           updated_at  timestamptz not null default now()
         );
         create index if not exists mock_rules_source_idx on mock_rules (source);`,
      )
      .then(() => undefined)
      .catch((err) => {
        ready = null;
        throw err;
      });
  }
  return ready;
}

export interface PgRuleRow {
  id: string;
  source: string;
  description: string | null;
  enabled: boolean;
  priority: number;
  request: unknown;
  response: unknown;
  sequence: unknown;
}

export async function pgSelectRules(): Promise<PgRuleRow[]> {
  await ensureSchema();
  const { rows } = await getPool().query<PgRuleRow>(
    "select id, source, description, enabled, priority, request, response, sequence from mock_rules order by id asc",
  );
  return rows;
}

export async function pgUpsertRule(row: PgRuleRow): Promise<void> {
  await ensureSchema();
  await getPool().query(
    `insert into mock_rules (id, source, description, enabled, priority, request, response, sequence, updated_at)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, now())
     on conflict (id) do update set
       source = excluded.source, description = excluded.description, enabled = excluded.enabled,
       priority = excluded.priority, request = excluded.request, response = excluded.response,
       sequence = excluded.sequence, updated_at = now()`,
    [
      row.id,
      row.source,
      row.description,
      row.enabled,
      row.priority,
      JSON.stringify(row.request ?? {}),
      JSON.stringify(row.response ?? {}),
      row.sequence == null ? null : JSON.stringify(row.sequence),
    ],
  );
}

export async function pgDeleteRule(id: string): Promise<number> {
  await ensureSchema();
  const res = await getPool().query("delete from mock_rules where id = $1", [id]);
  return res.rowCount ?? 0;
}
