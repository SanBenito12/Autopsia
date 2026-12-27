import { Hono } from 'hono';
import { pool, searchOrders } from '../db/client';
export const orders = new Hono();
orders.get('/', async (c) => c.json((await searchOrders(c.req.query('q') ?? '')).rows));
orders.delete('/:id', async (c) => {
  await pool.query('delete from orders where id = $1', [c.req.param('id')]);
  return c.json({ ok: true });
});
orders.post('/', async (c) => {
  const body = await c.req.json();
  await pool.query('insert into orders (name, total) values ($1, $2)', [body.name, body.total]);
  return c.json({ ok: true }, 201);
});
