/* ==========================================================================
   REVUELVO — Lógica Interactiva del Portal de Noticias
   ========================================================================== */

(() => {
  const STORAGE_KEYS = {
    VIEWS: 'revuelvo_views_v1',
    BOOKMARKS: 'revuelvo_bookmarks_v1',
    COMMENTS: 'revuelvo_comments_v1',
    THEME: 'revuelvo_theme_v1',
    SUBSCRIBED: 'revuelvo_subscribed_v1'
  };

  // Estado de la aplicación
  const state = {
    articles: [],
    bookmarks: [],
    comments: {},
    viewsMap: {},
    category: 'todas',
    searchQuery: '',
    sortBy: 'recent',
    activeArticleId: null
  };

  // Referencias al DOM
  const el = {
    currentDate: document.getElementById('current-date'),
    themeToggle: document.getElementById('btn-theme-toggle'),
    themeIcon: document.getElementById('theme-icon'),
    themeLabel: document.getElementById('theme-label'),

    searchToggle: document.getElementById('btn-search-toggle'),
    searchPanel: document.getElementById('search-panel'),
    searchForm: document.getElementById('search-form'),
    searchInput: document.getElementById('search-input'),
    searchClear: document.getElementById('btn-search-clear'),

    categoryNav: document.getElementById('category-nav'),
    brandLogo: document.getElementById('brand-logo'),
    breakingTicker: document.getElementById('breaking-ticker'),

    filterStatus: document.getElementById('filter-status'),
    filterStatusText: document.getElementById('filter-status-text'),
    resetFiltersBtn: document.getElementById('btn-reset-filters'),

    heroSection: document.getElementById('hero-section'),
    heroLead: document.getElementById('hero-lead'),
    timelineFeed: document.getElementById('timeline-feed'),

    feedHeading: document.getElementById('feed-heading'),
    resultsCount: document.getElementById('results-count'),
    sortSelect: document.getElementById('sort-select'),
    newsGrid: document.getElementById('news-grid'),
    emptyState: document.getElementById('empty-state'),
    emptyResetBtn: document.getElementById('btn-empty-reset'),

    mostReadList: document.getElementById('most-read-list'),
    sidebarNewsletterForm: document.getElementById('sidebar-newsletter-form'),

    // Modal Artículo
    articleModal: document.getElementById('article-modal'),
    modalCloseBtn: document.getElementById('modal-close-btn'),
    modalCat: document.getElementById('modal-article-cat'),
    modalTitle: document.getElementById('modal-article-title'),
    modalSummary: document.getElementById('modal-article-summary'),
    modalDate: document.getElementById('modal-article-date'),
    modalReadtime: document.getElementById('modal-article-readtime'),
    modalImg: document.getElementById('modal-article-img'),
    modalCaption: document.getElementById('modal-article-caption'),
    modalContent: document.getElementById('modal-article-content'),
    modalTags: document.getElementById('modal-article-tags'),
    modalBookmarkBtn: document.getElementById('modal-bookmark-btn'),
    modalShareBtn: document.getElementById('modal-share-btn'),

    // Comentarios
    commentsCount: document.getElementById('comments-count'),
    commentForm: document.getElementById('comment-form'),
    commentAuthor: document.getElementById('comment-author'),
    commentText: document.getElementById('comment-text'),
    commentsList: document.getElementById('comments-list'),

    // Drawer Guardados
    savedToggleBtn: document.getElementById('btn-saved-toggle'),
    savedCount: document.getElementById('saved-count'),
    savedDrawer: document.getElementById('saved-drawer'),
    savedCloseBtn: document.getElementById('saved-close-btn'),
    savedList: document.getElementById('saved-list'),

    // Modal Suscripción
    newsletterOpenBtn: document.getElementById('btn-newsletter-open'),
    footerNewsletterBtn: document.getElementById('footer-newsletter-btn'),
    newsletterModal: document.getElementById('newsletter-modal'),
    newsletterCloseBtn: document.getElementById('newsletter-close-btn'),
    modalNewsletterForm: document.getElementById('modal-newsletter-form'),

    toast: document.getElementById('toast')
  };

  let toastTimer = null;

  /* --------------------------------------------------------------------------
     Inicialización
     -------------------------------------------------------------------------- */
  function init() {
    loadStorage();
    initTheme();
    renderCurrentDate();
    bindEvents();
    renderAll();
    openArticleFromUrl();
  }

  function loadStorage() {
    try {
      const savedViews = JSON.parse(localStorage.getItem(STORAGE_KEYS.VIEWS));
      state.viewsMap = savedViews && typeof savedViews === 'object' ? savedViews : {};

      state.articles = [...window.INITIAL_ARTICLES].map((art) => ({
        ...art,
        views: Math.max(art.views || 0, state.viewsMap[art.id] || 0)
      }));

      const savedBookmarks = JSON.parse(localStorage.getItem(STORAGE_KEYS.BOOKMARKS));
      state.bookmarks = Array.isArray(savedBookmarks) ? savedBookmarks : [];

      const savedComments = JSON.parse(localStorage.getItem(STORAGE_KEYS.COMMENTS));
      state.comments = savedComments && typeof savedComments === 'object' ? savedComments : {
        'art-1': [
          {
            author: 'Martín Vega',
            text: 'Excelente iniciativa. Ojalá prioricen la sombra natural en las avenidas más transitadas.',
            date: 'Hoy, 12:10'
          }
        ]
      };
    } catch {
      state.articles = [...window.INITIAL_ARTICLES];
      state.bookmarks = [];
      state.comments = {};
      state.viewsMap = {};
    }
  }

  function saveArticles() {
    state.articles.forEach((art) => {
      state.viewsMap[art.id] = art.views || 0;
    });
    localStorage.setItem(STORAGE_KEYS.VIEWS, JSON.stringify(state.viewsMap));
  }

  function saveBookmarks() {
    localStorage.setItem(STORAGE_KEYS.BOOKMARKS, JSON.stringify(state.bookmarks));
  }

  function saveComments() {
    localStorage.setItem(STORAGE_KEYS.COMMENTS, JSON.stringify(state.comments));
  }

  /* --------------------------------------------------------------------------
     Tema Claro / Oscuro
     -------------------------------------------------------------------------- */
  function initTheme() {
    const savedTheme = localStorage.getItem(STORAGE_KEYS.THEME) || 'light';
    applyTheme(savedTheme);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(STORAGE_KEYS.THEME, theme);
    if (theme === 'dark') {
      el.themeIcon.textContent = '☀';
      el.themeLabel.textContent = 'Modo claro';
    } else {
      el.themeIcon.textContent = '☾';
      el.themeLabel.textContent = 'Modo oscuro';
    }
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === 'dark' ? 'light' : 'dark');
  }

  /* --------------------------------------------------------------------------
     Fecha y Utilidades
     -------------------------------------------------------------------------- */
  function renderCurrentDate() {
    const now = new Date();
    const formatted = new Intl.DateTimeFormat('es-CL', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }).format(now);
    el.currentDate.textContent = formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }

  function formatArticleDate(isoString) {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return 'Reciente';
    return new Intl.DateTimeFormat('es-CL', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(d);
  }

  function escapeHTML(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function showToast(message) {
    el.toast.textContent = message;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, 3200);
  }

  /* --------------------------------------------------------------------------
     Filtrado y Ordenamiento
     -------------------------------------------------------------------------- */
  function getFilteredArticles() {
    const q = state.searchQuery.trim().toLowerCase();
    let list = state.articles.filter((art) => {
      const matchesCat = state.category === 'todas' || art.category === state.category;
      if (!matchesCat) return false;
      if (!q) return true;

      const haystack = [
        art.title,
        art.summary,
        art.author,
        art.category,
        ...(art.tags || []),
        ...(art.content || [])
      ].join(' ').toLowerCase();

      return haystack.includes(q);
    });

    list.sort((a, b) => {
      if (state.sortBy === 'popular') {
        return (b.views || 0) - (a.views || 0);
      }
      return new Date(b.date) - new Date(a.date);
    });

    return list;
  }

  /* --------------------------------------------------------------------------
     Renderizado Principal
     -------------------------------------------------------------------------- */
  function renderAll() {
    renderBreakingTicker();
    renderHero();
    renderNewsGrid();
    renderMostRead();
    updateSavedCount();
  }

  function renderBreakingTicker() {
    const items = state.articles.slice(0, 5);
    const htmlItems = items.map((art) => `
      <button class="ticker-item" type="button" data-open-id="${escapeHTML(art.id)}">
        <span>[${escapeHTML(art.category)}]</span> <strong>${escapeHTML(art.title)}</strong>
      </button>
    `).join('');
    // Duplicamos para desplazamiento continuo
    el.breakingTicker.innerHTML = htmlItems + htmlItems;
  }

  function renderHero() {
    const isDefaultView = state.category === 'todas' && !state.searchQuery.trim();
    el.heroSection.hidden = !isDefaultView;

    if (!isDefaultView) {
      el.filterStatus.hidden = false;
      const parts = [];
      if (state.category !== 'todas') parts.push(`Sección: <strong>${escapeHTML(state.category)}</strong>`);
      if (state.searchQuery.trim()) parts.push(`Búsqueda: <strong>"${escapeHTML(state.searchQuery.trim())}"</strong>`);
      el.filterStatusText.innerHTML = `Mostrando resultados para ${parts.join(' · ')}`;
      return;
    }

    el.filterStatus.hidden = true;

    const sortedByDate = [...state.articles].sort((a, b) => new Date(b.date) - new Date(a.date));
    const lead = sortedByDate.find((a) => a.featured) || sortedByDate[0];
    if (!lead) return;

    el.heroLead.innerHTML = `
      ${lead.image ? `
      <div class="hero-lead-media" data-open-id="${escapeHTML(lead.id)}">
        <img src="${escapeHTML(lead.image)}" alt="${escapeHTML(lead.title)}">
      </div>` : ''}
      <span class="badge">${escapeHTML(lead.category)}</span>
      <h1 class="hero-title" data-open-id="${escapeHTML(lead.id)}">${escapeHTML(lead.title)}</h1>
      <p class="hero-summary">${escapeHTML(lead.summary)}</p>
      <div class="card-meta">
        <span>${escapeHTML(lead.timeLabel || formatArticleDate(lead.date))}</span>
        <span aria-hidden="true">·</span>
        <span>${escapeHTML(lead.readTime)}</span>
      </div>
    `;

    const timelineItems = sortedByDate.filter((a) => a.id !== lead.id).slice(0, 4);
    el.timelineFeed.innerHTML = timelineItems.map((art) => `
      <article class="timeline-item" data-open-id="${escapeHTML(art.id)}">
        <span class="timeline-time">${escapeHTML(art.timeLabel || formatArticleDate(art.date))}</span>
        <h3 class="timeline-title">${escapeHTML(art.title)}</h3>
        <span class="timeline-cat">${escapeHTML(art.category)} · ${escapeHTML(art.readTime)}</span>
      </article>
    `).join('');
  }

  function renderNewsGrid() {
    const filtered = getFilteredArticles();
    const isDefaultView = state.category === 'todas' && !state.searchQuery.trim();

    el.feedHeading.textContent = state.category === 'todas'
      ? (state.searchQuery.trim() ? 'Resultados de búsqueda' : 'Todas las noticias')
      : state.category;

    el.resultsCount.textContent = `${filtered.length} ${filtered.length === 1 ? 'artículo' : 'artículos'}`;

    if (filtered.length === 0) {
      el.newsGrid.innerHTML = '';
      el.emptyState.hidden = false;
      return;
    }

    el.emptyState.hidden = true;

    // Si estamos en portada sin filtro, omitimos la nota principal del grid para no repetirla arriba
    let gridList = filtered;
    if (isDefaultView) {
      const sortedByDate = [...state.articles].sort((a, b) => new Date(b.date) - new Date(a.date));
      const lead = sortedByDate.find((a) => a.featured) || sortedByDate[0];
      if (lead && state.sortBy === 'recent') {
        gridList = filtered.filter((a) => a.id !== lead.id);
      }
    }

    el.newsGrid.innerHTML = gridList.map((art) => {
      const isSaved = state.bookmarks.includes(art.id);
      return `
        <article class="news-card" data-open-id="${escapeHTML(art.id)}">
          ${art.image ? `
          <div class="news-card-img-wrap">
            <img src="${escapeHTML(art.image)}" alt="${escapeHTML(art.title)}">
          </div>` : ''}
          <div class="news-card-body">
            <div class="news-card-top">
              <span class="badge">${escapeHTML(art.category)}</span>
              <button
                class="bookmark-mini ${isSaved ? 'saved' : ''}"
                type="button"
                data-bookmark-id="${escapeHTML(art.id)}"
                aria-label="${isSaved ? 'Quitar de guardados' : 'Guardar artículo'}"
                title="${isSaved ? 'Guardado' : 'Guardar para después'}"
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="${isSaved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>
              </button>
            </div>
            <h3 class="news-card-title">${escapeHTML(art.title)}</h3>
            <p class="news-card-summary">${escapeHTML(art.summary)}</p>
            <div class="card-meta">
              <span>${escapeHTML(art.timeLabel || formatArticleDate(art.date))}</span>
              <span aria-hidden="true">·</span>
              <span>${escapeHTML(art.readTime)}</span>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderMostRead() {
    const top = [...state.articles]
      .sort((a, b) => (b.views || 0) - (a.views || 0))
      .slice(0, 5);

    el.mostReadList.innerHTML = top.map((art) => `
      <li class="most-read-item" data-open-id="${escapeHTML(art.id)}">
        <p class="most-read-title">${escapeHTML(art.title)}</p>
      </li>
    `).join('');
  }

  /* --------------------------------------------------------------------------
     Publicaciones incrustadas (Instagram, X/Twitter, YouTube, TikTok)
     -------------------------------------------------------------------------- */
  function renderEmbeds(embeds) {
    if (!embeds.length) return '';
    return '<h3 class="article-embeds-title">Publicaciones y videos de la noticia</h3>' + embeds.map((e) => {
      const url = escapeHTML(e.url);
      if (e.type === 'instagram') {
        return `<div class="article-embed"><blockquote class="instagram-media" data-instgrm-permalink="${url}" data-instgrm-version="14"><a href="${url}" target="_blank" rel="noopener">Ver publicación en Instagram</a></blockquote></div>`;
      }
      if (e.type === 'twitter') {
        return `<div class="article-embed"><blockquote class="twitter-tweet" data-lang="es"><a href="${url}" target="_blank" rel="noopener">Ver publicación en X</a></blockquote></div>`;
      }
      if (e.type === 'youtube') {
        const watch = escapeHTML(e.url.replace('/embed/', '/watch?v='));
        return `<div class="article-embed article-embed-video"><iframe src="${url}" title="Video de YouTube" loading="lazy" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe><a class="embed-link" href="${watch}" target="_blank" rel="noopener">▶ Ver video en YouTube</a></div>`;
      }
      if (e.type === 'tiktok') {
        const id = e.url.split('/video/')[1] || '';
        return `<div class="article-embed"><blockquote class="tiktok-embed" cite="${url}" data-video-id="${escapeHTML(id)}"><a href="${url}" target="_blank" rel="noopener">Ver en TikTok</a></blockquote></div>`;
      }
      return '';
    }).join('');
  }

  function loadScript(src, id, onload) {
    const prev = document.getElementById(id);
    if (prev && id !== 'tiktok-embed-js') {
      if (onload) onload();
      return;
    }
    if (prev) prev.remove();
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.id = id;
    if (onload) s.onload = onload;
    document.body.appendChild(s);
  }

  function processEmbeds(embeds) {
    const types = new Set(embeds.map((e) => e.type));
    if (types.has('instagram')) {
      loadScript('https://www.instagram.com/embed.js', 'instagram-embed-js', () => {
        if (window.instgrm) window.instgrm.Embeds.process();
      });
    }
    if (types.has('twitter')) {
      loadScript('https://platform.twitter.com/widgets.js', 'twitter-embed-js', () => {
        if (window.twttr && window.twttr.widgets) window.twttr.widgets.load(el.modalContent);
      });
    }
    if (types.has('tiktok')) {
      loadScript('https://www.tiktok.com/embed.js', 'tiktok-embed-js');
    }
  }

  /* --------------------------------------------------------------------------
     Modal de Lectura de Artículo y Comentarios
     -------------------------------------------------------------------------- */
  function openArticleFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const queryId = params.get('noticia') || params.get('id');
    const hashId = decodeURIComponent(window.location.hash.replace(/^#/, ''));
    const targetId = queryId || hashId;
    if (!targetId) return false;

    const art = state.articles.find((a) => a.id === targetId);
    if (art) {
      openArticleModal(art.id, { updateUrl: false });
      return true;
    }
    return false;
  }

  function syncModalWithUrl() {
    const params = new URLSearchParams(window.location.search);
    const queryId = params.get('noticia') || params.get('id');
    const hashId = decodeURIComponent(window.location.hash.replace(/^#/, ''));
    const targetId = queryId || hashId;
    const art = targetId ? state.articles.find((a) => a.id === targetId) : null;
    if (art) {
      if (state.activeArticleId !== art.id) {
        openArticleModal(art.id, { updateUrl: false });
      }
    } else if (!el.articleModal.hidden) {
      closeArticleModal({ updateUrl: false });
    }
  }

  function openArticleModal(articleId, options = {}) {
    const art = state.articles.find((a) => a.id === articleId);
    if (!art) return;

    state.activeArticleId = articleId;
    art.views = (art.views || 0) + 1;
    saveArticles();
    renderMostRead();

    el.modalCat.textContent = art.category;
    el.modalTitle.textContent = art.title;
    el.modalSummary.textContent = art.summary;
    el.modalDate.textContent = formatArticleDate(art.date);
    el.modalReadtime.textContent = art.readTime;
    const figureEl = el.modalImg.parentElement;
    if (art.image) {
      figureEl.hidden = false;
      el.modalImg.src = art.image;
      el.modalImg.alt = art.title;
      el.modalCaption.textContent = art.imageCaption || art.title;
    } else {
      figureEl.hidden = true;
      el.modalImg.removeAttribute('src');
    }

    el.modalContent.innerHTML = (art.content || [])
      .map((p) => `<p>${escapeHTML(p)}</p>`)
      .join('') + renderEmbeds(art.embeds || []);
    processEmbeds(art.embeds || []);

    el.modalTags.innerHTML = (art.tags || [])
      .map((t) => `<span class="tag-pill">#${escapeHTML(t)}</span>`)
      .join('');

    updateModalBookmarkBtn();
    renderComments(articleId);

    el.articleModal.hidden = false;
    document.body.style.overflow = 'hidden';
    document.title = `${art.title} — REVUELVO`;

    if (options.updateUrl !== false && window.location.hash !== `#${articleId}`) {
      history.pushState(null, '', `${window.location.pathname}${window.location.search}#${articleId}`);
    }
  }

  function closeArticleModal(options = {}) {
    el.articleModal.hidden = true;
    state.activeArticleId = null;
    document.body.style.overflow = '';
    document.title = 'REVUELVO — Noticias de Chile, Actualidad y Última Hora';

    if (options.updateUrl !== false && window.location.hash) {
      history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    }
  }

  function updateModalBookmarkBtn() {
    if (!state.activeArticleId) return;
    const isSaved = state.bookmarks.includes(state.activeArticleId);
    el.modalBookmarkBtn.textContent = isSaved ? '✓ Guardado' : 'Guardar';
  }

  function renderComments(articleId) {
    const list = state.comments[articleId] || [];
    el.commentsCount.textContent = list.length;

    if (list.length === 0) {
      el.commentsList.innerHTML = '<li class="comment-item"><p class="comment-body">Aún no hay comentarios. Sé el primero en opinar.</p></li>';
      return;
    }

    el.commentsList.innerHTML = list.map((c) => `
      <li class="comment-item">
        <div class="comment-header">
          <span class="comment-author">${escapeHTML(c.author)}</span>
          <span class="comment-date">${escapeHTML(c.date)}</span>
        </div>
        <p class="comment-body">${escapeHTML(c.text)}</p>
      </li>
    `).join('');
  }

  /* --------------------------------------------------------------------------
     Guardados (Bookmarks)
     -------------------------------------------------------------------------- */
  function toggleBookmark(articleId) {
    const idx = state.bookmarks.indexOf(articleId);
    if (idx === -1) {
      state.bookmarks.unshift(articleId);
      showToast('Artículo guardado en tu lista de lectura');
    } else {
      state.bookmarks.splice(idx, 1);
      showToast('Artículo eliminado de guardados');
    }
    saveBookmarks();
    updateSavedCount();
    renderNewsGrid();
    updateModalBookmarkBtn();
    if (!el.savedDrawer.hidden) renderSavedDrawer();
  }

  function updateSavedCount() {
    el.savedCount.textContent = state.bookmarks.length;
  }

  function renderSavedDrawer() {
    const savedItems = state.bookmarks
      .map((id) => state.articles.find((a) => a.id === id))
      .filter(Boolean);

    if (savedItems.length === 0) {
      el.savedList.innerHTML = '<p class="widget-desc">No tienes artículos guardados todavía. Usa el ícono de marcador en cualquier noticia para leerla más tarde.</p>';
      return;
    }

    el.savedList.innerHTML = savedItems.map((art) => `
      <div class="saved-item">
        <span class="badge">${escapeHTML(art.category)}</span>
        <h3 class="saved-item-title" data-open-id="${escapeHTML(art.id)}">${escapeHTML(art.title)}</h3>
        <div class="saved-item-actions">
          <span>${escapeHTML(art.readTime)}</span>
          <button class="link-btn" type="button" data-bookmark-id="${escapeHTML(art.id)}">Quitar</button>
        </div>
      </div>
    `).join('');
  }

  function openSavedDrawer() {
    renderSavedDrawer();
    el.savedDrawer.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeSavedDrawer() {
    el.savedDrawer.hidden = true;
    document.body.style.overflow = '';
  }

  /* --------------------------------------------------------------------------
     Suscripción al boletín
     -------------------------------------------------------------------------- */
  function openNewsletterModal() {
    el.newsletterModal.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeNewsletterModal() {
    el.newsletterModal.hidden = true;
    document.body.style.overflow = '';
  }

  function setCategory(cat) {
    state.category = cat;
    const buttons = el.categoryNav.querySelectorAll('.cat-link');
    buttons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.category === cat);
    });
    renderHero();
    renderNewsGrid();
  }

  function resetFilters() {
    state.searchQuery = '';
    el.searchInput.value = '';
    el.searchClear.hidden = true;
    setCategory('todas');
  }

  /* --------------------------------------------------------------------------
     Eventos
     -------------------------------------------------------------------------- */
  function bindEvents() {
    el.themeToggle.addEventListener('click', toggleTheme);

    // Toggle barra de búsqueda
    el.searchToggle.addEventListener('click', () => {
      const willOpen = el.searchPanel.hidden;
      el.searchPanel.hidden = !willOpen;
      el.searchToggle.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) el.searchInput.focus();
    });

    el.searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      el.searchClear.hidden = !state.searchQuery;
      renderHero();
      renderNewsGrid();
    });

    el.searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      state.searchQuery = el.searchInput.value;
      renderHero();
      renderNewsGrid();
    });

    el.searchClear.addEventListener('click', () => {
      state.searchQuery = '';
      el.searchInput.value = '';
      el.searchClear.hidden = true;
      renderHero();
      renderNewsGrid();
    });

    // Navegación de categorías
    el.categoryNav.addEventListener('click', (e) => {
      const btn = e.target.closest('.cat-link');
      if (!btn) return;
      setCategory(btn.dataset.category);
    });

    el.brandLogo.addEventListener('click', (e) => {
      e.preventDefault();
      resetFilters();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // Links de categorías en el footer
    document.querySelectorAll('[data-footer-cat]').forEach((link) => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        setCategory(link.dataset.footerCat);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    el.resetFiltersBtn.addEventListener('click', resetFilters);
    el.emptyResetBtn.addEventListener('click', resetFilters);

    el.sortSelect.addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      renderNewsGrid();
    });

    // Delegación global para abrir artículos y guardar bookmarks
    document.addEventListener('click', (e) => {
      const bookmarkBtn = e.target.closest('[data-bookmark-id]');
      if (bookmarkBtn) {
        e.stopPropagation();
        toggleBookmark(bookmarkBtn.dataset.bookmarkId);
        return;
      }

      const openTarget = e.target.closest('[data-open-id]');
      if (openTarget) {
        if (!el.savedDrawer.hidden) closeSavedDrawer();
        openArticleModal(openTarget.dataset.openId);
      }
    });

    // Modal artículo
    el.modalCloseBtn.addEventListener('click', closeArticleModal);
    el.articleModal.addEventListener('click', (e) => {
      if (e.target === el.articleModal) closeArticleModal();
    });

    el.modalBookmarkBtn.addEventListener('click', () => {
      if (state.activeArticleId) toggleBookmark(state.activeArticleId);
    });

    el.modalShareBtn.addEventListener('click', async () => {
      const art = state.articles.find((a) => a.id === state.activeArticleId);
      if (!art) return;
      const shareUrl = `${window.location.origin}${window.location.pathname}#${art.id}`;
      try {
        if (navigator.clipboard) {
          await navigator.clipboard.writeText(shareUrl);
        }
        showToast('Enlace del artículo copiado al portapapeles');
      } catch {
        showToast('Listo para compartir');
      }
    });

    // Comentarios
    el.commentForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!state.activeArticleId) return;
      const author = el.commentAuthor.value.trim();
      const text = el.commentText.value.trim();
      if (!author || !text) return;

      const newComment = {
        author,
        text,
        date: 'Justo ahora'
      };

      if (!state.comments[state.activeArticleId]) {
        state.comments[state.activeArticleId] = [];
      }
      state.comments[state.activeArticleId].unshift(newComment);
      saveComments();
      renderComments(state.activeArticleId);
      el.commentForm.reset();
      showToast('Comentario publicado');
    });

    // Drawer guardados
    el.savedToggleBtn.addEventListener('click', openSavedDrawer);
    el.savedCloseBtn.addEventListener('click', closeSavedDrawer);
    el.savedDrawer.addEventListener('click', (e) => {
      if (e.target === el.savedDrawer) closeSavedDrawer();
    });

    // Boletín
    el.newsletterOpenBtn.addEventListener('click', openNewsletterModal);
    el.footerNewsletterBtn.addEventListener('click', openNewsletterModal);
    el.newsletterCloseBtn.addEventListener('click', closeNewsletterModal);
    el.newsletterModal.addEventListener('click', (e) => {
      if (e.target === el.newsletterModal) closeNewsletterModal();
    });

    el.modalNewsletterForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const email = document.getElementById('sub-email').value.trim();
      localStorage.setItem(STORAGE_KEYS.SUBSCRIBED, email);
      el.modalNewsletterForm.reset();
      closeNewsletterModal();
      showToast(`Suscripción confirmada para ${email}`);
    });

    el.sidebarNewsletterForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const emailInput = document.getElementById('sidebar-email');
      const email = emailInput.value.trim();
      localStorage.setItem(STORAGE_KEYS.SUBSCRIBED, email);
      el.sidebarNewsletterForm.reset();
      showToast(`¡Gracias! Boletín activado para ${email}`);
    });

    // Tecla Escape para cerrar modales/drawers
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!el.articleModal.hidden) closeArticleModal();
      if (!el.savedDrawer.hidden) closeSavedDrawer();
      if (!el.newsletterModal.hidden) closeNewsletterModal();
    });

    // Sincronizar modal con cambios en el hash o historial del navegador
    window.addEventListener('hashchange', syncModalWithUrl);
    window.addEventListener('popstate', syncModalWithUrl);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
