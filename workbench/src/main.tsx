import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { WorkbenchProvider } from './state';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('找不到 #root 容器');

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <WorkbenchProvider>
      <App />
    </WorkbenchProvider>
  </React.StrictMode>
);
