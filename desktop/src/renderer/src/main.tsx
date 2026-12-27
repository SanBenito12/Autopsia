import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter-tight/index.css';
import './styles.css';
import { App } from './App';
import { api } from './platform/api';

document.documentElement.dataset.platform = api.platform;

createRoot(document.getElementById('root')!).render(<App />);
