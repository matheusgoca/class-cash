import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import { initConsoleCapture } from './lib/consoleCapture'
import { applyHostRobotsMeta } from './lib/seo'

initConsoleCapture();
// App (app.classcash.com.br e o host antigo da Vercel): meta robots noindex, junto do X-Robots-Tag do vercel.json.
applyHostRobotsMeta(document, window.location.hostname);

createRoot(document.getElementById("root")!).render(<App />);
