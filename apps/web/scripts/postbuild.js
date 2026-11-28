import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const distDir = path.resolve(__dirname, '../dist');
const indexPath = path.join(distDir, 'index.html');

if (!fs.existsSync(indexPath)) {
  console.error('Error: dist/index.html no existe para postbuild.');
  process.exit(1);
}

const htmlContent = fs.readFileSync(indexPath, 'utf-8');

// Rutas SPA que se deben generar como archivos index.html estáticos para evitar 404 en Vercel
const spaRoutes = [
  'panel',
  'panel/mesa',
  'panel/movimientos',
  'panel/perfil',
  'registro',
  'ingresar',
  'admin',
];

for (const route of spaRoutes) {
  const targetDir = path.join(distDir, route);
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(path.join(targetDir, 'index.html'), htmlContent, 'utf-8');
}

// Fallbacks universales de Vercel y hosts estáticos para SPAs
fs.writeFileSync(path.join(distDir, '404.html'), htmlContent, 'utf-8');
fs.writeFileSync(path.join(distDir, '200.html'), htmlContent, 'utf-8');

console.log('✓ SPA static routes & 404 fallback generated successfully for Vercel:');
console.log('  -', spaRoutes.join(', '));
console.log('  - 404.html & 200.html fallbacks');
