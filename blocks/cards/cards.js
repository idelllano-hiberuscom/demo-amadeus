import { createOptimizedPicture } from '../../scripts/aem.js';
import { moveInstrumentation } from '../../scripts/scripts.js';
import {
  placeholderLabels, instrumentBlockFallback, instrumentItemFallback, instrumentField,
} from '../../scripts/eds-ai-utils.js';

const DEFAULT_LABELS = {
  cardsPrevious: 'Anterior',
  cardsNext: 'Siguiente',
};

/** Dots shown at once in the carousel paginator (the active one stays inside the window). */
const MAX_DOTS = 3;

/**
 * The link of a "link" cell: a cell without picture whose only content is an anchor.
 * @param {Element} cell
 * @returns {?HTMLAnchorElement}
 */
function getCellLink(cell) {
  const link = cell.querySelector('a[href]');
  if (!link || cell.querySelector('picture')) return null;
  return cell.textContent.trim() === link.textContent.trim() ? link : null;
}

/**
 * Re-optimizes the delivered picture in place (the original picture and img nodes are kept).
 * @param {Element} picture
 */
function optimizePicture(picture) {
  const img = picture.querySelector('img');
  if (!img) return;
  const optimized = createOptimizedPicture(img.src, img.alt, false, [{ width: '750' }]);
  picture.querySelectorAll('source').forEach((source) => source.remove());
  optimized.querySelectorAll('source').forEach((source) => picture.insertBefore(source, img));
  img.src = optimized.querySelector('img').src;
  img.loading = 'lazy';
  img.decoding = 'async';
}

/**
 * Slider behaviour of the `carousel` variant: viewport, previous / next buttons and dots.
 * @param {Element} block
 * @param {HTMLUListElement} ul list of cards, already inside the block
 * @param {boolean} editing true when Universal Editor instruments the block: every card
 *   stays reachable (no `inert`)
 */
function setupCarousel(block, ul, editing) {
  const viewport = document.createElement('div');
  viewport.className = 'cards-carousel-viewport';
  block.append(viewport);
  viewport.append(ul);

  const nav = document.createElement('div');
  nav.className = 'cards-carousel-nav';
  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'cards-carousel-button cards-carousel-prev';
  prev.setAttribute('aria-label', DEFAULT_LABELS.cardsPrevious);
  const dots = document.createElement('div');
  dots.className = 'cards-carousel-dots';
  dots.setAttribute('aria-hidden', 'true');
  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'cards-carousel-button cards-carousel-next';
  next.setAttribute('aria-label', DEFAULT_LABELS.cardsNext);
  nav.append(prev, dots, next);
  block.append(nav);

  let index = 0;

  /** Cards per view are read from the layout, so CSS stays the only source of breakpoints. */
  const measure = () => {
    const slides = [...ul.children];
    const gap = parseFloat(getComputedStyle(ul).columnGap) || 0;
    const width = slides[0].getBoundingClientRect().width || 1;
    const perView = Math.max(1, Math.round((viewport.clientWidth + gap) / (width + gap)));
    return {
      slides, step: width + gap, positions: Math.max(1, slides.length - perView + 1), perView,
    };
  };

  const update = () => {
    const {
      slides, step, positions, perView,
    } = measure();
    index = Math.min(index, positions - 1);
    ul.style.transform = `translateX(${-index * step}px)`;
    slides.forEach((slide, i) => {
      slide.toggleAttribute('inert', !editing && (i < index || i >= index + perView));
    });

    while (dots.children.length < positions) {
      const dot = document.createElement('span');
      dot.className = 'cards-carousel-dot';
      dots.append(dot);
    }
    while (dots.children.length > positions) dots.lastElementChild.remove();
    const start = Math.max(0, Math.min(index - 1, positions - MAX_DOTS));
    [...dots.children].forEach((dot, i) => {
      dot.classList.toggle('is-active', i === index);
      dot.classList.toggle('is-hidden', i < start || i >= start + MAX_DOTS);
    });
    nav.classList.toggle('is-single', positions < 2);
  };

  const go = (target) => {
    const { positions } = measure();
    index = (target + positions) % positions;
    update();
  };
  prev.addEventListener('click', () => go(index - 1));
  next.addEventListener('click', () => go(index + 1));

  // CSS may load after decorate(): measure again when the viewport or a card changes size
  const observer = new ResizeObserver(update);
  observer.observe(viewport);
  observer.observe(ul.firstElementChild);

  // site texts only on the first interaction: no request (nor 404) when nobody uses the arrows
  const loadLabels = () => placeholderLabels(DEFAULT_LABELS).then((labels) => {
    prev.setAttribute('aria-label', labels.cardsPrevious);
    next.setAttribute('aria-label', labels.cardsNext);
  });
  ['pointerenter', 'focusin'].forEach((type) => nav.addEventListener(type, loadLabels, { once: true }));
}

/**
 * Cards block (xwalk). Variant `carousel`: slider with arrows and dots.
 * UE instrumentation: Hecha (POC, eds-developer)
 *
 * DOM de entrada (matriz EDS, §3b del contrato; un item por fila):
 *   div.cards[.carousel]
 *     └── div (fila / item card) ×N
 *           ├── div ← <picture><img alt=imageAlt></picture>     (image + imageAlt)
 *           ├── div ← <p>etiqueta</p><p><strong>título</strong></p><p>fecha</p><p>autor</p>  (text)
 *           └── div ← <a href=link> (opcional: la tarjeta entera es clicable)
 *
 * @param {Element} block The block element
 */
export default function decorate(block) {
  const carousel = block.classList.contains('carousel');
  const editing = Boolean(block.dataset.aueResource);
  const resource = instrumentBlockFallback(block, {
    type: 'container', model: null, filter: 'cards', label: 'Cards',
  });

  /* change to ul, li */
  const ul = document.createElement('ul');
  [...block.children].forEach((row, i) => {
    const li = document.createElement('li');
    moveInstrumentation(row, li);
    instrumentItemFallback(li, resource, i, { model: 'card', label: 'Card' });
    while (row.firstElementChild) li.append(row.firstElementChild);
    row.remove();

    [...li.children].forEach((div) => {
      const link = getCellLink(div);
      if (div.children.length === 1 && div.querySelector('picture')) {
        div.className = 'cards-card-image';
        if (resource) instrumentField(div.querySelector('img'), 'image', 'media', 'Image');
      } else if (link) {
        div.className = 'cards-card-link';
        if (resource) instrumentField(div, 'link', 'aem-content', 'Link');
      } else {
        div.className = 'cards-card-body';
        if (resource) instrumentField(div, 'text', 'richtext', 'Text');
      }
    });

    // the whole card is the link: its accessible name is the title the author wrote
    const link = li.querySelector('.cards-card-link a[href]');
    const title = li.querySelector('.cards-card-body :is(h1, h2, h3, h4, h5, h6, strong)');
    if (link && title) link.setAttribute('aria-label', title.textContent.trim());
    // outside Universal Editor the anchor covers the card; in the editor it stays an editable field
    li.classList.toggle('is-linked', Boolean(link) && !editing);
    ul.append(li);
  });
  ul.querySelectorAll('picture').forEach(optimizePicture);
  block.append(ul);

  if (carousel && ul.firstElementChild) setupCarousel(block, ul, editing);
}
