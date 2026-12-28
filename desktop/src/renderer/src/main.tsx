import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter-tight/index.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/branches.css';
import './styles/welcome.css';
import './styles/summary.css';
import './styles/findings.css';
import './styles/publish.css';
import './styles/map.css';
import './styles/tour.css';
import './styles/narrow.css';
import { App } from './App';
import { api } from './platform/api';

document.documentElement.dataset.platform = api.platform;

createRoot(document.getElementById('root')!).render(<App />);
