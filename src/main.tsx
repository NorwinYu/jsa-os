import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// Placeholder entry point. Phase 1 replaces this with the kernel boot.
const page = document.getElementById('page');
if (!page) throw new Error('#page is missing');

createRoot(page).render(
  <StrictMode>
    <div style={{ fontFamily: 'system-ui, sans-serif', padding: 24 }}>
      <h1>JS Anything</h1>
      <p>工程骨架已就绪。</p>
    </div>
  </StrictMode>,
);
