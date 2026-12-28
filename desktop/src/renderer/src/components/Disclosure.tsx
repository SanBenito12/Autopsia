import type { ReactNode } from 'react';
import { Icon } from './Icon';

interface Props {
  title: string;
  /** Total a la derecha del título */
  count?: number;
  open?: boolean;
  id?: string;
  children: ReactNode;
}

/** Algo que solo se enseña si se pide. */
export const Disclosure = ({ title, count, open, id, children }: Props) => (
  <details className="disclosure" id={id} open={open}>
    <summary><Icon name="chevron" /><span>{title}</span>{count !== undefined && <span className="count">{count}</span>}</summary>
    <div className="disclosure-body">{children}</div>
  </details>
);
