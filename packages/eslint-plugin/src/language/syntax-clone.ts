/**
 * Deep copy of sh-ast syntax records that does not recurse once per tree level.
 *
 * `structuredClone` recurses natively, so V8 overflows its stack on a record
 * graph nested a thousand or so levels deep, such as the left-nested records of
 * a long `a && b && …` list. {@link cloneSyntax} gives the same result for the
 * values a syntax tree is made of, walking the graph with an explicit work list
 * so depth costs heap, not call stack.
 */

/** A source container paired with the empty copy awaiting its entries. */
interface IPendingCopy {
  readonly source: Record<string, unknown>;
  readonly copy: Record<string, unknown>;
}

/** Whether `value` is an ordinary object or array, the containers a syntax tree is built from. */
function isContainer(value: object): boolean {
  return Array.isArray(value) || Object.prototype.toString.call(value) === '[object Object]';
}

/**
 * Returns an independent deep copy of `value` with `structuredClone`'s
 * semantics for syntax records: plain objects and arrays are copied entry by
 * entry (own enumerable string keys, array holes and length preserved),
 * `Uint8Array` byte strings are copied into fresh memory (a `Buffer` or an
 * offset view does not share storage with the copy), a record reachable twice
 * is copied once so shared and cyclic references keep their shape, and
 * prototypes are not carried over. A function or symbol value fails with
 * `structuredClone`'s `DataCloneError`.
 *
 * Supported input is what sh-ast records contain: plain objects, arrays,
 * primitives and `Uint8Array`s. Any other object is handed to `structuredClone`
 * as a whole, so a `Map` or `Set` is copied by it (records shared with the
 * surrounding graph are duplicated) and a `Proxy` is copied as a plain object.
 *
 * No depth limit applies other than available memory.
 *
 * @internal
 */
export function cloneSyntax<T>(value: T): T {
  const copies = new Map<object, unknown>();
  // eslint-disable-next-line @api-extractor-tools/forgotten-export -- The work-list entry type is private to this function.
  const pending: IPendingCopy[] = [];

  const copyOf = (item: unknown): unknown => {
    if (typeof item === 'symbol') {
      // Same refusal, and error type, as structuredClone.
      return structuredClone(item);
    }
    if (item === null || (typeof item !== 'object' && typeof item !== 'function')) {
      return item;
    }
    const known = copies.get(item);
    if (known !== undefined) {
      return known;
    }
    let copy: unknown;
    if (typeof item === 'function' || !isContainer(item)) {
      copy = item instanceof Uint8Array ? new Uint8Array(item) : structuredClone(item);
    } else {
      const container: Record<string, unknown> = Array.isArray(item)
        ? (new Array(item.length) as unknown as Record<string, unknown>)
        : {};
      pending.push({ source: item as Record<string, unknown>, copy: container });
      copy = container;
    }
    copies.set(item, copy);
    return copy;
  };

  const root = copyOf(value);
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    for (const key of Object.keys(next.source)) {
      // defineProperty keeps a key named `__proto__` an ordinary own property.
      Object.defineProperty(next.copy, key, {
        value: copyOf(next.source[key]),
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }
  }
  return root as T;
}
