import { moveInstrumentation } from '../../scripts/scripts.js';
import {
  placeholderLabels, instrumentBlockFallback, instrumentItemFallback, instrumentField,
} from '../../scripts/eds-ai-utils.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DEFAULT_DELAY = 5000;
const MP4 = /\.mp4($|\?)/i;

/**
 * MOCK (POC): the portal's videos are not in our DAM, so the authored DAM path of the
 * portal (/content/dam/amadeuswebevo/…) is played from the portal itself.
 * @param {string} href authored video path or URL
 * @returns {string} playable URL
 */
function portalMedia(href) {
  return href && href.startsWith('/content/dam/amadeuswebevo/') ? `https://amadeus.com${href}` : href;
}

/* keys of the placeholders sheet (+ fallback); {0} and {1} are filled in by the block */
const DEFAULT_LABELS = {
  heroBannerCarousel: 'Carrusel',
  heroBannerSlide: 'Diapositiva {0} de {1}',
  heroBannerPlay: 'Reproducir',
  heroBannerPause: 'Pausa',
  heroBannerPrevious: 'Diapositiva anterior',
  heroBannerNext: 'Diapositiva siguiente',
  heroBannerTabs: 'Diapositivas',
};

const findVideoLink = (cell) => [...cell.querySelectorAll('a[href]')]
  .find((a) => MP4.test(a.getAttribute('href')));

/** a slide row carries a poster or an mp4 link; the other rows are the block configuration */
const isSlideRow = (row) => [...row.children]
  .some((cell) => cell.querySelector('picture') || findVideoLink(cell));

/**
 * Hands the Universal Editor instrumentation of `from` over to `to` when the author's element
 * is replaced by a semantic one.
 */
function adopt(from, to) {
  if (from && to && from !== to) moveInstrumentation(from, to);
}

/**
 * Splits a slide row into its cells by content (AEM does not emit a cell for an empty optional).
 * @param {Element} row
 * @returns {{media: ?Element, copy: ?Element, cta: ?Element, tab: ?Element}}
 */
function readCells(row) {
  const cells = [...row.children];
  const media = cells.find((cell) => cell.querySelector('picture') || findVideoLink(cell));
  const rest = cells.filter((cell) => cell !== media);
  const cta = rest.find((cell) => cell.querySelector('a[href]'));
  const others = rest.filter((cell) => cell !== cta);
  const copy = others.find((cell) => cell.querySelector('h1, h2, h3')
    || cell.querySelectorAll('p').length > 1) || others[0];
  const tab = others.find((cell) => cell !== copy && cell.textContent.trim());
  return {
    media, copy, cta, tab,
  };
}

/**
 * Label, headline and style of the "copy" cell: <p>label</p><h1>headline</h1> (+ <p>style</p>).
 * The headline may arrive as a <p> (text field): it is turned into an <h1>.
 * @param {?Element} copy
 * @returns {{label: ?Element, headline: ?Element, style: ?Element}}
 */
function readCopy(copy) {
  const out = { label: null, headline: null, style: null };
  if (!copy) return out;
  let items = [...copy.children].filter((el) => el.textContent.trim());
  const last = items[items.length - 1];
  if (items.length > 1 && /^(big|normal)$/i.test(last.textContent.trim())) {
    out.style = last;
    items = items.slice(0, -1);
  }
  out.headline = items.find((el) => /^H[1-6]$/.test(el.tagName));
  if (out.headline) {
    out.label = items.find((el) => el !== out.headline);
  } else if (items.length > 1) {
    [out.label, out.headline] = items;
  } else {
    [out.headline] = items;
  }
  if (out.headline && out.headline.tagName !== 'H1') {
    const h1 = document.createElement('h1');
    adopt(out.headline, h1);
    h1.append(...out.headline.childNodes);
    out.headline.before(h1);
    out.headline.remove();
    out.headline = h1;
  }
  return out;
}

/**
 * Video of a slide from the author's mp4 link: the video goes where the link was, with its
 * instrumentation, and loads its source only when the slide needs it.
 * @param {Element} link
 * @returns {HTMLVideoElement}
 */
