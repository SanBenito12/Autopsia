import React, { useEffect, useState } from 'react';
export function Search({ query }: { query: string }) {
  const [items, setItems] = useState<{ id: string; html: string }[]>([]);
  const [filters, setFilters] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setLoading(true);
    fetch(`/api/search?q=${query}`).then((r) => r.json()).then((d) => { setItems(d); setLoading(false); });
  }, [query]);
  useEffect(() => { setFilters([...filters, query]); });
  return (
    <section>
      {loading && <p>Cargando</p>}
      {items.map((i) => <div dangerouslySetInnerHTML={{ __html: i.html }} />)}
      <button>Guardar</button>
    </section>
  );
}
