import { icon } from "./icons.js";
import {
  availableSymbolCategories,
  categoryLabel,
  createSymbolSearchIndex,
  normalizeSymbolSearchItems,
  symbolBadgeLabel,
  symbolSearchCategory,
} from "./symbol-catalog.js";

/**
 * Command-palette-style symbol search.
 *
 * The component is intentionally decoupled from the chart and workspace: it
 * receives a neutral item list and reports the selected item through
 * `onSelect`. The host owns symbol switching, focus return targets, and feed
 * metadata. No prices or live market state belong in this UI.
 */
let instanceCount = 0;
const MAX_RESULTS = 60;

const FOCUSABLE_SELECTOR = [
  'button:not([disabled]):not([tabindex="-1"])',
  "input:not([disabled])",
  "[href]",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

function initialFor(ticker) {
  const trimmed = String(ticker ?? "").trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() : "?";
}

function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function createSymbolSearch({
  items: initialItems = [],
  search = null,
  onSelect = () => {},
  onClose = () => {},
  label = "Symbol search",
  placeholder = "Search symbol, company, or venue…",
} = {}) {
  const instance = ++instanceCount;
  const root = document.createElement("div");
  root.className = "modal symbol-search";
  root.id = instance === 1 ? "symbol-search" : `symbol-search-${instance}`;
  root.hidden = true;
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", label);

  const inputId = `${root.id}-input`;
  const chipsId = `${root.id}-chips`;
  const resultsId = `${root.id}-results`;
  const countId = `${root.id}-count`;
  root.innerHTML = `
    <div class="modal__scrim" data-symbol-search-close></div>
    <div class="symbol-search__card">
      <div class="symbol-search__search" role="search">
        <span class="symbol-search__search-icon" aria-hidden="true">${icon("search", 20)}</span>
        <input
          id="${inputId}"
          class="symbol-search__input"
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls="${resultsId}"
          aria-label="Search symbols"
          placeholder="${placeholder}"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false">
        <button type="button" class="icon-btn symbol-search__close" aria-label="Close symbol search">${icon("close", 17)}</button>
      </div>
      <div id="${chipsId}" class="symbol-search__chips" role="group" aria-label="Symbol categories"></div>
      <div id="${resultsId}" class="symbol-search__results" role="listbox" aria-label="Symbol results"></div>
      <div class="symbol-search__foot">
        <div class="symbol-search__keys" aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span>
          <span><kbd>↵</kbd> Select</span>
          <span><kbd>Esc</kbd> Close</span>
        </div>
        <span id="${countId}" class="symbol-search__count" aria-live="polite"></span>
      </div>
    </div>`;

  const card = root.querySelector(".symbol-search__card");
  const input = root.querySelector(".symbol-search__input");
  const closeButton = root.querySelector(".symbol-search__close");
  const chips = root.querySelector(".symbol-search__chips");
  const resultsEl = root.querySelector(".symbol-search__results");
  const countEl = root.querySelector(`#${countId}`);
  const logoObserver = typeof IntersectionObserver === "function"
    ? new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const logo = entry.target.querySelector("img[data-src]");
          if (!(logo instanceof HTMLImageElement)) continue;
          const src = logo.dataset.src;
          if (!src) continue;
          delete logo.dataset.src;
          logo.src = src;
          logoObserver?.unobserve(entry.target);
        }
      }, { root: resultsEl, rootMargin: "160px" })
    : null;

  let localSearch = null;
  let items = normalizeSymbolSearchItems(initialItems);
  if (!search) localSearch = createSymbolSearchIndex(items);
  let query = "";
  let category = "all";
  let results = [];
  let resultTotal = 0;
  let activeIndex = -1;
  let openState = false;
  let lastFocused = null;
  let statusText = "";

  function focusableNodes() {
    return [...card.querySelectorAll(FOCUSABLE_SELECTOR)]
      .filter((node) => !node.hidden && (node.offsetParent !== null || node === document.activeElement));
  }

  function renderChips() {
    const available = availableSymbolCategories(items);
    if (category !== "all" && !available.some((definition) => definition.id === category)) {
      category = "all";
    }
    chips.replaceChildren();
    chips.hidden = available.length === 0;
    for (const definition of available) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "symbol-search__chip";
      button.dataset.category = definition.id;
      button.textContent = definition.label;
      button.title = `${definition.label} · ${pluralize(definition.count, "symbol")}`;
      const selected = definition.id === category;
      button.classList.toggle("is-active", selected);
      button.setAttribute("aria-pressed", String(selected));
      button.addEventListener("click", () => {
        category = definition.id;
        activeIndex = 0;
        renderChips();
        renderResults();
        input.focus({ preventScroll: true });
      });
      chips.appendChild(button);
    }
  }

  function clearFilters() {
    query = "";
    category = "all";
    activeIndex = 0;
    input.value = "";
    renderChips();
    renderResults();
    input.focus({ preventScroll: true });
  }

  function renderEmptyState() {
    const empty = document.createElement("div");
    empty.className = "symbol-search__empty";
    const glyph = document.createElement("span");
    glyph.className = "symbol-search__empty-icon";
    glyph.setAttribute("aria-hidden", "true");
    glyph.innerHTML = icon("search", 22);
    const title = document.createElement("p");
    title.className = "symbol-search__empty-title";
    const hint = document.createElement("p");
    hint.className = "symbol-search__empty-hint";
    if (statusText) {
      title.textContent = statusText;
      hint.textContent = "The feed is indexing its venues. Results populate as soon as the index is ready.";
    } else if (!items.length) {
      title.textContent = "No symbols available";
      hint.textContent = "Connect a feed symbol index to start searching this workspace.";
    } else if (query.trim()) {
      title.textContent = `No matches for “${query.trim()}”`;
      hint.textContent = "Try a ticker, company name, venue, or another category.";
    } else {
      title.textContent = `No ${categoryLabel(category).toLowerCase()} symbols yet`;
      hint.textContent = "Choose another category or clear the filters.";
    }
    empty.append(glyph, title, hint);
    if (items.length && (query || category !== "all")) {
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "symbol-search__clear";
      clear.textContent = "Clear filters";
      clear.addEventListener("click", clearFilters);
      empty.appendChild(clear);
    }
    resultsEl.replaceChildren(empty);
  }

  function syncActiveRow({ scroll = true } = {}) {
    const rows = [...resultsEl.querySelectorAll(".symbol-search__row")];
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      const active = index === activeIndex;
      row.classList.toggle("is-active", active);
      row.setAttribute("aria-selected", String(active));
    }
    const activeRow = rows[activeIndex];
    if (!activeRow) {
      input.removeAttribute("aria-activedescendant");
      return;
    }
    input.setAttribute("aria-activedescendant", activeRow.id);
    if (scroll) activeRow.scrollIntoView({ block: "nearest" });
  }

  function selectItem(index) {
    const item = results[index];
    if (!item) return;
    close();
    onSelect(item);
  }

  function renderResults() {
    if (!resultsEl) return;
    const page = search
      ? search({ query, category, limit: MAX_RESULTS })
      : localSearch.search({ query, category, limit: MAX_RESULTS });
    results = page.items;
    resultTotal = page.total;
    if (!results.length) {
      activeIndex = -1;
    } else if (activeIndex < 0 || activeIndex >= results.length) {
      activeIndex = 0;
    }
    logoObserver?.disconnect();
    resultsEl.replaceChildren();
    if (!results.length) {
      renderEmptyState();
    } else {
      results.forEach((item, index) => {
        const row = document.createElement("div");
        row.className = "symbol-search__row";
        row.id = `${resultsId}-option-${index}`;
        row.dataset.ticker = item.ticker;
        row.setAttribute("role", "option");
        row.setAttribute("tabindex", "-1");
        const itemCategory = symbolSearchCategory(item);
        const avatar = document.createElement("span");
        avatar.className = `symbol-search__avatar symbol-search__avatar--${itemCategory}`;
        avatar.setAttribute("aria-hidden", "true");
        const fallback = document.createElement("span");
        fallback.className = "symbol-search__avatar-fallback";
        fallback.textContent = initialFor(item.ticker);
        avatar.appendChild(fallback);
        if (item.iconUrl) {
          const logo = document.createElement("img");
          logo.alt = "";
          logo.loading = "lazy";
          logo.decoding = "async";
          logo.dataset.src = item.iconUrl;
          logo.addEventListener("load", () => {
            fallback.remove();
            avatar.classList.add("has-icon");
          });
          logo.addEventListener("error", () => logo.remove());
          avatar.appendChild(logo);
          if (logoObserver) logoObserver.observe(avatar);
          else {
            logo.src = item.iconUrl;
            delete logo.dataset.src;
          }
        }
        const copy = document.createElement("span");
        copy.className = "symbol-search__copy";
        const ticker = document.createElement("span");
        ticker.className = "symbol-search__ticker";
        ticker.textContent = item.ticker;
        const name = document.createElement("span");
        name.className = "symbol-search__name";
        name.textContent = item.name || item.ticker;
        copy.append(ticker, name);
        const meta = document.createElement("span");
        meta.className = "symbol-search__meta";
        const venue = item.exchange || item.provider;
        if (venue) {
          const exchange = document.createElement("span");
          exchange.className = "symbol-search__exchange";
          exchange.textContent = venue;
          meta.appendChild(exchange);
        }
        const badge = document.createElement("span");
        badge.className = "symbol-search__badge";
        badge.textContent = symbolBadgeLabel(item);
        meta.appendChild(badge);
        row.append(avatar, copy, meta);
        row.addEventListener("click", () => selectItem(index));
        resultsEl.appendChild(row);
      });
    }
    const filtered = Boolean(query.trim()) || (category !== "all" && category !== "");
    const noun = filtered ? ["match", "matches"] : ["symbol", "symbols"];
    const countText = !items.length
      ? "No symbols"
      : resultTotal > results.length
        ? `${results.length} of ${pluralize(resultTotal, noun[0], noun[1])}`
        : pluralize(resultTotal, noun[0], noun[1]);
    countEl.textContent = statusText || countText;
    syncActiveRow();
  }

  function moveActive(delta) {
    if (!results.length) return;
    activeIndex = (activeIndex + delta + results.length) % results.length;
    syncActiveRow();
  }

  function close({ restoreFocus = true } = {}) {
    if (!openState) return;
    openState = false;
    root.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    const target = lastFocused;
    lastFocused = null;
    if (restoreFocus && target && target.isConnected) target.focus({ preventScroll: true });
    onClose();
  }

  function open(seed = "") {
    const seedText = seed == null ? "" : String(seed);
    if (openState) {
      if (seedText) {
        query = seedText;
        category = "all";
        activeIndex = 0;
        input.value = seedText;
        renderChips();
        renderResults();
      }
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
      return;
    }
    lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (lastFocused && root.contains(lastFocused)) lastFocused = null;
    query = seedText;
    category = "all";
    activeIndex = 0;
    input.value = query;
    root.hidden = false;
    openState = true;
    input.setAttribute("aria-expanded", "true");
    renderChips();
    renderResults();
    resultsEl.scrollTop = 0;
    input.focus({ preventScroll: true });
    input.setSelectionRange(query.length, query.length);
  }

  function setStatus(nextStatus = "") {
    statusText = String(nextStatus ?? "");
    if (openState) renderResults();
  }

  function setItems(nextItems) {
    items = normalizeSymbolSearchItems(nextItems);
    if (!search) localSearch = createSymbolSearchIndex(items);
    if (category !== "all" && !availableSymbolCategories(items).some((definition) => definition.id === category)) {
      category = "all";
    }
    if (activeIndex >= items.length) activeIndex = 0;
    // Building a 13k-row result list while the dialog is hidden blocks first
    // paint. Render on open instead; open() already calls both renderers.
    if (openState) {
      renderChips();
      renderResults();
    }
  }

  function onKeyDown(event) {
    if (!openState || event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      moveActive(1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      moveActive(-1);
      return;
    }
    if (event.key === "Enter") {
      if (event.target !== input || !results.length) return;
      event.preventDefault();
      event.stopPropagation();
      selectItem(activeIndex);
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = focusableNodes();
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const currentIndex = focusable.indexOf(document.activeElement);
    if (event.shiftKey) {
      if (currentIndex <= 0) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      }
    } else if (currentIndex === -1 || currentIndex === focusable.length - 1) {
      event.preventDefault();
      first.focus({ preventScroll: true });
    }
  }

  input.addEventListener("input", () => {
    query = input.value;
    activeIndex = 0;
    renderResults();
  });
  root.addEventListener("keydown", onKeyDown);
  closeButton.addEventListener("click", () => close());
  root.querySelector("[data-symbol-search-close]").addEventListener("click", () => close());

  return {
    root,
    open,
    close,
    setItems,
    setStatus,
    focus() {
      input.focus({ preventScroll: true });
    },
    get isOpen() {
      return openState;
    },
    get query() {
      return query;
    },
    get items() {
      return items.slice();
    },
  };
}
