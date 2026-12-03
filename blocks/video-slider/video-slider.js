/**
 * Video Slider Block — AEM Edge Delivery Services (xwalk)
 * UE instrumentation: Hecha (POC, eds-developer)
 *
 * DOM de entrada (matriz EDS, §3b del contrato):
 *   video-slider
 *     ├── div (fila de configuración, opcional)   ← div > <p>label</p>
 *     └── div × N (un item por vídeo)
 *           ├── div (col 0) ← <p><picture>póster</picture></p> + <p>ID de YouTube</p>
 *           └── div (col 1) ← <h2>título</h2> + <p>texto…</p>
 *
 * Se decora sin destruir: cada fila pasa a ser `.video-slider-item` (todas apiladas en la misma
 * área de la rejilla; solo la activa es visible) y se añaden los controles. El iframe de YouTube
 * no existe hasta el clic en el póster.
 *
 * @param {Element} block - Root element of the block
 */
import { moveInstrumentation } from '../../scripts/scripts.js';
import {
  placeholderLabels, instrumentBlockFallback, instrumentItemFallback, instrumentField,
} from '../../scripts/eds-ai-utils.js';

const DEFAULT_LABELS = {
  videoSliderPlay: 'Reproducir vídeo',
  videoSliderPrev: 'Vídeo anterior',
  videoSliderNext: 'Vídeo siguiente',
};

const EMBED_URL = 'https://www.youtube-nocookie.com/embed/';

/**
 * ID de YouTube a partir del texto de la celda (el ID, o una URL de YouTube si el autor la pega).
 * @param {string} text
 * @returns {string}
 */
function parseYoutubeId(text) {
  const value = text.trim();
  const match = value.match(/(?:v=|youtu\.be\/|embed\/)([\w-]{11})/);
  return match ? match[1] : value;
}

/**
 * Quita el iframe de un item y devuelve el póster con su botón de play.
 * @param {Element} item
 */
function stopVideo(item) {
  const media = item.querySelector('.video-slider-media');
  if (!media || !media.classList.contains('is-playing')) return;
  media.querySelector('iframe')?.remove();
  media.classList.remove('is-playing');
  media.querySelector('.video-slider-play')?.removeAttribute('hidden');
}

/**
 * Sustituye el póster por el reproductor de YouTube (único momento en que se pide algo a YouTube).
 * @param {Element} media celda del póster
 */
function playVideo(media) {
  if (media.classList.contains('is-playing')) return;
  const { videoId, videoTitle } = media.dataset;
  const iframe = document.createElement('iframe');
  iframe.src = `${EMBED_URL}${encodeURIComponent(videoId)}?autoplay=1&rel=0`;
  iframe.title = videoTitle || '';
  iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  media.append(iframe);
  media.classList.add('is-playing');
  media.querySelector('.video-slider-play').setAttribute('hidden', '');
  iframe.focus();
}

/**
 * El título es el campo de texto `copy_title`, que AEM entrega como `<p>`; el bloque espera
 * un `<h2>`. Se sustituye el primer párrafo por un `<h2>` (con su instrumentación y sus hijos)
 * si la celda tiene título y descripción, es decir, al menos dos párrafos.
 * @param {Element} copyCell celda de texto del item
 */
function promoteTitle(copyCell) {
  if (!copyCell || copyCell.querySelector('h2')) return;
  const paragraphs = copyCell.querySelectorAll(':scope > p');
  if (paragraphs.length < 2) return;
  const [first] = paragraphs;
  const h2 = document.createElement('h2');
  moveInstrumentation(first, h2);
  h2.append(...first.childNodes);
  first.replaceWith(h2);
}

/**
 * Prepara una fila: clases, celdas por contenido, póster y botón de play.
 * @param {Element} row fila del item
 * @param {number} index posición del item
 * @returns {Element}
 */
function decorateItem(row, index) {
  row.classList.add('video-slider-item');
  const [mediaCell, copyCell] = [...row.children];
  promoteTitle(copyCell);
  const title = copyCell?.querySelector('h2');
  const titleText = title?.textContent.trim() || '';

  if (mediaCell) {
    mediaCell.classList.add('video-slider-media');
    const picture = mediaCell.querySelector('picture');
    const idParagraph = [...mediaCell.querySelectorAll('p')].find((p) => !p.querySelector('picture'));
    const videoId = idParagraph ? parseYoutubeId(idParagraph.textContent) : '';
    idParagraph?.classList.add('video-slider-id');

    const img = picture?.querySelector('img');
    if (img && !img.getAttribute('alt')) img.alt = titleText;
    if (img && index > 0) img.loading = 'lazy';
    if (img) img.decoding = 'async';

    if (videoId) {
      Object.assign(mediaCell.dataset, { videoId, videoTitle: titleText });
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'video-slider-play';
      button.setAttribute('aria-label', `${DEFAULT_LABELS.videoSliderPlay}: ${titleText}`);
      mediaCell.append(button);
    }
  }

  if (copyCell) copyCell.classList.add('video-slider-copy');
  return row;
}

