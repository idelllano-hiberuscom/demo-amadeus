/**
 * Header Block — AEM Edge Delivery Services (xwalk)
 * UE instrumentation: Hecha (POC, eds-developer): sin modelo propio, el contenido es el
 * documento /nav (se edita como página); donde se sustituye un nodo se mueve su instrumentación.
 *
 * DOM de entrada (documento /nav, 3 secciones; contrato EDS-COMP-006 §3b):
 *   sección 1 (brand)    <p><a href><picture><img alt></picture></a></p>
 *   sección 2 (sections) <ul>                                  nivel 1 (barra)
 *                          <li>Texto [<h3>Título</h3>] <ul>     items del panel de 1.er nivel
 *                            <li>[<span.icon>]Texto <ul>…       item con hijos → panel de 2.º nivel
 *                              <li><a href>Texto</a></li>       enlace
 *                              <li>Texto <ul><li><a>…          panel de 3.er nivel
 *                            </ul>
 *                            <ul><li><p><picture/></p><p><strong>Título</strong></p>
 *                                    <p>Texto</p><p><a href>Enlace</a></p></li></ul>   promos
 *                          </li>
 *                          <li><a href>Inversores</a></li>      enlace directo (sin panel)
 *                        </ul>
 *   sección 3 (tools)    <p><a href>Buscar</a></p> · <p>Español</p>
 *                        + <ul><li><a href>Inglés</a></li>…</ul>
 *
 * @param {Element} block - Root element of the block
 */
import { getMetadata } from '../../scripts/aem.js';
import { moveInstrumentation } from '../../scripts/scripts.js';
import { placeholderLabels } from '../../scripts/eds-ai-utils.js';
import { loadFragment } from '../fragment/fragment.js';

const DEFAULT_LABELS = {
  openNavigation: 'Abrir el menú',
  closeNavigation: 'Cerrar el menú',
  mainNavigation: 'Navegación principal',
  back: 'Atrás',
  languages: 'Idioma',
};

// Enlaces absolutos a otro dominio abren en pestaña nueva (como el portal); amadeus.com no.
const PORTAL_HOST = 'amadeus.com';

// A partir de 1200 px el portal muestra el megamenú; por debajo, hamburguesa con drill-down.
const isDesktop = window.matchMedia('(min-width: 1200px)');

let panelCount = 0;

/**
 * Parts of a list item: label (loose nodes, or the first paragraph when the item is made of
 * paragraphs), optional description (paragraph), optional heading (title of its panel when it
 * differs from the label) and the sub lists.
 * @param {Element} li List item
 * @returns {{sub: Element[], labelNodes: Node[], desc: Element|null, headingEl: Element|null}}
 *   parts
 */
function splitItem(li) {
  const sub = [...li.querySelectorAll(':scope > ul')];
  const paragraphs = [...li.querySelectorAll(':scope > p')];
  const headingEl = li.querySelector(':scope > :is(h1, h2, h3, h4, h5, h6)');
  const loose = [...li.childNodes].filter((n) => n.nodeType === 3 || n.tagName === 'A' || n.tagName === 'SPAN');
  const hasLooseText = loose.some((n) => n.textContent.trim());
  let labelNodes = loose;
  let desc = paragraphs[0] || null;
  if (!hasLooseText && paragraphs.length) {
    labelNodes = [...paragraphs[0].childNodes];
    desc = paragraphs[1] || null;
  }
  return {
    sub, labelNodes, desc, headingEl,
  };
}

/**
 * Plain text of a label (icons excluded).
 * @param {Node[]} nodes Label nodes
 * @returns {string} text
 */
