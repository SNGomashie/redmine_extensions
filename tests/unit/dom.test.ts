// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { h } from '../../src/lib/dom';

describe('h()', () => {
  it('builds an element with attributes, properties and children', () => {
    const el = h('p', { class: 'a b', id: 'x', 'data-k': 'v' }, 'text ', h('em', {}, 'em'));
    expect(el.tagName).toBe('P');
    expect(el.className).toBe('a b');
    expect(el.id).toBe('x');
    expect(el.dataset['k']).toBe('v');
    expect(el.textContent).toBe('text em');
  });

  it('adds text children as text, never as markup', () => {
    const el = h('div', {}, '<b>bold</b>');
    expect(el.querySelector('b')).toBeNull();
    expect(el.textContent).toBe('<b>bold</b>');
  });

  it('skips null, undefined and false attributes and children', () => {
    const el = h('input', { type: 'text', disabled: false, required: true, title: undefined }, null);
    expect(el.hasAttribute('disabled')).toBe(false);
    expect(el.getAttribute('required')).toBe('');
    expect(el.hasAttribute('title')).toBe(false);
    expect(el.childNodes.length).toBe(0);
  });

  it('attaches event listeners from on* functions', () => {
    let clicks = 0;
    const el = h('button', { onclick: () => clicks++ });
    el.click();
    expect(clicks).toBe(1);
    expect(el.hasAttribute('onclick')).toBe(false);
  });
});
