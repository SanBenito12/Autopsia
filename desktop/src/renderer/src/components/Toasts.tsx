import { useCallback, useEffect, useMemo, useState } from 'react';

export type ToastKind = 'ok' | 'err';
export interface ToastAction { label: string; run: () => void }
interface ToastMessage { id: number; text: string; kind: ToastKind; action?: ToastAction }
export type PushToast = (text: string, kind?: ToastKind, action?: ToastAction) => void;

const MAX_VISIBLE = 3;
const DURATION_MS = 3200;
const DURATION_WITH_ACTION_MS = 6000;
let nextId = 1;

export function useToasts() {
  const [items, setItems] = useState<ToastMessage[]>([]);
  const dismiss = useCallback((id: number) => setItems((list) => list.filter((x) => x.id !== id)), []);
  const push = useCallback<PushToast>((text, kind = 'ok', action) => {
    const toast = { id: nextId++, text, kind, action };
    setItems((list) => [...list.slice(1 - MAX_VISIBLE), toast]);
  }, []);
  return useMemo(() => ({ items, push, dismiss }), [items, push, dismiss]);
}

/** Cada aviso lleva su propio reloj, que se cancela si se cierra antes. */
function Toast({ toast, onDismiss }: { toast: ToastMessage; onDismiss: (id: number) => void }) {
  const { id, text, kind, action } = toast;
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(id), action ? DURATION_WITH_ACTION_MS : DURATION_MS);
    return () => clearTimeout(timer);
  }, [id, action, onDismiss]);
  return (
    <div className={`toast ${kind === 'err' ? 'err' : ''}`}>
      <span>{text}</span>
      {action && <button onClick={() => { action.run(); onDismiss(id); }}>{action.label}</button>}
    </div>
  );
}

export function Toasts({ items, onDismiss }: { items: ToastMessage[]; onDismiss: (id: number) => void }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((toast) => <Toast key={toast.id} toast={toast} onDismiss={onDismiss} />)}
    </div>
  );
}
