import fs from 'node:fs';
import vm from 'node:vm';

const issueBody = process.env.ISSUE_BODY || '';
const issueAuthor = process.env.ISSUE_USER || 'redaccion';
const repoOwner = process.env.REPO_OWNER || '';

// Seguridad básica: solo el dueño del repo o colaboradores autorizados pueden publicar vía Issue
if (repoOwner && issueAuthor.toLowerCase() !== repoOwner.toLowerCase()) {
  console.log(`Usuario @${issueAuthor} no coincide con ${repoOwner}; se omite publicación automática.`);
  process.exit(0);
}

function parseIssueForm(md) {
  const sections = {};
  const parts = md.split(/^###\s+/m).slice(1);
  for (const part of parts) {
    const newlineIdx = part.indexOf('\n');
    if (newlineIdx === -1) continue;
    const heading = part.slice(0, newlineIdx).trim();
    const value = part.slice(newlineIdx + 1).trim();
    sections[heading] = value === '_No response_' ? '' : value;
  }
  return sections;
}

const fields = parseIssueForm(issueBody);
const title = (fields['Titular'] || '').trim();
const category = (fields['Sección'] || 'Nacional').trim();
const author = (fields['Autor / Periodista'] || 'Redacción REVUELVO').trim();
const summary = (fields['Bajada / Resumen'] || '').trim();
const imageCustom = (fields['Imagen personalizada (opcional)'] || '').trim();
const imagePreset = (fields['Fotografía predefinida'] || 'assets/images/hero-city.jpg').trim();
const image = imageCustom || imagePreset;
const imageCaption = (fields['Pie de foto (opcional)'] || title).trim();
const tagsRaw = (fields['Etiquetas (separadas por coma)'] || category).trim();
const featured = (fields['¿Destacar en portada principal?'] || 'No').trim().toLowerCase().startsWith('s');
const rawContent = (fields['Cuerpo de la noticia'] || '').trim();

if (!title || !summary || !rawContent) {
  console.error('Faltan campos obligatorios (Titular, Bajada o Cuerpo).');
  process.exit(1);
}

const paragraphs = rawContent
  .split(/\n\s*\n/)
  .map((p) => p.trim())
  .filter(Boolean);

const words = rawContent.split(/\s+/).length;
const readMins = Math.max(1, Math.ceil(words / 180));
const tags = tagsRaw.split(',').map((t) => t.trim()).filter(Boolean);

// Cargar data.js actual de forma segura
const dataJsPath = 'data.js';
const dataJsContent = fs.readFileSync(dataJsPath, 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(dataJsContent, sandbox);

const articles = Array.isArray(sandbox.window.INITIAL_ARTICLES)
  ? sandbox.window.INITIAL_ARTICLES
  : [];

if (featured) {
  for (const a of articles) a.featured = false;
}

const newArticle = {
  id: `art-${Date.now()}`,
  title,
  summary,
  category,
  author,
  date: new Date().toISOString(),
  timeLabel: 'Recién publicado',
  readTime: `${readMins} min de lectura`,
  views: 1,
  featured,
  image,
  imageCaption,
  tags: tags.length > 0 ? tags : [category],
  content: paragraphs.length > 0 ? paragraphs : [rawContent]
};

articles.unshift(newArticle);

const output = `/* ==========================================================================
   Base de datos inicial de noticias — REVUELVO
   ========================================================================== */

window.INITIAL_ARTICLES = ${JSON.stringify(articles, null, 2)};
`;

fs.writeFileSync(dataJsPath, output, 'utf8');
console.log(`Artículo "${title}" agregado correctamente a data.js.`);
