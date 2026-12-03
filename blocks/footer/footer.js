import { getMetadata } from '../../scripts/aem.js';
import { loadFragment } from '../fragment/fragment.js';

/**
 * Social networks recognised by hostname, so the glyph does not depend on the
 * (translatable) label the author types.
 */
const SOCIAL_NETWORKS = {
  'facebook.com': 'facebook',
  'instagram.com': 'instagram',
  'twitter.com': 'twitter',
  'x.com': 'twitter',
  'linkedin.com': 'linkedin',
  'youtube.com': 'youtube',
};

const DESKTOP = window.matchMedia('(min-width: 768px)');

/**
 * Reads the fragment by content (not by position): authors can omit optional parts.
 * @param {Element} fragment The loaded /footer fragment
 * @returns {object} The pieces of the footer
 */
function parseFragment(fragment) {
  const parts = {
    logo: null, label: null, languages: null, groups: [], copy: null, socials: null,
  };
  fragment.querySelectorAll('.default-content-wrapper > *').forEach((el) => {
    const group = parts.groups[parts.groups.length - 1];
    if (/^H[1-6]$/.test(el.tagName)) {
      parts.groups.push({ title: el, links: null });
    } else if (el.tagName === 'UL') {
      if (!parts.groups.length) parts.languages = el;
      else if (!group.links && !parts.copy) group.links = el;
      else parts.socials = el;
    } else if (el.querySelector('picture, img')) {
      parts.logo = el;
    } else if (!parts.groups.length) {
      parts.label = el;
    } else {
      parts.copy = el;
    }
  });
  return parts;
}

/**
 * Marks external links: new tab and a link-out icon (CSS).
 * @param {Element} root Element whose links are decorated
 */
