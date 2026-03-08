import pg from 'pg';
const { Pool } = pg;

let pool: pg.Pool;

export function getCalendarPool(): pg.Pool {
  if (!pool) {
    const connStr = process.env.CALENDAR_DATABASE_URL;
    if (!connStr) throw new Error('CALENDAR_DATABASE_URL é obrigatório');

    const match = connStr.match(/^postgresql:\/\/([^:]+):(.+)@([^:]+):(\d+)\/(.+)$/);
    if (!match) throw new Error('CALENDAR_DATABASE_URL formato inválido');

    pool = new Pool({
      user: match[1],
      password: match[2],
      host: match[3],
      port: parseInt(match[4]),
      database: match[5],
      ssl: { rejectUnauthorized: false },
    });
  }
  return pool;
}

export async function calendarQuery<T = Record<string, unknown>>(
  sql: string,
  params?: unknown[]
): Promise<T[]> {
  const client = getCalendarPool();
  const result = await client.query(sql, params);
  return result.rows as T[];
}
