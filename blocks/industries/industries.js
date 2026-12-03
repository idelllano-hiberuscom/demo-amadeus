import {
  instrumentBlockFallback, instrumentItemFallback, instrumentField,
} from '../../scripts/eds-ai-utils.js';

/**
 * Industries Block — AEM Edge Delivery Services (xwalk)
 * UE instrumentation: Hecha (POC, eds-developer)
 *
 * DOM de entrada (matriz EDS, §3b del contrato):
 *   industries
 *     └── div ×8                  ← fila por item
 *           ├── div (col 0)       ← <p>icon</p> (carácter privado de AmadeusIconFont)
 *           └── div (col 1)       ← <p><a href="link">linkText</a></p>
 *
 * La fila pasa a ser la tesela; el enlace se estira sobre ella con CSS. Las filas (los mismos
 * nodos, con su instrumentación) se mueven a una cinta `.industries-track` dentro del bloque, que
 * hace de ventana (overflow hidden). No se duplican items: el bucle lo da la animación de la
 * cinta (200 % de ancho, desplazamiento de -50 %).
 *
 * @param {Element} block - Root element of the block
 */
export default function decorate(block) {
  const rows = [...block.children];
  const resource = instrumentBlockFallback(block, {
    type: 'container',
    model: null,
    filter: 'industries',
    label: 'Industries',
    behavior: 'component',
  });

  rows.forEach((row, index) => {
    row.classList.add('industries-item');
    const cells = [...row.children];
    // Celdas por contenido, no por índice: AEM no emite el enlace si está vacío
    const linkCell = cells.find((cell) => cell.querySelector('a')) || cells[1];
    const iconCell = cells.find((cell) => cell !== linkCell);

    if (iconCell) {
      iconCell.classList.add('industries-icon');
      iconCell.setAttribute('aria-hidden', 'true');
    }
    if (linkCell) linkCell.classList.add('industries-text');

    const link = row.querySelector('a');
    if (link) {
      link.classList.add('industries-link');
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }

    instrumentItemFallback(row, resource, index, { model: 'industries-item', label: `Industria ${index + 1}` });
    if (resource) {
      instrumentField(iconCell?.querySelector('p') || iconCell, 'icon', 'text', 'Icono');
      instrumentField(link || linkCell, 'link', 'aem-content', 'Enlace');
    }
  });

  const track = document.createElement('div');
  track.className = 'industries-track';
  track.append(...rows);
  block.append(track);
}