function decorateLinks(root) {
  root.querySelectorAll('a[href]').forEach((a) => {
    if (a.origin !== window.location.origin) {
      a.classList.add('footer-link-external');
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
  });
}

/**
 * Language selector: the label becomes the button that opens the list of languages.
 * @param {Element} label The paragraph with the current language
 * @param {Element} list The list of other languages
 * @returns {Element} The selector wrapper
 */
function buildLanguage(label, list) {
  const wrapper = document.createElement('div');
  wrapper.className = 'footer-language';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'footer-language-button';
  if (label) {
    button.append(...label.childNodes);
    label.classList.add('footer-language-label');
    label.append(button);
    wrapper.append(label);
  }
  if (list) {
    list.classList.add('footer-language-list');
    list.id = 'footer-language-list';
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', list.id);
    wrapper.append(list);
  } else {
    button.disabled = true;
  }
  return wrapper;
}

/**
 * Link group: the title becomes the accordion button (mobile); the list stays as authored.
 * @param {{title: Element, links: Element}} group The authored heading and list
 * @param {number} index Position of the group
 * @returns {Element} The group wrapper
 */
function buildGroup({ title, links }, index) {
  const wrapper = document.createElement('div');
  wrapper.className = 'footer-group';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'footer-group-toggle';
  button.append(...title.childNodes);
  title.classList.add('footer-group-title');
  title.append(button);
  wrapper.append(title);
  if (links) {
    links.classList.add('footer-group-links');
    links.id = `footer-group-links-${index}`;
    button.setAttribute('aria-controls', links.id);
    wrapper.append(links);
  }
  return wrapper;
}

/**
 * Social networks: glyph by hostname, label kept for assistive technology.
 * @param {Element} list The list of social links
 */
function decorateSocials(list) {
  list.classList.add('footer-socials');
  list.querySelectorAll('a').forEach((a) => {
    const label = document.createElement('span');
    label.className = 'footer-social-label';
    label.append(...a.childNodes);
    a.setAttribute('aria-label', label.textContent.trim());
    a.append(label);
    const network = SOCIAL_NETWORKS[a.hostname.replace(/^www\./, '')];
    if (network) a.classList.add(`footer-social-${network}`);
  });
}

/**
 * Applies the viewport mode to the accordion: on desktop every list is open and the
 * title is plain text; on mobile each title is a button that folds its list.
 * @param {Element} block The footer block
 */
function syncAccordion(block) {
  block.querySelectorAll('.footer-group').forEach((group) => {
    const button = group.querySelector('.footer-group-toggle');
    const links = group.querySelector('.footer-group-links');
    if (DESKTOP.matches) {
      group.classList.remove('is-open');
      button.disabled = true;
      button.removeAttribute('aria-expanded');
      if (links) links.inert = false;
    } else {
      const open = group.classList.contains('is-open');
      button.disabled = false;
      button.setAttribute('aria-expanded', String(open));
      if (links) links.inert = !open;
    }
  });
}

/**
 * Opens or closes the language list.
 * @param {Element} wrapper The language selector
 * @param {boolean} open Target state
 */
function setLanguageOpen(wrapper, open) {
  const button = wrapper.querySelector('.footer-language-button');
  wrapper.classList.toggle('is-open', open);
  button.setAttribute('aria-expanded', String(open));
}

/**
 * Wires the accordion and the language selector with delegated listeners.
 * @param {Element} block The footer block
 */
function addInteractions(block) {
  syncAccordion(block);
  DESKTOP.addEventListener('change', () => syncAccordion(block));

  block.addEventListener('click', (e) => {
    const toggle = e.target.closest('.footer-group-toggle');
    if (toggle && !DESKTOP.matches) {
      const group = toggle.closest('.footer-group');
      group.classList.toggle('is-open');
      syncAccordion(block);
      return;
    }
    const language = block.querySelector('.footer-language');
    if (!language) return;
    if (e.target.closest('.footer-language-button')) {
      setLanguageOpen(language, !language.classList.contains('is-open'));
    } else if (!e.target.closest('.footer-language-list')) {
      setLanguageOpen(language, false);
    }
  });

  block.addEventListener('keydown', (e) => {
    const language = block.querySelector('.footer-language.is-open');
    if (e.key === 'Escape' && language) {
      setLanguageOpen(language, false);
      language.querySelector('.footer-language-button').focus();
    }
  });

  block.addEventListener('focusout', (e) => {
    const language = block.querySelector('.footer-language.is-open');
    if (language && !language.contains(e.relatedTarget)) setLanguageOpen(language, false);
  });
}

/**
 * Loads the /footer fragment and decorates it, moving the authored nodes
 * (so Universal Editor instrumentation travels with them).
 * @param {Element} block The footer block element
 */
async function buildFooter(block) {
  const footerMeta = getMetadata('footer');
  const footerPath = footerMeta ? new URL(footerMeta, window.location).pathname : '/footer';
  const fragment = await loadFragment(footerPath);
  if (!fragment) return;

  const parts = parseFragment(fragment);

  const header = document.createElement('div');
  header.className = 'footer-header';
  if (parts.logo) {
    parts.logo.classList.add('footer-logo');
    parts.logo.querySelectorAll('img').forEach((img) => {
      img.loading = 'lazy';
      img.decoding = 'async';
    });
    // AEM solo guarda un enlace con texto: el texto del autor pasa a nombre accesible y no se pinta
    parts.logo.querySelectorAll('a').forEach((a) => {
      const text = a.textContent.trim();
      if (a.querySelector('img') && text) {
        a.setAttribute('aria-label', text);
        [...a.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).forEach((n) => n.remove());
      }
    });
    header.append(parts.logo);
  }
  if (parts.label) header.append(buildLanguage(parts.label, parts.languages));

  const content = document.createElement('div');
  content.className = 'footer-content';
  const groups = document.createElement('div');
  groups.className = 'footer-groups';
  parts.groups.forEach((group, i) => groups.append(buildGroup(group, i)));
  content.append(groups);

  const bottom = document.createElement('div');
  bottom.className = 'footer-bottom';
  if (parts.copy) {
    parts.copy.classList.add('footer-copy');
    bottom.append(parts.copy);
  }
  if (parts.socials) {
    decorateSocials(parts.socials);
    bottom.append(parts.socials);
  }
  content.append(bottom);

  decorateLinks(groups);
  block.append(header, content);
  addInteractions(block);
}

/**
 * Footer block — loads /footer and lays it out as logo + language selector, link groups
 * (accordion on mobile), copyright and social networks.
 * UE instrumentation: moved with the authored nodes (the footer is edited in the /footer document).
 *
 * DOM de entrada (fragmento /footer, contrato §3b), resuelto por contenido:
 *   sección 1: <p><a><picture/></a></p> logo · <p>idioma actual</p> · <ul>otros idiomas</ul>
 *   sección 2: (<h3>título</h3><ul><li><a>enlace</a></li>…</ul>) × 6 grupos
 *   sección 3: <p>copyright</p> · <ul><li><a>red social</a></li>…</ul>
 *
 * @param {Element} block The footer block element
 * @returns {Promise<void>} Resolves when the fragment is decorated
 */
export default function decorate(block) {
  return buildFooter(block);
}
