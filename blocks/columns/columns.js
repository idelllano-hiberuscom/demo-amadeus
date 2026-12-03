import { instrumentBlockFallback, setAue } from '../../scripts/eds-ai-utils.js';

/**
 * Whether a link points to an mp4 file (query string and hash are ignored).
 * @param {HTMLAnchorElement} link
 * @returns {boolean}
 */
function isVideoLink(link) {
  try {
    return new URL(link.href, window.location.href).pathname.toLowerCase().endsWith('.mp4');
  } catch {
    return false;
  }
}

/**
 * Adds a muted, looping, inline <video> next to a link to an mp4 file. The link stays in the
 * DOM (hidden) so the author's content is not lost and the cell is still editable.
 * @param {HTMLAnchorElement} link
 * @returns {?HTMLVideoElement} the video, or null if the link is not alone in its paragraph
 */
function addVideo(link) {
  const wrapper = link.parentElement;
  if (wrapper.tagName !== 'P' || wrapper.textContent.trim() !== link.textContent.trim()) return null;

  const video = document.createElement('video');
  video.autoplay = true;
  video.loop = true;
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('muted', '');
  video.setAttribute('aria-label', link.textContent.trim());
  // MOCK (POC): the portal's videos are not in our DAM; its authored DAM path is played from the portal
  const { pathname } = new URL(link.href, window.location.href);
  const fromPortal = pathname.startsWith('/content/dam/amadeuswebevo/');
  video.src = fromPortal ? `https://amadeus.com${pathname}` : link.href;

  wrapper.classList.add('columns-video');
  wrapper.prepend(video);
  link.hidden = true;
  video.play()?.catch(() => { /* autoplay blocked: the poster frame stays */ });
  return video;
}

/**
 * Columns Block — AEM Edge Delivery Services (xwalk)
 * UE instrumentation: Hecha (POC, eds-developer) — AEM instruments the block on author; the
 * fallback only acts where it did not.
 *
 * DOM de entrada (matriz EDS, §3b del contrato):
 *   columns [stats | promo-media]
 *     └── div (fila)
 *           └── div (celda) ← contenido por defecto: p / h2 / p>picture / p>a (botón)
 *   stats:       filas de 4 celdas: <p>número</p> + <p>etiqueta</p>
 *   promo-media: 2 celdas; una con <h2> + <p> + <p><picture> + botón, otra con <p><a href="*.mp4">
 *                (se convierte en <video autoplay muted loop playsinline>) + <h2> + <p> + botón
 *
 * @param {Element} block - Root element of the block
 */
export default function decorate(block) {
  const cols = [...block.firstElementChild.children];
  block.classList.add(`columns-${cols.length}-cols`);

  // setup image columns
  [...block.children].forEach((row) => {
    [...row.children].forEach((col) => {
      const pic = col.querySelector('picture');
      if (pic) {
        const picWrapper = pic.closest('div');
        if (picWrapper && picWrapper.children.length === 1) {
          // picture is only content in column
          picWrapper.classList.add('columns-img-col');
        }
      }
    });
  });

  if (block.classList.contains('promo-media')) {
    [...block.children].forEach((row) => {
      [...row.children].forEach((cell) => {
        cell.querySelectorAll('picture').forEach((pic) => {
          if (pic.parentElement.tagName === 'P') pic.parentElement.classList.add('columns-pic');
        });

        // a lone link is the cell's button; a link to an mp4 file becomes the cell's video
        cell.querySelectorAll('p > a[href]').forEach((link) => {
          if (isVideoLink(link)) {
            if (addVideo(link)) cell.classList.add('columns-video-col');
          } else if (!link.classList.contains('button') && link.parentElement.children.length === 1
            && link.parentElement.textContent.trim() === link.textContent.trim()) {
            link.classList.add('button', 'primary');
            link.parentElement.classList.add('button-wrapper');
          }
        });
      });
    });
  }

  const resource = instrumentBlockFallback(block, {
    type: 'container', model: 'columns', filter: 'columns', label: 'Columnas',
  });
  if (resource) {
    [...block.children].forEach((row, r) => {
      [...row.children].forEach((cell, c) => {
        setAue(cell, {
          resource: `${resource}/row-${r}-cell-${c}`, type: 'container', filter: 'column', label: 'Celda',
        });
      });
    });
  }
}