/**
 * Controles anterior / contador / siguiente.
 * @returns {{controls: Element, prev: Element, next: Element, counter: Element}}
 */
function buildControls() {
  const controls = document.createElement('div');
  controls.className = 'video-slider-controls';
  const prev = document.createElement('button');
  prev.type = 'button';
  prev.className = 'video-slider-prev';
  prev.setAttribute('aria-label', DEFAULT_LABELS.videoSliderPrev);
  const counter = document.createElement('div');
  counter.className = 'video-slider-counter';
  counter.setAttribute('aria-live', 'polite');
  counter.setAttribute('aria-atomic', 'true');
  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'video-slider-next';
  next.setAttribute('aria-label', DEFAULT_LABELS.videoSliderNext);
  controls.append(prev, counter, next);
  return {
    controls, prev, next, counter,
  };
}

/**
 * Instrumentación de respaldo para Universal Editor: solo si AEM no instrumentó el bloque.
 * @param {Element} block
 * @param {Element|undefined} labelRow
 * @param {Element[]} items
 */
function instrument(block, labelRow, items) {
  const resource = instrumentBlockFallback(block, {
    type: 'container', model: 'video-slider', filter: 'video-slider', label: 'Video Slider',
  });
  if (!resource) return;
  instrumentField(labelRow?.querySelector('p'), 'label', 'text', 'Etiqueta');
  items.forEach((item, index) => {
    instrumentItemFallback(item, resource, index, {
      model: 'video-slider-item', label: `Vídeo ${index + 1}`,
    });
    instrumentField(item.querySelector('.video-slider-media picture'), 'media_image', 'media', 'Póster');
    instrumentField(item.querySelector('.video-slider-id'), 'media_youtubeId', 'text', 'ID de YouTube');
    const copy = item.querySelector('.video-slider-copy');
    instrumentField(copy?.querySelector('h2'), 'copy_title', 'text', 'Título');
    instrumentField(copy?.querySelector('h2 ~ p'), 'copy_text', 'richtext', 'Descripción');
  });
}

/**
 * Textos fijos del autor/sitio (hoja de placeholders), una vez y en la primera interacción.
 * @param {Element} block
 */
async function applyLabels(block) {
  const labels = await placeholderLabels(DEFAULT_LABELS);
  block.querySelector('.video-slider-prev')?.setAttribute('aria-label', labels.videoSliderPrev);
  block.querySelector('.video-slider-next')?.setAttribute('aria-label', labels.videoSliderNext);
  block.querySelectorAll('.video-slider-play').forEach((button) => {
    const title = button.closest('.video-slider-media')?.dataset.videoTitle || '';
    button.setAttribute('aria-label', `${labels.videoSliderPlay}: ${title}`);
  });
}

export default function decorate(block) {
  const rows = [...block.children];
  const labelRow = rows.find((row) => row.children.length === 1 && !row.querySelector('picture'));
  const itemRows = rows.filter((row) => row !== labelRow && row.children.length > 0);
  if (labelRow) labelRow.classList.add('video-slider-label');

  const items = itemRows.map(decorateItem);
  if (!items.length) return;

  const {
    controls, prev, next, counter,
  } = buildControls();
  block.append(controls);
  block.setAttribute('role', 'group');
  const labelText = labelRow?.textContent.trim();
  if (labelText) block.setAttribute('aria-label', labelText);

  let current = 0;
  const show = (index) => {
    stopVideo(items[current]);
    current = (index + items.length) % items.length;
    items.forEach((item, i) => {
      const active = i === current;
      item.classList.toggle('is-active', active);
      item.inert = !active;
    });
    counter.textContent = `${current + 1}/${items.length}`;
  };
  show(0);

  if (items.length < 2) controls.hidden = true;

  prev.addEventListener('click', () => show(current - 1));
  next.addEventListener('click', () => show(current + 1));
  controls.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') show(current - 1);
    else if (event.key === 'ArrowRight') show(current + 1);
  });
  block.addEventListener('click', (event) => {
    const button = event.target.closest('.video-slider-play');
    if (button) playVideo(button.closest('.video-slider-media'));
  });
  ['pointerover', 'focusin'].forEach((type) => {
    block.addEventListener(type, () => applyLabels(block), { once: true });
  });

  instrument(block, labelRow, items);
}
