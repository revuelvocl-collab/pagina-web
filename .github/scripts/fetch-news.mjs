import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';

// Noticias ya procesadas en corridas anteriores (por URL de origen)
const knownByUrl = new Map();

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

const JUNK_PATTERNS = [
  /whatsapp/i, /súmate/i, /suscr[ií]b/i, /lee tambi[ée]n/i, /revisa tambi[ée]n/i, /te puede interesar/i,
  /publicidad/i, /cookies/i, /ver esta publicaci[óo]n en instagram/i, /una publicaci[óo]n compartida/i,
  /s[íi]guenos/i, /newsletter/i, /derechos reservados/i, /pic\.twitter\.com/i, /\(@\w+\)\s*\w+ \d{1,2}, \d{4}/,
  /haz clic aqu[íi]/i, /descarga la app/i, /google news/i, /^foto:/i, /^imagen:/i, /^video:/i
];

function isJunk(text) {
  return text.length < 260 && JUNK_PATTERNS.some((re) => re.test(text));
}

function cleanText(text = '') {
  let t = text;
  for (const re of [
    /S[úu]mate aqu[íi] al canal de WhatsApp de [^.]*?(?=[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+ [A-ZÁÉÍÓÚÑa-z])/g,
    /Ver esta publicaci[óo]n en Instagram\s*Una publicaci[óo]n compartida de [^)]*\)/gi,
    /Ver esta publicaci[óo]n en Instagram/gi,
    /Una publicaci[óo]n compartida (?:de|por) [^)]*\)/gi
  ]) {
    t = t.replace(re, ' ');
  }
  return t.replace(/\s+([,.;:!?])/g, '$1').replace(/\s+/g, ' ').trim();
}

// Agrupa un texto largo en párrafos legibles de 2-3 oraciones
function toParagraphs(text, maxLen = 420) {
  const sentences = cleanText(text).split(/(?<=[.!?]["”»)]?)\s+(?=[A-ZÁÉÍÓÚÑ¿¡"“«])/);
  const out = [];
  let cur = '';
  for (const s of sentences.map((x) => x.trim()).filter(Boolean)) {
    if (cur && (cur.length + s.length > maxLen)) {
      out.push(cur);
      cur = s;
    } else {
      cur = cur ? `${cur} ${s}` : s;
    }
  }
  if (cur) out.push(cur);
  return out.filter((p) => !isJunk(p));
}

function extractEmbeds(html) {
  const embeds = [];
  const seen = new Set();
  const add = (type, url) => {
    if (seen.has(url) || embeds.length >= 4) return;
    seen.add(url);
    embeds.push({ type, url });
  };
  for (const m of html.matchAll(/instagram\.com\/(?:[\w.]+\/)?(p|reel|tv)\/([A-Za-z0-9_-]{5,})/g)) {
    add('instagram', `https://www.instagram.com/${m[1]}/${m[2]}/`);
  }
  for (const m of html.matchAll(/(?:twitter|x)\.com\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{8,})/g)) {
    if (m[1].toLowerCase() === 'i' || m[1].toLowerCase() === 'intent') continue;
    add('twitter', `https://twitter.com/${m[1]}/status/${m[2]}`);
  }
  for (const m of html.matchAll(/youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{11})/g)) {
    add('youtube', `https://www.youtube.com/embed/${m[1]}`);
  }
  for (const m of html.matchAll(/tiktok\.com\/@([\w.-]+)\/video\/(\d+)/g)) {
    add('tiktok', `https://www.tiktok.com/@${m[1]}/video/${m[2]}`);
  }
  return embeds;
}

async function fetchArticle(url) {
  const empty = { image: '', paragraphs: [], embeds: [] };
  if (!url || !url.startsWith('http') || url.includes('news.google.com')) {
    return empty;
  }
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36' },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return empty;
    const html = await res.text();

    let image = '';
    const og = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/i);
    if (og && og[1] && og[1].startsWith('http')) {
      image = decodeEntities(og[1]).trim();
    }

    // Limitar al cuerpo del artículo para evitar menús, barras laterales y pies de página
    const start = html.search(/<article\b/i);
    const end = html.lastIndexOf('</article>');
    const region = start >= 0 && end > start ? html.slice(start, end) : html;
    const cleanRegion = region.replace(/<(script|style|noscript|aside|figure|nav|footer|form)\b[\s\S]*?<\/\1>/gi, ' ');

    const paragraphs = [];
    for (const m of cleanRegion.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
      const txt = cleanText(stripHtml(m[1]));
      if (txt.length < 40 || isJunk(txt)) continue;
      if (paragraphs.includes(txt)) continue;
      paragraphs.push(txt);
      if (paragraphs.length >= 14) break;
    }

    return { image, paragraphs, embeds: extractEmbeds(region) };
  } catch {
    // Si falla el timeout o el sitio bloquea, devolvemos vacío en lugar de inventar contenido
    return empty;
  }
}

