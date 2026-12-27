// En un teléfono, process.env no existe y localhost es el propio teléfono
const BASE = process.env.API_URL ?? 'http://localhost:3000';
export async function getOrders(): Promise<{ id: string; total: number }[]> {
  const res = await fetch(`${BASE}/api/order`);
  return res.json();
}
