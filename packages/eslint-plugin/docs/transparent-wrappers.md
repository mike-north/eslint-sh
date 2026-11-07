# Shared transparent wrappers

A transparent wrapper runs a command named in its arguments. Declare that project fact
once so every wrapper-following rule sees the same command chain:

```js
{
  settings: {
    sh: {
      transparentWrappers: ['with-retry', { names: ['audit-run'], argFlags: ['--ticket'] }],
    },
  },
}
```

Entries are non-empty names or JSON-expressible `WrapperSpec` objects. A name preserves
the known option shape of a default wrapper such as `timeout`; an unfamiliar name
takes no flags. A spec can declare `names`, `noArgFlags`, `argFlags`,
`unresolvableFlags`, `stopsChainFlags`, `positionalOperandsBeforeCommand`,
`assignmentOperands` (`shell-identifier`, `env`, or `sudo`), and `shellBuiltin`.
`names` is required and non-empty. Regex fields and functions are not accepted.
An unknown flag stops analysis rather than guessing which operand is the command.

Project specs precede each rule's built-in table, including when a project spec names a
default wrapper. Replaced names are removed from lower-priority entries while their
unrelated aliases remain available; a builtin override cannot regain utility path semantics.
Duplicate project names and malformed entries are configuration errors.
The shared network policy, for example
`settings: { sh: { networkWrapper: 'with-retry' } }`, also supplies a transparent-wrapper
fact. Overlapping names must have the same option shape; extra transparent aliases do
not become approved network wrappers. Different option shapes for shared names are
configuration errors. A network rule's `wrapper` option must agree with both the option
shape and the full approved name set of a configured shared network policy. It cannot
override that policy silently. Omitted flag lists and empty flag lists are equivalent;
object key order and flag-list order do not matter.

Both comparisons use the published matcher's effective grammar: omitted flag lists
are empty, `shellBuiltin: false` means utility matching, and
`positionalOperandsBeforeCommand: 0` consumes no positional operand. Assignment
handling uses the selected grammar; the internal legacy alias means
`shell-identifier` only when no explicit grammar was supplied. Expanded built-in
flag patterns compare by source and flags, including presence versus absence.
This is structural grammar comparison, not arbitrary regex-language equivalence.
Explicit specs remain complete replacements: a patternless `nice` spec does not
inherit the built-in numeric-priority pattern, and conflicts with the string default
when both are configured for the same name. Internal regex fields remain forbidden
in settings; the accepted JSON fields above are unchanged.

Utility wrappers invoked by absolute or relative path match by basename:
`/opt/bin/with-retry curl x` and `./bin/with-retry curl x` both run `curl`.
An explicit path spec takes precedence over a basename fallback in either list order.
Path aliases are also built for a rule's built-in table when no shared setting is present.
The written wrapper path remains a dependency in declaration harvesting. Specs with
`shellBuiltin: true` require exact names: `/tmp/command` cannot acquire the shell
builtin's semantics. Unused-declaration completeness uses the resolved table too,
without restoring overridden built-in path semantics. These are syntactic declarations; no wrapper or corpus script is
executed or inspected to infer its behavior.

Every built-in that follows wrappers reads these facts: `no-undeclared-commands`,
`no-unused-declarations`, `no-dynamic-invocation`, `no-eval`, `no-unchecked-cd`,
`no-secret-env-reads`, `no-masked-exit-status`, and the command-based compatibility
rules. `require-network-wrapper` and rules made with `createWrapperRule` do too.
Rules retain their own built-in scopes and reporting policies. `quote-expansions`
checks expansion positions directly and does not follow wrappers.

Allowed-secret-sink exemptions apply only to argument words after the final resolved
command. In `with-retry --log "$API_TOKEN" sink`, the secret is owned by the wrapper
and is checked normally, even if `sink` is approved. In
`with-retry --log audit.log sink "$API_TOKEN"`, it is an actual sink argument and can
be exempt. The same boundary applies to default wrappers such as `env -u`.

## Migration

Remove the `transparentWrappers` option from `no-undeclared-commands` and
`no-unused-declarations`, and remove `allowWrappers` from `no-dynamic-invocation`.
Move the list to `settings: { sh: { transparentWrappers: ['with-retry'] } }`.
Removed rule options fail ESLint schema validation; no per-rule override exists.

`allowWrappers` added checks: it made the rule follow the wrapper and report a
dynamic operand such as `with-retry "$cmd"`. Moving its list preserves that check
and makes every other wrapper-following rule see it too. To suppress a dynamic
dispatcher, use `allowInFunctions` or a justified ESLint disable comment.

Findings can change on unchanged scripts once project wrappers are configured:
wrapped `eval`, unchecked `cd`, dynamic invocations, compatibility features, and
unwrapped network commands become visible. An allowed secret sink behind a project
wrapper can become recognized, and incomplete usage behind a wrapper can prevent an
unsafe unused-declaration fix.

## Rule packs

Call `resolveTransparentWrappers(context, builtIns)` from a rule's `create()` and
pass its result as the analysis `transparentWrappers` table. Omit `builtIns` to use
the default table. The resolver composes shared facts with that scope, validates
configuration, and adds path spellings from the linted file without mutating inputs.
Both `eslint-sh` and `@eslint-sh/eslint-plugin` export it and
`TransparentWrappersBindingContext`.