function labelText(nodes) {
  return nodes
    .filter((n) => !(n.nodeType === 1 && n.classList.contains('icon')))
    .map((n) => n.textContent)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Moves label nodes into a new element, trimming the edges of the text nodes.
 * @param {Element} target Receiving element
 * @param {Node[]} nodes Label nodes
 */
function moveLabel(target, nodes) {
  nodes.forEach((n) => {
    if (n.nodeType === 3) {
      const text = n.nodeValue.replace(/\s+/g, ' ');
      if (!text.trim()) return;
      n.nodeValue = text;
    }
    target.append(n);
  });
  const first = target.firstChild;
  const last = target.lastChild;
  if (first && first.nodeType === 3) first.nodeValue = first.nodeValue.trimStart();
  if (last && last.nodeType === 3) last.nodeValue = last.nodeValue.trimEnd();
}

/**
 * Icons of the doc are font glyphs (AmadeusIconFont): drops the <img> that decorateIcons adds.
 * @param {Element} root Element containing icons
 */
function useIconFont(root) {
  root.querySelectorAll('span.icon img').forEach((img) => img.remove());
}

/**
 * Marks external links (other domain than the portal) to open in a new tab.
 * @param {Element} a Link
 */
function decorateLink(a) {
  try {
    const url = new URL(a.href, window.location.href);
    if (url.origin !== window.location.origin && url.hostname !== PORTAL_HOST) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.classList.add('nav-external');
    }
  } catch { /* href not parseable: left as authored */ }
}

/**
 * Panel (li) with title, description, list, back button and child menu.
 * @param {Object} cfg Panel config
 * @param {string} cfg.title Panel title
 * @param {Element|null} cfg.headingEl Authored heading to reuse as the title, or null
 * @param {Element|null} cfg.desc Description paragraph (authored) or null
 * @param {Element} cfg.list Items list
 * @param {number} cfg.level 1, 2 or 3
 * @returns {Element} panel
 */
function makePanel({
  title, headingEl, desc, list, level,
}) {
  panelCount += 1;
  const panel = document.createElement('li');
  panel.id = `nav-panel-${panelCount}`;
  panel.className = `nav-panel nav-panel-${level}`;
  panel.inert = true;

  const content = document.createElement('div');
  content.className = 'nav-panel-content';
  const titleEl = headingEl || document.createElement('div');
  titleEl.classList.add('nav-panel-title');
  if (!headingEl) titleEl.textContent = title;
  const description = desc || document.createElement('p');
  description.classList.add('nav-panel-description');
  content.append(titleEl, description, list);

  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'nav-panel-link nav-panel-back';
  back.textContent = DEFAULT_LABELS.back;
  content.append(back);
  panel.append(content);

  const childPanels = [];
  [...list.children].forEach((item) => {
    const {
      sub, labelNodes, desc: itemDesc, headingEl: itemHeading,
    } = splitItem(item);
    const link = item.querySelector(':scope > a');
    if (link) {
      link.classList.add('nav-panel-link');
      decorateLink(link);
    }
    if (sub.length) {
      const childTitle = labelText(labelNodes);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'nav-panel-link';
      moveLabel(button, labelNodes);
      item.prepend(button);
      const childList = sub[0];
      const child = makePanel({
        title: childTitle,
        headingEl: itemHeading,
        desc: itemDesc,
        list: childList,
        level: level + 1,
      });
      button.setAttribute('aria-expanded', 'false');
      button.setAttribute('aria-controls', child.id);
      childPanels.push(child);
    }
  });

  if (childPanels.length) {
    const menu = document.createElement('ul');
    menu.className = `nav-menu nav-menu-${level + 1}`;
    menu.append(...childPanels);
    panel.append(menu);
  }
  return panel;
}

/**
 * Promos of a top-level panel: li with picture, strong title, text and link.
 * @param {Element} promoList Authored promo list
 */
function decoratePromos(promoList) {
  promoList.className = 'nav-promos';
  const promos = [...promoList.children];
  promos.forEach((promo) => {
    promo.classList.add('nav-promo', promos.length > 1 ? 'nav-promo-multiple' : 'nav-promo-solo');
    const text = document.createElement('div');
    text.className = 'nav-promo-text';
    [...promo.querySelectorAll(':scope > p')].forEach((p) => {
      if (p.querySelector('picture')) {
        p.classList.add('nav-promo-image');
        const img = p.querySelector('img');
        if (img) { img.loading = 'lazy'; img.decoding = 'async'; }
      } else if (p.querySelector(':scope > strong') && !p.querySelector('a')) {
        p.classList.add('nav-promo-title');
        text.append(p);
      } else if (p.querySelector(':scope > a') && p.textContent.trim() === p.querySelector('a').textContent.trim()) {
        p.classList.add('nav-promo-link');
        decorateLink(p.querySelector('a'));
        text.append(p);
      } else {
        text.append(p);
      }
    });
    promo.append(text);
  });
}

