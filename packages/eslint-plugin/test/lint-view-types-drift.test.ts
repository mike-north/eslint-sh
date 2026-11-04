/**
 * Drift guard for issue #203, criterion 1: the lint-view node types are
 * derived from sh-ast's generated interfaces, and this test fails when they
 * stop describing what the runtime projection (which is driven by sh-ast's
 * `SYNTAX_SCHEMA`) actually produces.
 *
 * It reads the derived types back with the TypeScript checker and compares
 * them with the schema, record by record and field by field:
 * - the set of node types is exactly the schema's set of records;
 * - each node has `type`, `range`, `loc` and one lowercase key per non-position
 *   field, and nothing else;
 * - a field is optional exactly when it is a single child that may be nil
 *   upstream (the projection omits the key), and a slice is always an array;
 * - scalar kinds map to `string`, `boolean` and number-valued operators;
 * - a child's possible node types are exactly the concrete alternatives the
 *   schema lists for that field's upstream type.
 *
 * Together with the types being computed (not copied) from sh-ast's
 * interfaces, an mvdan/sh upgrade cannot leave rule authors with stale types
 * without this test, `pnpm build`, or a rule that reads a removed field
 * failing.
 */
import { SYNTAX_INTERFACES, SYNTAX_SCHEMA, parseWithPositionsSync } from 'sh-ast';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { adaptSyntaxFile, walkShell } from '../src/language/syntax-view.js';
import { typeFixtureProgram } from './type-fixture.js';

const program = typeFixtureProgram('lint-view-map.ts');
const checker = program.getTypeChecker();

/** The `InspectedNodeMap` alias's type. */
function inspectedMap(): ts.Type {
  const source = program.getSourceFile(
    program.getRootFileNames().find((name) => name.endsWith('lint-view-map.ts')) ?? '',
  );
  if (source === undefined) throw new Error('lint-view-map.ts is not in the program');
  for (const statement of source.statements) {
    if (ts.isTypeAliasDeclaration(statement) && statement.name.text === 'InspectedNodeMap') {
      return checker.getTypeAtLocation(statement.name);
    }
  }
  throw new Error('InspectedNodeMap is not declared');
}

/** Members of a union type, or the type itself. */
function members(type: ts.Type): ts.Type[] {
  return type.isUnion() ? type.types : [type];
}

/** The type of property `name` of `type`, or undefined when it has none. */
function propertyOf(type: ts.Type, name: string): ts.Symbol | undefined {
  return type.getProperty(name);
}

/** The string literal values of the `type` discriminator across a (union of) node type(s). */
function nodeTypeNames(type: ts.Type): string[] {
  return members(type)
    .map((member) => {
      const discriminator = propertyOf(member, 'type');
      if (discriminator === undefined) throw new Error('a child type has no `type` property');
      const literal = checker.getTypeOfSymbol(discriminator);
      if (!literal.isStringLiteral()) throw new Error('`type` is not a string literal');
      return literal.value;
    })
    .sort();
}

const nodeMap = inspectedMap();
const viewTypeOf = (name: string): ts.Type => {
  const symbol = nodeMap.getProperty(name);
  if (symbol === undefined) throw new Error(`no view type for ${name}`);
  return checker.getTypeOfSymbol(symbol);
};

