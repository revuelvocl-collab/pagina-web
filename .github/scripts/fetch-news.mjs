import fs from 'node:fs';
import vm from 'node:vm';

const FALLBACK_IMAGES = {
  Nacional: 'assets/images/hero-city.jpg',
  Economía: 'assets/images/economy-andes.jpg',
  Tecnología: 'assets/images/tech-lab.jpg',
  Ciencia: 'assets/images/science-atacama.jpg',
  Cultura: 'assets/images/culture-museum.jpg',
  Deportes: 'assets/images/sports-stadium.jpg'
};

function decodeEntities(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function stripHtml(str = '') {
  return decodeEntities(str)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(re);
  return m ? m[1].trim() : '';
}

function extractImage(block, rawDesc) {
  const mediaMatch = block.match(/<(?:media:content|media:thumbnail|enclosure)[^>]+url=["']([^"']+)["']/i);
  if (mediaMatch && mediaMatch[1].startsWith('http')) {
    return mediaMatch[1];
  }
  const imgMatch = decodeEntities(rawDesc).match(/<img[^>]+src=["']([^"']+)["']/i);
  if (imgMatch && imgMatch[1].startsWith('http')) {
    return imgMatch[1];
  }
  return '';
}

function classifyCategory(title, summary, defaultCat) {
  const text = `${title} ${summary}`.toLowerCase();
  if (/(fútbol|futbol|gol|selección|torneo|campeonato|tenis|nba|estadio|deporte|colo colo|universidad de chile|católica)/.test(text)) {
    return 'Deportes';
  }
  if (/(dólar|ipc|inflación|economía|banco central|bolsa|mercado|peso chileno|inversión|exportación|empresa|precio|sueldo)/.test(text)) {
    return 'Economía';
  }
  if (/(inteligencia artificial|tecnología|software|app|apple|google|microsoft|ciberseguridad|robot|celular|internet|startup)/.test(text)) {
    return 'Tecnología';
  }
  if (/(nasa|astronomía|ciencia|estudio científico|planeta|espacio|telescopio|vacuna|investigadores|física|biología)/.test(text)) {
    return 'Ciencia';
  }
  if (/(museo|cine|película|teatro|festival|música|libro|cultura|arte|concierto|exposición)/.test(text)) {
    return 'Cultura';
  }
  return defaultCat || 'Nacional';
}

function parseRssItems(xml, feed) {
  const items = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];

  for (const block of itemMatches.slice(0, feed.limit || 8)) {
    const rawTitle = extractTag(block, 'title');
    const title = stripHtml(rawTitle);
    if (!title) continue;

    let link = stripHtml(extractTag(block, 'link'));
    if (!link) {
      const atomLink = block.match(/<link[^>]+href=["']([^"']+)["']/i);
      if (atomLink) link = atomLink[1];
    }

    const rawDesc = extractTag(block, 'description') || extractTag(block, 'summary') || extractTag(block, 'content:encoded') || '';
    let summary = stripHtml(rawDesc);
    if (summary.length > 240) {
      summary = `${summary.slice(0, 237).trim()}...`;
    }
    if (!summary) {
      summary = `Cobertura informativa publicada originalmente por ${feed.name}.`;
    }

    const pubDateRaw = stripHtml(extractTag(block, 'pubDate') || extractTag(block, 'published') || extractTag(block, 'updated'));
    const parsedDate = pubDateRaw ? new Date(pubDateRaw) : new Date();
    const isoDate = Number.isNaN(parsedDate.getTime()) ? new Date().toISOString() : parsedDate.toISOString();

    const category = classifyCategory(title, summary, feed.category);
    const extractedImg = extractImage(block, rawDesc);
    const image = extractedImg || FALLBACK_IMAGES[category] || FALLBACK_IMAGES.Nacional;

    items.push({
      id: `rss-${Buffer.from(link || title).toString('base64url').slice(0, 14)}`,
      title,
      summary,
      category,
      author: feed.name,
      date: isoDate,
      readTime: '2 min de lectura',
      views: Math.floor(Math.random() * 900) + 120,
      featured: false,
      image,
      imageCaption: `Fuente: ${feed.name}`,
      sourceUrl: link,
      tags: [category, feed.name],
      content: [
        summary,
        `Nota recopilada automáticamente desde ${feed.name}. Para leer el reportaje completo y ver material adicional, utiliza el enlace a la fuente original al final de este artículo.`
      ]
    });
  }
  return items;
}

