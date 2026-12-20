/* Styled listboxes with a hidden native value model. */
(() => {
  'use strict';
  let openPicker = null;
  let nextId = 0;
  const make = (tag, cls) => {
    const element = document.createElement(tag);
    if (cls) element.className = cls;
    return element;
  };
  const norm = value => String(value || '').normalize('NFKC').toLocaleLowerCase();
  function icon(d) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    Object.entries({ class: 'ui-icon', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      'stroke-width': '1.65', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })
      .forEach(([key, value]) => svg.setAttribute(key, value));
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
  }

  window.createStudioSelect = (source, { searchable = false, searchText = '', label, keywords = () => '' } = {}) => {
    const id = 'studio-select-' + ++nextId;
    const box = make('div', 'ui-select');
    box.dataset.control = source.id;
    const trigger = make('button', 'ui-select-trigger');
    trigger.type = 'button';
    trigger.id = id + '-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', id + '-list');
    const value = make('span', 'ui-select-value');
    trigger.append(value, icon('m6 9 6 6 6-6'));
    const menu = make('div', 'ui-select-menu');
    menu.hidden = true;
    const list = make('div', 'ui-select-list');
    list.id = id + '-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', label);
    list.tabIndex = searchable ? -1 : 0;
    let input;
    if (searchable) {
      input = make('input', 'ui-select-search');
      input.type = 'search';
      input.placeholder = searchText || '搜索';
      input.setAttribute('aria-label', searchText || '搜索选项');
      input.setAttribute('role', 'combobox');
      input.setAttribute('aria-controls', list.id);
      input.setAttribute('aria-autocomplete', 'list');
      input.setAttribute('aria-expanded', 'true');
      input.autocomplete = 'off';
      menu.append(input);
    }
    menu.append(list);
    box.append(trigger, menu);
    source.after(box);
    let records = [];
    let highlighted = -1;
    let opened = false;
    const assist = input || list;

    function sync() {
      const displayed = source.selectedOptions[0]?.textContent || '请选择';
      value.textContent = displayed;
      trigger.setAttribute('aria-label', label + '：' + displayed);
      trigger.disabled = source.disabled;
      if (source.disabled && opened) close(false);
      if (opened) for (const { option, button } of records) {
        button.setAttribute('aria-selected', String(option.value === source.value));
      }
    }

    function highlight(index, scroll) {
      records[highlighted]?.button.classList.remove('is-active');
      highlighted = records.length ? Math.max(0, Math.min(index, records.length - 1)) : -1;
      const node = records[highlighted]?.button;
      if (!node) {
        assist.removeAttribute('aria-activedescendant');
        return;
      }
      node.classList.add('is-active');
      assist.setAttribute('aria-activedescendant', node.id);
      if (scroll) {
        // Limit keyboard scrolling to the picker rather than shifting the whole page.
        const nr = node.getBoundingClientRect(), lr = list.getBoundingClientRect();
        if (nr.top < lr.top) list.scrollTop -= lr.top - nr.top + 4;
        else if (nr.bottom > lr.bottom) list.scrollTop += nr.bottom - lr.bottom + 4;
      }
    }

    function choose(index) {
      const record = records[index];
      if (!record) return;
      const next = record.option.value;
      close(true);
      if (source.value !== next) {
        source.value = next;
        source.dispatchEvent(new Event('change', { bubbles: true }));
      }
      sync();
    }

    function build() {
      records = [];
      highlighted = -1;
      const fragment = document.createDocumentFragment();
      const q = norm(input?.value.trim());
      let previousGroup;
      for (const option of source.options) {
        const group = option.parentElement.tagName === 'OPTGROUP' ? option.parentElement.label : '';
        if (option.disabled || (q && !norm([option.textContent, group, keywords(option.value)].join(' ')).includes(q))) continue;
        if (group && group !== previousGroup) {
          const title = make('div', 'ui-select-group');
          title.textContent = group;
          title.setAttribute('aria-hidden', 'true');
          fragment.append(title);
        }
        previousGroup = group;
        const button = make('button', 'ui-select-option');
        const index = records.length;
        button.id = id + '-option-' + index;
        button.type = 'button';
        button.tabIndex = -1;
        button.setAttribute('role', 'option');
        button.setAttribute('aria-selected', String(option.value === source.value));
        const name = make('span');
        name.textContent = option.textContent;
        button.append(name, icon('m5 12 4 4L19 6'));
        button.addEventListener('click', () => choose(index));
        fragment.append(button);
        records.push({ option, button });
      }
      if (!records.length) {
        const empty = make('p', 'ui-select-empty');
        empty.textContent = '没有匹配的选项';
        fragment.append(empty);
      }
      list.replaceChildren(fragment);
      list.scrollTop = 0;
      highlight(Math.max(0, records.findIndex(record => record.option.value === source.value)), !q);
    }

    function place() {
      const bounds = trigger.getBoundingClientRect();
      menu.style.removeProperty('--picker-room');
      const height = menu.getBoundingClientRect().height;
      const area = window.visualViewport;
      const top = area?.offsetTop || 0;
      const bottom = top + (area?.height || innerHeight);
      const above = bounds.top - top - 12;
      const below = bottom - bounds.bottom - 12;
      const up = below < height && above > below;
      box.classList.toggle('opens-up', up);
      const chrome = height - list.getBoundingClientRect().height;
      menu.style.setProperty('--picker-room', Math.max(72, Math.floor((up ? above : below) - chrome)) + 'px');
    }

    function close(refocus) {
      if (!opened) return;
      opened = false;
      if (openPicker === close) openPicker = null;
      box.classList.remove('opens-up');
      trigger.setAttribute('aria-expanded', 'false');
      menu.hidden = true;
      if (refocus) trigger.focus({ preventScroll: true });
    }

    function open() {
      if (source.disabled) return;
      if (openPicker) openPicker(false);
      opened = true;
      openPicker = close;
      trigger.setAttribute('aria-expanded', 'true');
      menu.hidden = false;
      if (input) input.value = '';
      build();
      place();
      assist.focus({ preventScroll: true });
    }

    window.visualViewport?.addEventListener('resize', () => { if (opened) place(); });
    trigger.addEventListener('click', () => opened ? close(true) : open());
    trigger.addEventListener('keydown', event => {
      if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        if (!opened) open();
      }
    });
    box.addEventListener('focusout', event => {
      if (opened && event.relatedTarget && !box.contains(event.relatedTarget)) close(false);
    });
    menu.addEventListener('keydown', event => {
      if (['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key) ||
          (!input && ['Home', 'End', ' '].includes(event.key))) {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'ArrowDown') highlight(highlighted + 1, true);
        if (event.key === 'ArrowUp') highlight(highlighted - 1, true);
        if (event.key === 'Home') highlight(0, true);
        if (event.key === 'End') highlight(records.length - 1, true);
        if (event.key === 'Enter' || event.key === ' ') choose(highlighted);
        if (event.key === 'Escape') close(true);
      }
      if (event.key === 'Tab') close(true);
    });
    input?.addEventListener('input', () => { build(); place(); });
    document.addEventListener('pointerdown', event => {
      if (opened && !box.contains(event.target)) close(false);
    });
    document.addEventListener('scroll', event => {
      if (opened && !menu.contains(event.target)) place();
    }, true);
    window.addEventListener('resize', () => { if (opened) place(); });
    source.addEventListener('change', sync);
    new MutationObserver(sync).observe(source, { attributes: true, attributeFilter: ['disabled'], childList: true, subtree: true });
    sync();
    return { sync };
  };
})();
