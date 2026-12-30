import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';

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

function extractImageFromRss(block, rawDesc) {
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

async function fetchOgImage(url) {
  if (!url || !url.startsWith('http') || url.includes('news.google.com')) {
    return '';
  }
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; REVUELVO-Bot/1.0)' },
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) return '';
    const html = await res.text();
    const og = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/i);
    if (og && og[1] && og[1].startsWith('http')) {
      return decodeEntities(og[1]).trim();
    }
  } catch {
    // Si falla el timeout o el sitio bloquea, devolvemos vacío en lugar de una foto falsa
  }
  return '';
}

function classifyCategory(title, summary, defaultCat, url = '') {
  const path = url.toLowerCase();
  const text = `${title} ${summary}`.toLowerCase();

  if (/\/(deportes|futbol|tenis|basquetbol)\b/.test(path)) return 'Deportes';
  if (/\/(mundo|internacional)\b/.test(path)) return 'Internacional';
  if (/\/(economia|negocios|bolsillo|finanzas)\b/.test(path)) return 'Economía';
  if (/\/(tecnologia|tecno)\b/.test(path)) return 'Tecnología';
  if (/\/(ciencia|astronomia)\b/.test(path)) return 'Ciencia';
  if (/\/(cultura|magazine|espectaculos|television|cine|musica|artes)\b/.test(path)) return 'Cultura';

  if (/(fútbol|futbol|gol|selección|torneo|campeonato|tenis|nba|estadio|deporte|colo colo|universidad de chile|católica|fichó|fichaje|dt |entrenador|anfp|copa libertadores)/.test(text)) {
    return 'Deportes';
  }
  if (/(dólar|ipc|inflación|economía|banco central|bolsa|mercado|peso chileno|inversión|exportación|empresa|precio|sueldo|pib|tasa de interés|imacec|hacienda|arancel)/.test(text)) {
    return 'Economía';
  }
  if (/(inteligencia artificial|tecnología|software|app|apple|google|microsoft|ciberseguridad|robot|celular|internet|startup|smartphone|chatgpt|openai)/.test(text)) {
    return 'Tecnología';
  }
  if (/(nasa|astronomía|ciencia|estudio científico|planeta|espacio|telescopio|vacuna|investigadores|física|biología|alma |observatorio)/.test(text)) {
    return 'Ciencia';
  }
  if (/(museo|cine|película|serie|televisión|television|netflix|teatro|festival|música|libro|cultura|arte|concierto|exposición|obra documental|actriz|actor|cantante)/.test(text)) {
    return 'Cultura';
  }
  if (/(trump|putin|biden|ucrania|rusia|gaza|israel|irán|iran|china|ee\.?uu\.?|estados unidos|europa|unión europea|onu|otan|milei|lula|maduro|venezuela|argentina|brasil|perú|méxico|españa|francia|alemania|reino unido|japón|corea|vaticano|papa |casa blanca|kremlin|cuba|siria|taiwán)/.test(text)) {
    return 'Internacional';
  }

  return defaultCat || 'Nacional';
}

async function parseRssItems(xml, feed) {
  const items = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];

  const parsed = await Promise.all(itemMatches.slice(0, feed.limit || 8).map(async (block) => {
    const rawTitle = extractTag(block, 'title');
    const title = stripHtml(rawTitle);
    if (!title) return null;

    let link = stripHtml(extractTag(block, 'link'));
    if (!link) {
      const atomLink = block.match(/<link[^>]+href=["']([^"']+)["']/i);
      if (atomLink) link = atomLink[1];
    }

    const rawDesc = extractTag(block, 'content:encoded') || extractTag(block, 'description') || extractTag(block, 'summary') || '';
    const fullText = stripHtml(rawDesc);
    let summary = fullText;
    if (summary.length > 240) {
      summary = `${summary.slice(0, 237).trim()}...`;
    }
    if (!summary) {
      summary = title;
    }

    const pubDateRaw = stripHtml(extractTag(block, 'pubDate') || extractTag(block, 'published') || extractTag(block, 'updated'));
    const parsedDate = pubDateRaw ? new Date(pubDateRaw) : new Date();
    const isoDate = Number.isNaN(parsedDate.getTime()) ? new Date().toISOString() : parsedDate.toISOString();

    const category = classifyCategory(title, summary, feed.category, link);

    let image = extractImageFromRss(block, rawDesc);
    if (!image) {
      image = await fetchOgImage(link);
    }

    // Si no tiene imagen real propia, no inventamos una imagen que nada que ver
    const uid = crypto.createHash('sha1').update(link || title).digest('hex').slice(0, 12);
    const contentParagraphs = fullText && fullText.length > 20 ? [fullText] : [summary];

    return {
      id: `rss-${uid}`,
      title,
      summary,
      category,
      date: isoDate,
      readTime: `${Math.max(1, Math.ceil((fullText || summary).split(/\s+/).length / 180))} min de lectura`,
      views: Math.floor(Math.random() * 900) + 120,
      featured: false,
      image,
      imageCaption: title,
      sourceUrl: link,
      tags: [category],
      content: contentParagraphs
    };
  }));

  for (const item of parsed) {
    if (item) items.push(item);
  }
  return items;
}

async function main() {
  const config = JSON.parse(fs.readFileSync('fuentes.json', 'utf8'));
  const maxArticles = config.maxArticles || 36;
  const fetched = [];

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
      const items = await parseRssItems(xml, feed);
      console.log(`✓ ${feed.name}: ${items.length} noticias obtenidas`);
      fetched.push(...items);
    } catch (err) {
      console.warn(`✗ Error en feed ${feed.name}: ${err.message}`);
    }
  }));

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

  const seen = new Set();
  const merged = [];
  for (const art of [...fetched, ...existing]) {
    const key = (art.sourceUrl || art.title).toLowerCase().trim();
    if (seen.has(key)) continue;
    seen.add(key);
    // Eliminar campo author si existía en registros previos
    const { author: _omit, ...cleanArt } = art;
    merged.push({ ...cleanArt, featured: false });
  }

  merged.sort((a, b) => new Date(b.date) - new Date(a.date));

  // Priorizar noticias con imagen real; si sobran cupos, incluir el resto
  const withImage = merged.filter((a) => Boolean(a.image));
  const withoutImage = merged.filter((a) => !a.image);
  const finalArticles = [...withImage, ...withoutImage].slice(0, maxArticles);
  finalArticles.sort((a, b) => new Date(b.date) - new Date(a.date));

  const heroIdx = finalArticles.findIndex((a) => Boolean(a.image));
  if (heroIdx >= 0) {
    finalArticles[heroIdx].featured = true;
  } else if (finalArticles.length > 0) {
    finalArticles[0].featured = true;
  }

  const output = `/* ==========================================================================
   Base de datos de noticias (Actualizada automáticamente) — REVUELVO
   ========================================================================== */

window.INITIAL_ARTICLES = ${JSON.stringify(finalArticles, null, 2)};
`;

  fs.writeFileSync('data.js', output, 'utf8');
  console.log(`✅ data.js actualizado con ${finalArticles.length} noticias (${withImage.length} con imagen real).`);
}

main();
