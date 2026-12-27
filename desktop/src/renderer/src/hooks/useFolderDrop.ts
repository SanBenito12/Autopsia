import { useEffect, useState } from 'react';
import { api } from '../platform/api';

/** Arrastrar una carpeta a la ventana. Devuelve si ahora mismo hay algo encima. */
export function useFolderDrop(onDrop: (folder: string) => void): boolean {
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    // dragenter y dragleave también saltan al pasar entre elementos hijos
    let depth = 0;
    const move = (step: number) => {
      depth = Math.max(0, depth + step);
      setDragging(depth > 0);
    };
    const enter = (e: DragEvent) => { e.preventDefault(); move(1); };
    const leave = () => move(-1);
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      move(-depth);
      const file = e.dataTransfer?.files[0];
      if (file) onDrop(api.pathForFile(file));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, [onDrop]);

  return dragging;
}
