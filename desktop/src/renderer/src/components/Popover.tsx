import { useEffect, useRef, useState, type ReactNode } from 'react';

interface Props {
  label: string;
  className?: string;
  /** Lo que se ve en el botón */
  trigger: ReactNode;
  children: (close: () => void) => ReactNode;
}

/** Panel que se abre bajo su botón. Se cierra con Escape, al salir o al hacer clic fuera, y devuelve el foco. */
export function Popover({ label, className = 'btn', trigger, children }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    setIsOpen(false);
    button.current?.focus();
  };

  useEffect(() => {
    if (!isOpen) return;
    const onPointer = (event: PointerEvent) => {
      if (!holder.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [isOpen]);

  return (
    <div
      ref={holder} className="popover-holder"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !isOpen) return;
        event.stopPropagation();
        close();
      }}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setIsOpen(false);
      }}
    >
      <button ref={button} className={className} aria-label={label} title={label} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>{trigger}</button>
      {isOpen && <div className="popover">{children(close)}</div>}
    </div>
  );
}
