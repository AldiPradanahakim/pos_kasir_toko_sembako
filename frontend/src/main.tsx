import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { bootstrapLokal } from './bootstrap';
import './index.css';
import { useAuth } from './store';
import { pasangKeyboard } from './lib/keyboard';

async function mulai() {
  pasangKeyboard();
  try {
    await bootstrapLokal();
  } catch (err) {
    console.error('[bootstrap] gagal menyiapkan database lokal:', err);
  }
  await useAuth.getState().muatUlangUser();

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </React.StrictMode>,
  );
}

void mulai();
