// h(): the DOM builder. Text children become text nodes, never markup.

type Attr = string | number | boolean | null | undefined | ((event: Event) => unknown);
type Child = Node | string | null | undefined | false;

/**
 * Creates an element. `on<event>` functions become listeners; `true` sets an empty attribute; `false`, `null` and
 * `undefined` are skipped.
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, Attr> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (typeof value === 'function') {
      if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
      continue;
    }
    el.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child);
  }
  return el;
}