/**
 * Builds the megamenu (panels) from the nested lists of the bar, moving the authored nodes.
 * @param {Element} navList Bar list (level 1)
 * @returns {Element|null} first level menu
 */
function buildMegamenu(navList) {
  const topPanels = [];
  [...navList.children].forEach((li) => {
    const {
      sub, labelNodes, headingEl,
    } = splitItem(li);
    const link = li.querySelector(':scope > a');
    if (link) {
      link.classList.add('nav-link');
      decorateLink(link);
      return;
    }
    const promoList = sub.find((ul) => ul.querySelector(':scope > li picture'));
    const itemList = sub.find((ul) => ul !== promoList);
    const title = labelText(labelNodes);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'nav-link';
    const label = document.createElement('span');
    label.className = 'nav-link-label';
    moveLabel(label, labelNodes);
    button.append(label);
    li.prepend(button);
    if (!itemList) return;
    const panel = makePanel({
      title, headingEl, desc: null, list: itemList, level: 1,
    });
    if (promoList) {
      decoratePromos(promoList);
      panel.append(promoList);
    }
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', panel.id);
    topPanels.push(panel);
  });
  if (!topPanels.length) return null;
  const menu = document.createElement('ul');
  menu.className = 'nav-menu nav-menu-1';
  menu.inert = true;
  menu.append(...topPanels);
  return menu;
}

/**
 * Closes a panel and everything below it, and resets the buttons that opened them.
 * @param {Element} panel Panel
 */
function closePanel(panel) {
  panel.classList.remove('is-active');
  panel.inert = true;
  const menu = panel.parentElement;
  if (!menu.querySelector(':scope > .nav-panel.is-active')) {
    menu.classList.remove('is-active');
    menu.inert = true;
  }
  panel.querySelectorAll('.nav-panel.is-active').forEach((p) => closePanel(p));
  panel.querySelectorAll('.nav-panel-link.is-active').forEach((b) => {
    b.classList.remove('is-active');
    b.setAttribute('aria-expanded', 'false');
  });
  panel.querySelectorAll('.nav-promo-solo.is-shifted').forEach((p) => p.classList.remove('is-shifted'));
}

/**
 * Opens a panel, closing its active siblings.
 * @param {Element} panel Panel
 */
function openPanel(panel) {
  const menu = panel.parentElement;
  menu.querySelectorAll(':scope > .nav-panel.is-active').forEach((p) => {
    if (p !== panel) closePanel(p);
  });
  menu.classList.add('is-active');
  menu.inert = false;
  panel.classList.add('is-active');
  panel.inert = false;
}

/**
 * Header decoration, once the fragment is loaded.
 * @param {Element} block The header block element
 */
