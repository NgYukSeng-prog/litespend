import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');
const indexPath = path.join(distDir, 'index.html');
if (!fs.existsSync(indexPath)) {
  process.exit(0);
}

const baseUrl = (process.env.EXPO_PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
let html = fs.readFileSync(indexPath, 'utf8');

// Ensure steady viewport with no zoom + viewport-fit=cover
html = html.replace(
  /<meta\s+name="viewport"\s+content="[^"]*"\s*\/?>/i,
  '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, shrink-to-fit=no, viewport-fit=cover" />'
);

// Remove any existing apple-touch-icon or manifest links
html = html
  .replace(/<link[^>]*rel=["']apple-touch-icon["'][^>]*\/?>/gi, '')
  .replace(/<link[^>]*rel=["']manifest["'][^>]*\/?>/gi, '');

const pwaTags = [
  `<link rel="manifest" href="${baseUrl}/manifest.json" />`,
  '<meta name="apple-mobile-web-app-capable" content="yes" />',
  '<meta name="apple-mobile-web-app-status-bar-style" content="default" />',
  '<meta name="apple-mobile-web-app-title" content="LiteSpend" />',
  '<meta name="theme-color" content="#FAF6F2" />',
  `<link rel="apple-touch-icon" sizes="180x180" href="${baseUrl}/apple-touch-icon.png?v=3" />`,
  '<style>html, body { background-color: #FAF6F2; touch-action: manipulation; overscroll-behavior-y: none; } input, textarea, select { font-size: 16px !important; }</style>',
].join('\n    ');

html = html.replace('</head>', `    ${pwaTags}\n  </head>`);
fs.writeFileSync(indexPath, html, 'utf8');