async function fetchDirectLink(url) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; REVUELVO-Bot/1.0)' },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return null;
    const html = await res.text();
    const getMeta = (prop) => {
      const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i'))
        || html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, 'i'));
      return m ? decodeEntities(m[1]).trim() : '';
    };
    const title = getMeta('og:title') || stripHtml(extractTag(html, 'title'));
    if (!title) return null;
    const summary = getMeta('og:description') || getMeta('description') || 'Noticia agregada automáticamente desde enlace externo.';
    const image = getMeta('og:image') || FALLBACK_IMAGES.Nacional;
    const host = new URL(url).hostname.replace(/^www\./, '');
    const category = classifyCategory(title, summary, 'Nacional');

    return {
      id: `url-${Buffer.from(url).toString('base64url').slice(0, 14)}`,
      title,
      summary: summary.slice(0, 240),
      category,
      author: host,
      date: new Date().toISOString(),
      readTime: '2 min de lectura',
      views: 150,
      featured: false,
      image,
      imageCaption: `Fuente: ${host}`,
      sourceUrl: url,
      tags: [category, host],
      content: [
        summary,
        `Artículo enlazado desde ${host}. Haz clic en el botón inferior para leer la nota completa en el portal original.`
      ]
    };
  } catch (err) {
    console.warn(`No se pudo leer enlace ${url}: ${err.message}`);
    return null;
  }
}

async function main() {
  const config = JSON.parse(fs.readFileSync('fuentes.json', 'utf8'));
  const maxArticles = config.maxArticles || 36;
  const extraLinksRaw = process.env.EXTRA_URLS || '';
  const extraLinks = extraLinksRaw.split(/[\n,]+/).map((s) => s.trim()).filter((s) => s.startsWith('http'));

  const fetched = [];

  // 1. Descargar todos los feeds RSS en paralelo
  await Promise.all((config.feeds || []).map(async (feed) => {
    try {
      const res = await fetch(feed.url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; REVUELVO-Bot/1.0)' },
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) {
        console.warn(`Feed ${feed.name} respondió HTTP ${res.status}`);
        return;
      }
      const xml = await res.text();
      const items = parseRssItems(xml, feed);
      console.log(`✓ ${feed.name}: ${items.length} noticias obtenidas`);
      fetched.push(...items);
    } catch (err) {
      console.warn(`✗ Error en feed ${feed.name}: ${err.message}`);
    }
  }));

  // 2. Descargar enlaces directos opcionales
  const allDirectLinks = [...(config.enlaces || []), ...extraLinks];
  for (const url of allDirectLinks) {
    const item = await fetchDirectLink(url);
    if (item) fetched.push(item);
  }

  // Cargar existentes para preservar vistas/historial reciente si faltara algún feed
  let existing = [];
  try {
    const sandbox = { window: {} };
    vm.runInNewContext(fs.readFileSync('data.js', 'utf8'), sandbox);
    if (Array.isArray(sandbox.window.INITIAL_ARTICLES)) {
      existing = sandbox.window.INITIAL_ARTICLES;
    }
  } catch {
    existing = [];
  }

  if (fetched.length === 0) {
    console.log('No se obtuvieron noticias nuevas; se mantiene data.js actual.');
    return;
  }

  // Combinar y deduplicar por sourceUrl o título normalizado
  const seen = new Set();
  const merged = [];
  for (const art of [...fetched, ...existing]) {
    const key = (art.sourceUrl || art.title).toLowerCase().trim();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push({ ...art, featured: false });
  }

  merged.sort((a, b) => new Date(b.date) - new Date(a.date));
  const finalArticles = merged.slice(0, maxArticles);

  // Destacar el primer artículo que tenga foto real (o el primero)
  const heroIdx = finalArticles.findIndex((a) => a.image && a.image.startsWith('http'));
  finalArticles[heroIdx >= 0 ? heroIdx : 0].featured = true;

  const output = `/* ==========================================================================
   Base de datos de noticias (Actualizada automáticamente) — REVUELVO
   ========================================================================== */

window.INITIAL_ARTICLES = ${JSON.stringify(finalArticles, null, 2)};
`;

  fs.writeFileSync('data.js', output, 'utf8');
  console.log(`✅ data.js actualizado con ${finalArticles.length} noticias.`);
}

main();
