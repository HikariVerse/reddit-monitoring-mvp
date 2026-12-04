import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installLabFetchInterceptor } from './adapters/mockFetch';
import './styles/lab.css';
import { App } from './App';

installLabFetchInterceptor();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
