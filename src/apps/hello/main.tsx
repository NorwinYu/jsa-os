import { useState } from 'react';

// Placeholder app. Phase 1 replaces it with the syscall demo.
export function App() {
  const [count, setCount] = useState(0);
  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', padding: 16 }}>
      <h2>Hello</h2>
      <button onClick={() => setCount((n) => n + 1)}>clicked {count}</button>
    </div>
  );
}
