/**
 * eds-ai-utils.js — helpers shared by the blocks of this project (EDS AI toolkit).
 *
 * Installed by `node .eds-ai/scripts/eds-utils.mjs instalar`, which never overwrites a local
 * change. Blocks import from here instead of carrying their own copy:
 *
 *   import { fetchPlaceholders, placeholderLabels, instrumentBlockFallback }
 *     from '../../scripts/eds-ai-utils.js';
 *
 * Why it exists: in the October POC every block carried its own fetchPlaceholders (with the
 * same bug), its own Universal Editor fallback instrumentation and its own `detached-N`
 * counter. Fixing one meant fixing twelve.
 */
import { toCamelCase } from './aem.js';

export const EDS_AI_UTILS_VERSION = 1;

/* ─────────────────────────── placeholders ─────────────────────────── */

const placeholderRequests = {};

/**
 * Site placeholders (`<prefix>/placeholders.json`, columns Key and Text), fetched once per
 * prefix and shared by every block of the page.
 *
 * Each key is readable as written in the sheet AND in camelCase (aem.js toCamelCase):
 *   "closeDialog"  → closeDialog, closedialog
 *   "Close dialog" → "Close dialog", closeDialog
 * toCamelCase alone lowercases a key that is already camelCase (closeDialog → closedialog), so
 * a block that looked up `closeDialog` never found it: that was the POC bug. aem.js of the
 * current boilerplate no longer ships fetchPlaceholders; the old one only kept the camelCase key.
 *
 * Any failure (404 locally, network) resolves to an empty object: callers keep their fallback.
 * @param {string} [prefix] locale folder, e.g. '/es'; '' for the site root
 * @returns {Promise<Object<string, string>>}
 */
export function fetchPlaceholders(prefix = '') {
  const folder = prefix.replace(/\/+$/, '');
  if (!placeholderRequests[folder]) {
    placeholderRequests[folder] = fetch(`${folder}/placeholders.json`)
      .then((response) => (response.ok ? response.json() : {}))
      .then((json) => {
        const placeholders = {};
        (json.data || []).forEach((row) => {
          const key = row.Key ?? row.key;
          const text = row.Text ?? row.text;
          if (!key || text === undefined || text === null || text === '') return;
          placeholders[key] = text;
          const camel = toCamelCase(key);
          if (!(camel in placeholders)) placeholders[camel] = text;
        });
        return placeholders;
      })
      .catch(() => ({}));
  }
  return placeholderRequests[folder];
}

/**
 * The block labels with the site texts over the fallbacks: a copy of `fallback` where each key
 * the sheet defines (as written or in camelCase) takes the site text.
 * @param {Object<string, string>} fallback labels in the code, keyed as in the sheet
 * @param {string} [prefix] locale folder
 * @returns {Promise<Object<string, string>>}
 */
export async function placeholderLabels(fallback, prefix = '') {
  const placeholders = await fetchPlaceholders(prefix);
  return Object.fromEntries(Object.entries(fallback)
    .map(([key, text]) => [key, placeholders[key] ?? placeholders[toCamelCase(key)] ?? text]));
}

/* ─────────────────── Universal Editor fallback instrumentation ─────────────────── */

const detachedCounts = {};
const resources = new WeakMap();

/**
 * Resource of a block that AEM did not instrument (local drafts, preview), for the fallback
 * instrumentation. One per block and stable if the block is decorated twice:
 * `urn:aemconnection:<path>#<name>-<n>`, n being its position among the blocks of that name on
 * the page, or `<name>-detached-<n>` for a block decorated before it is attached to the
 * document (fragments): its position is -1 and it would take the resource of the first block.
 * @param {Element} block
 * @param {string} [name] block name (data-block-name, set by aem.js)
 * @returns {string}
 */
export function fallbackResource(block, name = block.dataset.blockName || block.classList[0]) {
  if (resources.has(block)) return resources.get(block);
  const position = [...document.querySelectorAll(`[data-block-name="${name}"]`)].indexOf(block);
  let suffix = position;
  if (position < 0) {
    detachedCounts[name] = (detachedCounts[name] || 0) + 1;
    suffix = `detached-${detachedCounts[name]}`;
  }
  const resource = `urn:aemconnection:${window.location.pathname}#${name}-${suffix}`;
  resources.set(block, resource);
  return resource;
}

/**
 * Sets data-aue-* attributes only where they are missing: never over what AEM delivers on the
 * author instance. Keys without the prefix:
 * { resource, type, model, filter, label, prop, behavior }.
 * null and undefined values are skipped.
 * @param {Element} element
 * @param {Object<string, string>} attributes
 */
export function setAue(element, attributes) {
  if (!element) return;
  Object.entries(attributes).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    const prop = `aue${key[0].toUpperCase()}${key.slice(1)}`;
    if (!element.dataset[prop]) element.dataset[prop] = value;
  });
}

/**
 * Fallback instrumentation of the block itself, only when AEM has not instrumented it. Fields
 * and items are instrumented only if this returns a resource: on author, AEM already did it.
 * @param {Element} block
 * @param {object} [options]
 * @param {string} [options.name] block name
 * @param {string} [options.type] 'component' or 'container'
 * @param {?string} [options.model] model id (null to leave it out, as a container without model)
 * @param {string} [options.filter] filter id, for containers
 * @param {string} [options.label]
 * @param {string} [options.behavior]
 * @returns {?string} the resource used, or null when AEM already instrumented the block
 */
export function instrumentBlockFallback(block, {
  name = block.dataset.blockName || block.classList[0],
  type = 'component',
  model = name,
  filter,
  label,
  behavior,
} = {}) {
  if (block.dataset.aueResource) return null;
  const resource = fallbackResource(block, name);
  setAue(block, {
    resource, type, model, filter, label, behavior,
  });
  return resource;
}

/**
 * One item of a container instrumented by the fallback: `<block resource>/item-<index>`.
 * @param {Element} item
 * @param {?string} blockResource what instrumentBlockFallback returned (null: nothing to do)
 * @param {number} index
 * @param {{model?: string, label?: string, type?: string}} [options]
 */
export function instrumentItemFallback(item, blockResource, index, {
  model, label, type = 'component',
} = {}) {
  if (!blockResource || !item) return;
  setAue(item, {
    resource: `${blockResource}/item-${index}`, type, model, label,
  });
}

/**
 * One editable field: data-aue-prop (the `name` of the field in the model), type and label.
 * @param {?Element} element
 * @param {string} prop
 * @param {string} type text, richtext, media, aem-content…
 * @param {string} [label]
 */
export function instrumentField(element, prop, type, label) {
  setAue(element, { prop, type, label });
}
