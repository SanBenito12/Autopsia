/** Papel arquitectónico que sugiere el nombre de una capa. */
export type Role = 'presentation' | 'domain' | 'data' | 'composition';

const ROLES: [Role, RegExp][] = [
  ['presentation', /^(presentation|ui|screens?|pages?|views?|components)$/i],
  ['domain', /^(domain|core|entities|model|business)$/i],
  ['data', /^(data|infrastructure|infra|api|services|repositories|network|persistence)$/i],
  ['composition', /^(composition|app|di|main|bootstrap|root)$/i],
];

export const roleOf = (name: string): Role | undefined => ROLES.find(([, re]) => re.test(name))?.[0];
