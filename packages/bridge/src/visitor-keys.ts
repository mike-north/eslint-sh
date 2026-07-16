import { deepFreeze } from './deep-freeze.js';
import { STATIC_CHILD_TYPES } from './static-child-types.js';

/**
 * Extra child-bearing fields not listed in {@link STATIC_CHILD_TYPES}
 * because they hold interface-typed children — typedjson already emits a
 * `Type` discriminator for these, so the normalizer needs no static schema
 * entry, but a visitor-keys-driven traversal still needs to know they exist.
 *
 * Hand-maintained; not exhaustive over every mvdan/sh node type. Superseded
 * once the schema generator (tracked separately; see
 * design/MILESTONES.md M1) lands.
 *
 * @internal
 */
const INTERFACE_CHILD_FIELDS: Record<string, readonly string[]> = {
  Stmt: ['Cmd'],
  Word: ['Parts'],
  DblQuoted: ['Parts'],
  ParamExp: ['Repl', 'Exp', 'Slice', 'Index'],
  ArithmExp: ['X'],
  ArithmCmd: ['X'],
  LetClause: ['Exprs'],
  TestClause: ['X'],
  Assign: ['Index'],
  ArrayElem: ['Index'],
};

function fieldsFor(type: string): string[] {
  const schemaFields = Object.entries(STATIC_CHILD_TYPES[type] ?? {})
    .filter(([, childType]) => childType !== null)
    .map(([field]) => field);
  const extraFields = INTERFACE_CHILD_FIELDS[type] ?? [];
  return Array.from(new Set([...schemaFields, ...extraFields])).map((field) => field.toLowerCase());
}

/**
 * Maps each normalized node `type` to the field names (lowercased, matching
 * the normalized node shape produced by `normalize`) whose values hold
 * child nodes.
 *
 * Hand-maintained pending the schema generator tracked in
 * design/MILESTONES.md M1 (out of scope for this package). {@link walk}
 * does not depend on this table for correctness — it discovers children
 * structurally — so any gap here affects only external consumers that
 * choose to traverse via this table (e.g. a future ESLint language plugin).
 *
 * Frozen (including each per-type field-name array) so immutability of this
 * shared, module-scoped table is a contract, not just a convention any
 * importer happens to honor.
 *
 * @public
 */
export const visitorKeys: Readonly<Record<string, readonly string[]>> = deepFreeze(
  Object.fromEntries(Object.keys(STATIC_CHILD_TYPES).map((type) => [type, fieldsFor(type)])),
);