describe('lint-view node types follow the runtime schema (issue #203, criterion 1)', () => {
  it('has exactly one node type per schema record', () => {
    expect(
      nodeMap
        .getProperties()
        .map((symbol) => symbol.name)
        .sort(),
    ).toEqual(Object.keys(SYNTAX_SCHEMA).sort());
  });

  describe.each(Object.entries(SYNTAX_SCHEMA))('%s', (recordName, record) => {
    const viewType = viewTypeOf(recordName);

    it('has the discriminator, position view and one lowercase key per non-position field', () => {
      const expected = [
        'type',
        'range',
        'loc',
        ...Object.entries(record.fields)
          .filter(([, field]) => field.kind !== 'position')
          .map(([fieldName]) => fieldName.toLowerCase()),
      ].sort();
      expect(
        viewType
          .getProperties()
          .map((symbol) => symbol.name)
          .sort(),
      ).toEqual(expected);
      expect(nodeTypeNames(viewType)).toEqual([recordName]);
    });

    it.each(Object.entries(record.fields).filter(([, field]) => field.kind !== 'position'))(
      'types field %s as the projection builds it',
      (fieldName, field) => {
        const symbol = propertyOf(viewType, fieldName.toLowerCase());
        if (symbol === undefined) throw new Error(`no property for ${fieldName}`);
        const isChild = field.kind === 'struct' || field.kind === 'interface';

        // The projection omits a nil single child and always builds a slice.
        const optional = (symbol.flags & ts.SymbolFlags.Optional) !== 0;
        expect(optional, 'optional only for a single nilable child').toBe(
          isChild && !field.slice && field.nullable,
        );

        const valueType = checker.getNonNullableType(checker.getTypeOfSymbol(symbol));
        if (isChild) {
          const childType = field.slice
            ? checker.getNonNullableType(
                (() => {
                  const element = valueType.getNumberIndexType();
                  if (element === undefined) throw new Error(`${fieldName} is not an array`);
                  return element;
                })(),
              )
            : valueType;
          if (!field.slice) {
            expect(
              valueType.getNumberIndexType(),
              'a single child is not an array',
            ).toBeUndefined();
          }
          const alternatives =
            field.kind === 'struct'
              ? [field.type]
              : (SYNTAX_INTERFACES[field.type ?? ''] ?? []).slice();
          expect(nodeTypeNames(childType)).toEqual(alternatives.sort());
          return;
        }

        expect(
          members(valueType).some((member) => (member.flags & ts.TypeFlags.Object) !== 0),
          'a scalar is not an object or array',
        ).toBe(false);
        if (field.kind === 'string') {
          expect(checker.typeToString(valueType)).toBe('string');
        } else if (field.kind === 'boolean') {
          expect(checker.typeToString(valueType)).toBe('boolean');
        } else {
          const numberType = checker.getNumberType();
          expect(
            members(valueType).every((member) => checker.isTypeAssignableTo(member, numberType)),
            `${fieldName} (${field.kind}) is number-valued`,
          ).toBe(true);
        }
      },
    );
  });
});

/**
 * A script touching many record kinds, so the runtime half below checks real
 * projected nodes, not only the schema, against the rules the types encode.
 */
const CORPUS = [
  '#!/bin/bash',
  '# a comment',
  'arr=(x [3]=y)',
  'a=1 b+=2 cmd "$a" ${b:-z} ${b/x/y} ${b:1:2} ${#b} $((1 + 2)) $(date) <(true) >out',
  'f() { local v=1; declare -A m; for i in 1 2; do echo "$i"; done; }',
  'while read -r l; do [[ -n $l && ! -z $l ]] && echo ok || exit 1; done < in',
  'case $x in a|b) true ;; *) false ;; esac',
  'if [ -t 0 ]; then ls; elif test 1; then pwd; else :; fi',
  'for ((i = 0; i < 3; i++)); do :; done',
  '(cd /; ls) | { cat; } &',
  'time ls; coproc cat; let x=1; echo <<EOF',
  'heredoc $a',
  'EOF',
  "echo 'single' $'ansi' {a,b} @(x|y)",
  '',
].join('\n');

describe('a real lint view has the shape the types describe (issue #203, criterion 2)', () => {
  const parsed = parseWithPositionsSync(CORPUS, { KeepComments: true });
  const root = adaptSyntaxFile(parsed.File, CORPUS, parsed.Positions);

  it('gives every node its required keys, only keys the types allow, and arrays for slices', () => {
    let visited = 0;
    walkShell(root, (node) => {
      visited += 1;
      const record = SYNTAX_SCHEMA[node.type];
      const fields = Object.entries(record.fields).filter(([, field]) => field.kind !== 'position');
      const allowed = new Set([
        'type',
        'range',
        'loc',
        ...fields.map(([name]) => name.toLowerCase()),
      ]);
      const required = [
        'type',
        'range',
        'loc',
        ...fields
          .filter(
            ([, f]) => !((f.kind === 'struct' || f.kind === 'interface') && !f.slice && f.nullable),
          )
          .map(([name]) => name.toLowerCase()),
      ];
      const actual: Record<string, unknown> = node;
      for (const key of Object.keys(actual)) {
        expect(allowed.has(key), `${node.type}.${key} is not in the types`).toBe(true);
      }
      for (const key of required) {
        expect(key in actual, `${node.type}.${key} is required by the types`).toBe(true);
      }
      for (const [name, field] of fields) {
        if (field.slice && (field.kind === 'struct' || field.kind === 'interface')) {
          expect(
            Array.isArray(actual[name.toLowerCase()]),
            `${node.type}.${name} is an array`,
          ).toBe(true);
        }
      }
    });
    // A guard against a corpus that parses to almost nothing.
    expect(visited).toBeGreaterThan(100);
  });
});
