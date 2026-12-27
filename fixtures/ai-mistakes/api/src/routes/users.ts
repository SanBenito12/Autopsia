import { Hono } from 'hono';
import { audit, findUser } from '../db/client';
export const users = new Hono();
users.get('/:id', async (c) => {
  audit('user.read');
  return c.json(await findUser(c.req.param('id')));
});
users.get('/me', async (c) => {
  const user = findUser('me');
  return c.json(user);
});
