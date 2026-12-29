import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './i18n';
import App from './App';
import { APP_DISPLAY_NAME } from './lib/appName';
import './lib/todoFontPack';
import './index.css';

document.title = APP_DISPLAY_NAME;

const container = document.getElementById('root');
if (!container) throw new Error('#root element not found.');

createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
