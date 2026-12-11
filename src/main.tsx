import { createRoot } from 'react-dom/client';
import { Kernel } from './kernel/kernel';
import { Shell } from './shell/shell';
import { Desktop } from './shell/Desktop';
import './shell/shell.css';

const page = document.getElementById('page');
if (!page) throw new Error('#page is missing');

const kernel = new Kernel();
const shell = new Shell(kernel);

// Deliberately no StrictMode: its double mount would tear down and recreate the
// window iframes, which reloads every container and loses the process (spec-ui 5.2).
// A debug handle for the console and for the browser acceptance runs.
(globalThis as unknown as { __jsaKernel?: unknown }).__jsaKernel = kernel;

createRoot(page).render(<Desktop kernel={kernel} shell={shell} />);