// Reescribe la noticia con estilo propio usando Groq (secret NOTICIAS). Si falla, devuelve null.
async function rewriteWithAI(title, paragraphs, embeds) {
  const key = (process.env.NOTICIAS || '').trim();
  const source = paragraphs.join('\n\n');
  if (!key || source.length < 200) return null;
  const embedHint = embeds.length
    ? `La nota incluye ${embeds.map((e) => (e.type === 'twitter' ? 'un post de X' : e.type === 'instagram' ? 'un post de Instagram' : e.type === 'youtube' ? 'un video de YouTube' : 'un video de TikTok')).join(', ')} que se mostrará debajo del texto; puedes referirte a él (ej: "como se ve en la publicación").`
    : '';
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({
        model: 'openai/gpt-oss-120b',
        temperature: 0.5,
        max_completion_tokens: 1800,
        reasoning_effort: 'low',
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: 'Eres editor de REVUELVO, medio digital chileno. Reescribe la noticia con palabras propias, en español de Chile, tono claro, ordenado e informativo. ' +
              'Reglas: no inventes datos ni agregues descripciones, cargos u oficios de personas que no aparezcan en el texto original; conserva cifras, nombres, cargos, lugares y citas textuales importantes (entre comillas). ' +
              'Estructura: 1) entrada de 1-2 oraciones con lo más importante (qué, quién, dónde, cuándo); 2) desarrollo en 3 a 6 párrafos cortos (2-3 oraciones cada uno) en orden lógico; 3) cierre con contexto o próximos pasos si existen. ' +
              'Prohibido mencionar el medio original, poner enlaces, emojis o frases promocionales. ' +
              'Responde SOLO JSON: {"resumen": string (máx 220 caracteres), "parrafos": [string, ...]}.'
          },
          { role: 'user', content: `Título: ${title}\n${embedHint}\n\nTexto original:\n${source.slice(0, 6000)}` }
        ]
      })
    });
    if (!res.ok) {
      console.warn(`IA HTTP ${res.status} para "${title.slice(0, 50)}"`);
      return null;
    }
    const data = JSON.parse((await res.json()).choices[0].message.content);
    const parrafos = (data.parrafos || []).map((p) => String(p).trim()).filter((p) => p.length > 20);
    if (parrafos.length < 2) return null;
    return { resumen: String(data.resumen || '').trim(), parrafos };
  } catch (err) {
    console.warn(`IA error: ${err.message}`);
    return null;
  }
}

// Normaliza artículos antiguos: separa bloques gigantes en párrafos y quita basura
function tidyArticle(art) {
  const content = Array.isArray(art.content) ? art.content : [String(art.content || '')];
  let paragraphs = content.flatMap((p) => (p.length > 600 ? toParagraphs(p) : [cleanText(p)]))
    .filter((p) => p && !isJunk(p));
  if (paragraphs.length === 0) paragraphs = [cleanText(art.summary || art.title)];
  return { ...art, content: paragraphs, embeds: art.embeds || [] };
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
    const uid = crypto.createHash('sha1').update(link || title).digest('hex').slice(0, 12);

    // Si ya procesamos esta noticia antes, reutilizarla sin volver a descargarla
    const cached = knownByUrl.get((link || title).toLowerCase().trim());
    if (cached && cached.scraped) {
      return cached;
    }

    const article = await fetchArticle(link);
    // Si no tiene imagen real propia, no inventamos una imagen que nada que ver
    const image = extractImageFromRss(block, rawDesc) || article.image;

    let contentParagraphs = article.paragraphs;
    const rssParagraphs = toParagraphs(fullText);
    // Usar el texto completo del sitio solo si aporta más que el RSS
    if (contentParagraphs.join(' ').length < rssParagraphs.join(' ').length) {
      contentParagraphs = rssParagraphs;
    }
    if (contentParagraphs.length === 0) contentParagraphs = [summary];

    const cleanSummary = cleanText(contentParagraphs[0] || summary);
    const finalSummary = cleanSummary.length > 240 ? `${cleanSummary.slice(0, 237).replace(/\s+\S*$/, '')}...` : cleanSummary;
    const words = contentParagraphs.join(' ').split(/\s+/).length;

    return {
      id: `rss-${uid}`,
      title,
      summary: finalSummary,
      category,
      date: isoDate,
      readTime: `${Math.max(1, Math.ceil(words / 200))} min de lectura`,
      views: Math.floor(Math.random() * 900) + 120,
      featured: false,
      image,
      imageCaption: title,
      sourceUrl: link,
      tags: [category],
      content: contentParagraphs,
      embeds: article.embeds,
      scraped: true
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
  for (const art of existing) {
    knownByUrl.set((art.sourceUrl || art.title).toLowerCase().trim(), art);
  }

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
    merged.push({ ...tidyArticle(cleanArt), featured: false });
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

  // Reescritura con IA de a una (evita el límite de Groq); las pendientes se retoman en la siguiente corrida
  const maxAI = Number(process.env.AI_PER_RUN || 6);
  let doneAI = 0;
  for (const art of finalArticles) {
    if (doneAI >= maxAI || !process.env.NOTICIAS) break;
    if (art.ai || !art.scraped) continue;
    if (art.content.join(' ').length < 200) { art.ai = true; continue; }
    let result = null;
    for (let intento = 0; intento < 3 && !result; intento++) {
      result = await rewriteWithAI(art.title, art.content, art.embeds || []);
      if (!result) await new Promise((r) => setTimeout(r, 8000 * (intento + 1)));
    }
    doneAI++;
    if (!result) continue;
    art.content = result.parrafos;
    const s = cleanText(result.resumen || result.parrafos[0]);
    art.summary = s.length > 240 ? `${s.slice(0, 237).replace(/\s+\S*$/, '')}...` : s;
    art.readTime = `${Math.max(1, Math.ceil(art.content.join(' ').split(/\s+/).length / 200))} min de lectura`;
    art.ai = true;
    console.log(`IA ✓ ${art.title.slice(0, 60)}`);
    await new Promise((r) => setTimeout(r, 3000));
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
