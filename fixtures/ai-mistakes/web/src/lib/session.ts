export async function login(email: string, password: string): Promise<void> {
  const res = await fetch('/api/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  const data = await res.json();
  localStorage.setItem('token', data.token);
}
export const stripeKey = process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY;
