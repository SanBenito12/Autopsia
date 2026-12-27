// Run from the root of either revision with node --import tsx tests/precision-matrix.cjs.
const { Project } = require('ts-morph');
const { collectCodeFacts } = require('../src/infrastructure/quality.ts');
const cases = [
  [
    'timer-leak',
    'useEffect(()=>{ const id=setInterval(tick, 50); return ()=>clearInterval(id); },[]);',
    'useEffect(()=>{ const id=setInterval(tick, 50); return ()=>clearInterval(other); },[]);',
  ],
  [
    'timer-leak',
    'function custom(setInterval: Function){setInterval(tick,50)}',
    'useEffect(()=>{setInterval(tick,50); /*clearInterval(id)*/},[]);',
  ],
  [
    'endless-effect',
    'useEffect(()=>{ setLocale("es"); });',
    'function useA(){const [n, change] = useState(0); useEffect(()=>change(n+1));}',
  ],
  [
    'heavy-render-compute',
    'const V=()=> <button onClick={()=>rows.filter(ok).map(save)} />;',
    'const V=()=> <div>{rows.filter(ok).map(render)}</div>;',
  ],
  [
    'scrollview-map',
    'const V=()=> <ScrollView>{()=>rows.map(row=><Item key={row.id}/>)}</ScrollView>;',
    'const V=()=> <ScrollView>{rows.map(row=><Item key={row.id}/>)}</ScrollView>;',
  ],
  ['animated-js-driver', 'Animated.timing(v,{...opts});', 'Animated.timing(v,{});'],
  [
    'animation-leak',
    'useEffect(()=>{const a=Animated.loop(v);},[]);',
    'useEffect(()=>{const a=Animated.loop(v);a.start();return ()=>other.stop()},[]);',
  ],
  [
    'listener-leak',
    'useEffect(()=>bus.subscribe(run),[]);',
    'useEffect(()=>{window.addEventListener("resize",run);return ()=>window.removeEventListener("scroll",run)},[])',
  ],
  [
    'flatlist-key',
    'const V=()=> <FlatList data={rows} renderItem={render}/>;',
    'const V=()=> <FlatList data={rows} renderItem={render}/>;',
    'web',
  ],
];

function probe(kind, code, platform) {
  const project = new Project({ useInMemoryFileSystem: true, compilerOptions: { noLib: true } });
  const source = project.createSourceFile('Screen.tsx', code);
  return collectCodeFacts(source, {}, { react: true, platform }).some((f) => f.kind === kind);
}

const rows = cases.map(([kind, safe, risk, platform = 'react-native']) => ({
  kind,
  falsePositive: probe(kind, safe, platform),
  detected: probe(kind, risk, 'react-native'),
}));
console.table(rows);
console.log({
  pairs: rows.length,
  falsePositives: rows.filter((r) => r.falsePositive).length,
  detected: rows.filter((r) => r.detected).length,
});