function createVideo(link) {
  const video = document.createElement('video');
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'none';
  video.setAttribute('aria-hidden', 'true');
  video.dataset.src = portalMedia(link.getAttribute('href'));
  const wrapper = link.closest('p') || link;
  adopt(wrapper, video);
  adopt(link, video);
  return video;
}

/**
 * Starts loading the video of a slide (once) and plays it.
 * @param {HTMLVideoElement} video
 */
function playVideo(video) {
  if (!video) return;
  if (!video.dataset.loaded && video.dataset.src) {
    const source = document.createElement('source');
    source.src = video.dataset.src;
    source.type = 'video/mp4';
    video.append(source);
    video.dataset.loaded = 'true';
    video.load();
    video.addEventListener('playing', () => video.classList.add('is-playing'), { once: true });
  }
  video.play().catch(() => { /* autoplay refused or source missing: the poster stays */ });
}

/** Ring of the play/pause button: it empties during the autoplay delay. */
function createRing() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 35 35');
  const circle = document.createElementNS(SVG_NS, 'circle');
  circle.setAttribute('r', '11');
  circle.setAttribute('cx', '18');
  circle.setAttribute('cy', '17.5');
  circle.classList.add('hero-banner-ring-circle');
  svg.append(circle);
  return svg;
}

function createButton(className, icon) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `hero-banner-control ${className}`;
  [].concat(icon).forEach((name) => {
    const span = document.createElement('span');
    span.className = `hero-banner-icon hero-banner-icon-${name}`;
    span.setAttribute('aria-hidden', 'true');
    button.append(span);
  });
  return button;
}

/** Restarts the CSS animations (ring and tab bar) of the block. */
function restartAnimations(block) {
  block.getAnimations({ subtree: true })
    .filter((animation) => animation.animationName)
    .forEach((animation) => { animation.currentTime = 0; });
}

/**
 * Hero Banner Block — AEM Edge Delivery Services (xwalk)
 * UE instrumentation: Hecha (POC, eds-developer)
 *
 * DOM de entrada (matriz EDS, §3b del contrato):
 *   hero-banner
 *     └── div (fila de configuración)
 *           ├── div → <p><a href="contact_link">contact_linkText</a></p>   (CTA global)
 *           └── div → <p>delay</p>                                        (ms)
 *     └── div ×N (una fila por slide)
 *           ├── div → <picture> póster + <p><a href="….mp4">…</a></p>
 *           ├── div → <p>etiqueta</p> <h1>titular</h1> [<p>big|normal</p>]
 *           ├── div → <p><a href="cta_link">cta_linkText</a></p>
 *           └── div → <p>texto de la pestaña</p>
 *
 * @param {Element} block - Root element of the block
 */