async function buildHeader(block) {
  const navMeta = getMetadata('nav');
  const navPath = navMeta ? new URL(navMeta, window.location).pathname : '/nav';
  const fragment = await loadFragment(navPath);
  if (!fragment) return;

  const nav = document.createElement('nav');
  nav.id = 'nav';
  while (fragment.firstElementChild) nav.append(fragment.firstElementChild);
  ['brand', 'sections', 'tools'].forEach((c, i) => {
    const section = nav.children[i];
    if (section) section.classList.add(`nav-${c}`);
  });
  useIconFont(nav);

  // brand
  const brandLink = nav.querySelector('.nav-brand a');
  if (brandLink) {
    brandLink.className = '';
    brandLink.closest('.button-container')?.classList.remove('button-container');
    const logo = brandLink.querySelector('img');
    if (logo) logo.loading = 'eager';
    // AEM solo guarda un enlace con texto: el texto del autor pasa a nombre accesible y no se pinta
    const brandText = brandLink.textContent.trim();
    if (logo && brandText) {
      brandLink.setAttribute('aria-label', brandText);
      [...brandLink.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .forEach((n) => n.remove());
    }
  }

  // bar links and megamenu
  const sections = nav.querySelector('.nav-sections');
  const navList = sections?.querySelector('ul');
  const menu = navList ? buildMegamenu(navList) : null;
  if (navList) navList.classList.add('nav-links');

  // tools: search + language selector
  const tools = nav.querySelector('.nav-tools');
  let langToggle = null;
  let langList = null;
  if (tools) {
    const wrapper = tools.querySelector('.default-content-wrapper') || tools;
    wrapper.classList.add('nav-options');
    const [search, langLabel] = [...wrapper.querySelectorAll(':scope > p')];
    langList = wrapper.querySelector(':scope > ul');
    // MOCK: «Buscar» enlaza a /es/buscar, una página que no se migra (se maqueta el enlace)
    if (search) search.classList.add('nav-search');
    if (search?.querySelector('a')) decorateLink(search.querySelector('a'));
    if (langLabel && langList) {
      const lang = document.createElement('div');
      lang.className = 'nav-lang';
      langToggle = document.createElement('button');
      langToggle.type = 'button';
      langToggle.className = 'nav-lang-toggle';
      moveInstrumentation(langLabel, langToggle);
      moveLabel(langToggle, [...langLabel.childNodes]);
      langLabel.before(lang);
      langLabel.remove(); // ya vacío: sus nodos están en el botón
      langList.classList.add('nav-lang-list');
      langList.inert = true;
      langToggle.id = 'nav-lang-toggle';
      langToggle.setAttribute('aria-expanded', 'false');
      langToggle.setAttribute('aria-controls', 'nav-lang-list');
      langList.id = 'nav-lang-list';
      lang.append(langToggle, langList);
      langList.querySelectorAll('a').forEach(decorateLink);
    }
  }

  // hamburger (below 1200 px)
  const hamburger = document.createElement('button');
  hamburger.type = 'button';
  hamburger.className = 'nav-hamburger';
  hamburger.setAttribute('aria-expanded', 'false');
  hamburger.setAttribute('aria-label', DEFAULT_LABELS.openNavigation);
  if (sections) {
    sections.id = 'nav-sections';
    hamburger.setAttribute('aria-controls', 'nav-sections');
  }
  nav.prepend(hamburger);
  nav.setAttribute('aria-label', DEFAULT_LABELS.mainNavigation);

  const overlay = document.createElement('div');
  overlay.className = 'nav-overlay';
  const navWrapper = document.createElement('div');
  navWrapper.className = 'nav-wrapper';
  navWrapper.append(overlay, nav);
  if (menu) navWrapper.append(menu);
  block.append(navWrapper);

  const topButtons = () => [...nav.querySelectorAll('.nav-sections button.nav-link')];
  const topPanels = () => (menu ? [...menu.querySelectorAll(':scope > .nav-panel')] : []);
  const drawerOpen = () => hamburger.getAttribute('aria-expanded') === 'true';
  const menuOpen = () => !!menu && menu.classList.contains('is-active');

  const syncOverlay = () => {
    const on = isDesktop.matches ? menuOpen() : drawerOpen();
    overlay.classList.toggle('is-active', on);
    document.body.style.overflowY = on ? 'hidden' : '';
  };
  const syncLinks = () => {
    // below 1200 px the bar links live in the drawer: hidden for AT while it is closed
    if (sections) sections.inert = !isDesktop.matches && !drawerOpen();
  };
  const toggleLang = (open) => {
    if (!langToggle) return;
    langToggle.setAttribute('aria-expanded', String(open));
    langList.classList.toggle('is-active', open);
    langList.inert = !open;
  };
  const closeMenus = () => {
    topPanels().forEach(closePanel);
    topButtons().forEach((b) => {
      b.classList.remove('is-active');
      b.setAttribute('aria-expanded', 'false');
    });
  };
  const toggleDrawer = (open) => {
    hamburger.setAttribute('aria-expanded', String(open));
    hamburger.classList.toggle('is-active', open);
    nav.classList.toggle('is-open', open);
    sections?.classList.toggle('is-active', open);
    tools?.classList.toggle('is-active', open);
    if (!open) closeMenus();
    syncLinks();
    syncOverlay();
  };
  const closeAll = () => {
    closeMenus();
    toggleLang(false);
    if (drawerOpen()) toggleDrawer(false);
    syncOverlay();
  };

  // Shifts the single promo to the right while a 2nd level panel covers its image
  const syncPromo = (panel) => {
    const top = panel.closest('.nav-panel-1');
    const promo = top?.querySelector(':scope > .nav-promos .nav-promo-solo');
    if (promo) promo.classList.toggle('is-shifted', !!top.querySelector('.nav-panel-2.is-active'));
  };

  nav.parentElement.addEventListener('click', (e) => {
    const { target } = e;
    if (target.closest('.nav-overlay')) { closeAll(); return; }
    const hamb = target.closest('.nav-hamburger');
    if (hamb) { toggleDrawer(!drawerOpen()); return; }
    const langBtn = target.closest('.nav-lang-toggle');
    if (langBtn) { toggleLang(langBtn.getAttribute('aria-expanded') !== 'true'); return; }

    const back = target.closest('.nav-panel-back');
    if (back) {
      const panel = back.closest('.nav-panel');
      const opener = nav.parentElement.querySelector(`[aria-controls="${panel.id}"]`);
      closePanel(panel);
      if (opener) {
        opener.classList.remove('is-active');
        opener.setAttribute('aria-expanded', 'false');
        opener.focus();
      }
      syncPromo(panel);
      syncOverlay();
      return;
    }

    const opener = target.closest('button.nav-link, button.nav-panel-link');
    if (!opener || !opener.getAttribute('aria-controls')) return;
    const panel = document.getElementById(opener.getAttribute('aria-controls'));
    const wasOpen = opener.getAttribute('aria-expanded') === 'true';
    // a sibling button that was open loses its state
    opener.closest('ul, .nav-sections')?.querySelectorAll(':scope > li > button.is-active').forEach((b) => {
      b.classList.remove('is-active');
      b.setAttribute('aria-expanded', 'false');
    });
    if (wasOpen) {
      closePanel(panel);
    } else {
      openPanel(panel);
      opener.classList.add('is-active');
      opener.setAttribute('aria-expanded', 'true');
      panel.querySelector('.nav-panel-link')?.focus({ preventScroll: true });
    }
    syncPromo(panel);
    syncOverlay();
  });

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape') return;
    const openTop = topButtons().find((b) => b.getAttribute('aria-expanded') === 'true');
    const expanded = langToggle?.getAttribute('aria-expanded') === 'true';
    closeAll();
    if (expanded) langToggle.focus();
    else if (openTop) openTop.focus();
    else if (drawerOpen()) hamburger.focus();
  });
  document.addEventListener('click', (e) => {
    if (langToggle && !e.target.closest('.nav-lang')) toggleLang(false);
  });
  isDesktop.addEventListener('change', closeAll);
  syncLinks();

  // labels from placeholders, after the first render
  placeholderLabels(DEFAULT_LABELS).then((labels) => {
    nav.setAttribute('aria-label', labels.mainNavigation);
    nav.querySelectorAll('.nav-panel-back').forEach((b) => { b.textContent = labels.back; });
    const setHamburgerLabel = () => hamburger.setAttribute('aria-label', drawerOpen() ? labels.closeNavigation : labels.openNavigation);
    setHamburgerLabel();
    new MutationObserver(setHamburgerLabel).observe(hamburger, { attributes: true, attributeFilter: ['aria-expanded'] });
  });
}

/**
 * Loads and decorates the header from the /nav fragment (megamenu of 3 levels).
 * @param {Element} block The header block element
 * @returns {Promise<void>} resolves when the nav is built
 */
export default function decorate(block) {
  return buildHeader(block);
}
