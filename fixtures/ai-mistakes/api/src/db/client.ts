import { Pool } from 'pg';
export const pool = new Pool();
export async function findUser(id: string): Promise<{ id: string; email: string; password: string }> {
  const { rows } = await pool.query('select * from users where id = $1', [id]);
  return rows[0];
}
export async function searchOrders(q: string) {
  return pool.query(`select * from orders where name like '%${q}%'`);
}
export async function audit(event: string): Promise<void> { await pool.query('insert into audit values ($1)', [event]); }