export default function decorate(block) {
  const rows = [...block.children];
  if (!rows.length) return;
  const slideRows = rows.filter(isSlideRow);
  const configRows = rows.filter((row) => !slideRows.includes(row));
  const total = slideRows.length;
  const authoring = Boolean(block.dataset.aueResource);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* configuration: global CTA and autoplay delay, wherever they are in the config rows */
  const contactLink = configRows.map((row) => row.querySelector('a[href]')).find(Boolean);
  const delayText = configRows
    .flatMap((row) => [...row.querySelectorAll('p')])
    .map((p) => p.textContent.trim())
    .find((text) => /^\d+$/.test(text));
  const delay = Number(delayText) > 0 ? Number(delayText) : DEFAULT_DELAY;
  block.style.setProperty('--hero-banner-delay', `${delay}ms`);

  const tabLabels = [];
  const videos = [];
  const slides = slideRows.map((row, i) => {
    const {
      media, copy, cta, tab,
    } = readCells(row);
    const { label, headline, style } = readCopy(copy);

    row.classList.add('hero-banner-slide');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-roledescription', 'slide');
    if (media) media.classList.add('hero-banner-background');
    if (copy) copy.classList.add('hero-banner-content');

    const picture = media?.querySelector('picture');
    const img = picture?.querySelector('img');
    if (img) {
      img.loading = i === 0 ? 'eager' : 'lazy';
      if (i === 0) img.fetchPriority = 'high';
      else img.decoding = 'async';
    }

    const videoLink = media && findVideoLink(media);
    const video = videoLink ? createVideo(videoLink) : null;
    if (video) {
      media.append(video);
      (videoLink.closest('p') || videoLink).remove();
    }
    videos.push(video);

    if (label) {
      label.classList.add('hero-banner-label');
      if (style && /big/i.test(style.textContent)) label.classList.add('hero-banner-label-big');
    }
    if (style) style.remove();
    if (headline) headline.classList.add('hero-banner-headline');

    const button = cta?.querySelector('a[href]');
    if (button && copy) {
      adopt(button.closest('p'), button);
      button.classList.add('button', 'small', 'inverse');
      copy.append(button);
    }
    if (cta) cta.hidden = true;

    tabLabels.push(tab ? tab.textContent.trim() : '');
    if (tab) tab.hidden = true;
    return {
      row, media, label, headline, button, tab,
    };
  });

  /* CTA shared by all slides: the author link, outside the slides */
  if (contactLink) {
    adopt(contactLink.closest('p'), contactLink);
    contactLink.classList.add('hero-banner-contact', 'button', 'small', 'inverse', 'outline');
    block.append(contactLink);
  }
  configRows.forEach((row) => { row.hidden = true; });

  /* controls: ring + play/pause, previous, counter, next */
  const controls = document.createElement('div');
  controls.className = 'hero-banner-controls';
  const ring = document.createElement('span');
  ring.className = 'hero-banner-ring';
  ring.setAttribute('aria-hidden', 'true');
  ring.append(createRing());
  const toggle = createButton('hero-banner-toggle', ['pause', 'play']);
  const prev = createButton('hero-banner-prev', 'prev');
  const next = createButton('hero-banner-next', 'next');
  const counter = document.createElement('div');
  counter.className = 'hero-banner-counter';
  controls.append(ring, toggle, prev, counter, next);

  /* tabs: one per slide, the text comes from the author's tab cell */
  const tabs = document.createElement('div');
  tabs.className = 'hero-banner-tabs';
  const tabButtons = tabLabels.map((text, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'hero-banner-tab';
    const name = document.createElement('span');
    name.className = 'hero-banner-tab-name';
    name.textContent = text;
    const bar = document.createElement('span');
    bar.className = 'hero-banner-tab-bar';
    bar.setAttribute('aria-hidden', 'true');
    button.dataset.slideIndex = i;
    button.append(name, bar);
    const source = slides[i].tab?.querySelector('p');
    adopt(source, name);
    return button;
  });
  tabs.append(...tabButtons);
  if (tabLabels.some(Boolean)) block.append(tabs);
  if (total > 1) block.append(controls);

  block.setAttribute('role', 'group');
  block.setAttribute('aria-roledescription', 'carousel');

  /* ---- state ---- */
  let labels = { ...DEFAULT_LABELS };
  let index = 0;
  let playing = !authoring && !reducedMotion.matches && total > 1;
  let timer;
  let startedAt = 0;
  let remaining = delay;

  const fill = (template, ...values) => template.replace(/\{(\d)\}/g, (_, n) => values[n]);

  const applyLabels = () => {
    block.setAttribute('aria-label', labels.heroBannerCarousel);
    slides.forEach(({ row }, i) => row.setAttribute('aria-label', fill(labels.heroBannerSlide, i + 1, total)));
    prev.setAttribute('aria-label', labels.heroBannerPrevious);
    next.setAttribute('aria-label', labels.heroBannerNext);
    tabs.setAttribute('aria-label', labels.heroBannerTabs);
    toggle.setAttribute('aria-label', playing ? labels.heroBannerPause : labels.heroBannerPlay);
  };

  const schedule = (ms) => {
    clearTimeout(timer);
    remaining = ms;
    startedAt = performance.now();
    // eslint-disable-next-line no-use-before-define
    timer = setTimeout(() => goTo(index + 1), ms);
  };

  const render = () => {
    slides.forEach(({ row }, i) => {
      const active = i === index;
      row.classList.toggle('is-active', active);
      tabButtons[i].classList.toggle('is-active', active);
      if (active) tabButtons[i].setAttribute('aria-current', 'true');
      else tabButtons[i].removeAttribute('aria-current');
    });
    counter.textContent = `${index + 1}/${total}`;
    block.classList.toggle('is-playing', playing);
    block.classList.toggle('is-paused', !playing);
    block.classList.toggle('is-static', authoring || reducedMotion.matches);
    toggle.setAttribute('aria-label', playing ? labels.heroBannerPause : labels.heroBannerPlay);
  };

  const syncVideos = () => {
    videos.forEach((video, i) => {
      if (!video) return;
      if (playing && i === index) playVideo(video);
      else if (video.dataset.loaded) video.pause();
    });
  };

  function goTo(n) {
    index = (n + total) % total;
    render();
    restartAnimations(block);
    syncVideos();
    if (playing) schedule(delay);
    else remaining = delay;
  }

  const setPlaying = (value) => {
    if (value === playing) return;
    if (value) {
      playing = true;
      schedule(remaining);
    } else {
      clearTimeout(timer);
      remaining = Math.max(0, remaining - (performance.now() - startedAt));
      playing = false;
    }
    render();
    syncVideos();
  };

  /* the placeholders are fetched on the first interaction: not on load, so the page makes no
     request (nor a 404 when the site has no sheet) before the author or visitor touches it */
  let labelsRequested = false;
  const loadLabels = () => {
    if (labelsRequested) return;
    labelsRequested = true;
    placeholderLabels(DEFAULT_LABELS).then((result) => {
      labels = result;
      applyLabels();
      render();
    });
  };
  ['pointerover', 'focusin'].forEach((type) => block.addEventListener(type, loadLabels, { once: true }));

  /* ---- events, delegated in the block ---- */
  block.addEventListener('click', (e) => {
    if (e.target.closest('.hero-banner-prev')) goTo(index - 1);
    else if (e.target.closest('.hero-banner-next')) goTo(index + 1);
    else if (e.target.closest('.hero-banner-toggle')) setPlaying(!playing);
    else {
      const tabButton = e.target.closest('.hero-banner-tab');
      if (tabButton) goTo(Number(tabButton.dataset.slideIndex));
    }
  });

  /* keyboard users: no slide changes under their focus */
  let pausedByFocus = false;
  block.addEventListener('focusin', (e) => {
    if (e.target.matches(':focus-visible') && e.target.closest('.hero-banner-controls, .hero-banner-tabs') && playing) {
      pausedByFocus = true;
      setPlaying(false);
    }
  });
  block.addEventListener('focusout', (e) => {
    if (pausedByFocus && !block.contains(e.relatedTarget)) {
      pausedByFocus = false;
      setPlaying(true);
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playing) {
      pausedByFocus = true;
      setPlaying(false);
    } else if (!document.hidden && pausedByFocus) {
      pausedByFocus = false;
      setPlaying(true);
    }
  });

  /* ---- Universal Editor: fallback instrumentation (AEM instruments on author) ---- */
  const resource = instrumentBlockFallback(block, {
    type: 'container', model: 'hero-banner', filter: 'hero-banner', label: 'Hero Banner',
  });
  if (resource) {
    slides.forEach(({
      row, media, label, headline, button,
    }, i) => {
      instrumentItemFallback(row, resource, i, { model: 'hero-banner-item', label: `Slide ${i + 1}` });
      instrumentField(media?.querySelector('picture'), 'media_image', 'media', 'Póster');
      instrumentField(media?.querySelector('video'), 'media_video', 'aem-content', 'Vídeo de fondo');
      instrumentField(label, 'copy_label', 'text', 'Etiqueta');
      instrumentField(headline, 'copy_headline', 'text', 'Titular');
      instrumentField(button, 'cta_link', 'aem-content', 'Botón');
      instrumentField(tabButtons[i].firstElementChild, 'tab_label', 'text', 'Texto de la pestaña');
    });
    instrumentField(contactLink, 'contact_link', 'aem-content', 'CTA global');
  }

  /* ---- first render: the poster of the first slide is the LCP; the video starts after it ---- */
  applyLabels();
  render();
  if (playing) {
    schedule(delay);
    const poster = slides[0]?.media?.querySelector('img');
    const start = () => syncVideos();
    if (!poster || poster.complete) start();
    else {
      poster.addEventListener('load', start, { once: true });
      poster.addEventListener('error', start, { once: true });
    }
  }
}
