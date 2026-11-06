# Error codes

Every deliberate project error has a stable `ESLINT_SH_` code. Match `code` to
identify a failure; human message text may change. Plain argument/configuration
errors retain their native `TypeError`, `RangeError` or `Error` prototype. Named
classes exist where callers need structured data, as listed below.

Configuration messages have the shape `<where>: <what is wrong>; received <value>.`
The path names the binding the caller wrote, including a list index when one
entry is wrong. Rule-option paths use the configured rule ID, including plugin
registration aliases; shared settings retain the canonical `settings.sh` namespace.
Nonfinite numbers are shown as `NaN`, `Infinity` or `-Infinity`, rather than `null`.
Other values use a short JSON-first rendering, with a fallback for
undefined, bigint, symbols, functions and values that cannot be serialized.
Messages are diagnostics, not a serialization format.

```js
try {
  // Configure or call a shell service.
} catch (error) {
  if (error instanceof Error && 'code' in error) {
    console.error(error.code, error.message);
  } else {
    throw error;
  }
}
```

## Project codes

| Code | Base/class | Meaning and boundary |
| --- | --- | --- |
| `ESLINT_SH_LANGUAGE_OPTION` | `TypeError` | A `languageOptions` value or combination cannot be honored. |
| `ESLINT_SH_SERVICE_OPTION` | `TypeError` | A `format options` or `createEditor options` value cannot be honored, including removed option names. |
| `ESLINT_SH_STRICT_MODE_SETTING` | `Error` | The shared `settings.sh.strictModePrologue` fact or one of its fields is malformed. |
| `ESLINT_SH_WRAPPER_CONFIG` | `TypeError` | A `createWrapperRule config` binding is malformed. |
| `ESLINT_SH_WRAPPER_SETTING` | `Error` | A shared wrapper binding or spec field is malformed. |
| `ESLINT_SH_WRAPPER_CONFLICT` | `Error` | Wrapper policies contradict each other or repeat a project name. |
| `ESLINT_SH_DECLARATION_CONVENTION` | `Error` | The declaration convention or an optional hook has the wrong shape. |
| `ESLINT_SH_DECLARATION_OUTPUT` | `Error` | A convention returns invalid declarations or a malformed hint. A hook's own exception propagates unchanged. |
| `ESLINT_SH_PATTERN_SYNTAX` | `TypeError` | A rule option is not a valid Unicode regular expression. `cause` preserves the JavaScript compiler's error. |
| `ESLINT_SH_PATTERN_REPETITION` | `TypeError` | A valid pattern nests repeating quantifiers and is refused by the documented pattern policy. |
| `ESLINT_SH_FILE_NODE` | `TypeError` | A helper requires a file associated with this adapter's parse. |
| `ESLINT_SH_CALL_NODE` | `TypeError` | A command helper requires a parsed `CallExpr` view. |
| `ESLINT_SH_WORD_NODE` | `TypeError` | A word helper requires a parsed `Word` view. A dynamic word is a normal resolution result. |
| `ESLINT_SH_COMMAND_SITE_VIEW` | `Error` | An analyzed command site has no corresponding view in the supplied file. |
| `ESLINT_SH_COMMAND_UNCERTAINTY_VIEW` | `Error` | An analysis uncertainty has no original lint view in this file; inventory mapping fails rather than dropping it. |
| `ESLINT_SH_FOREIGN_VIEW_NODE` | `TypeError` | A printed-fix helper received a view with no original syntax in this file. |
| `ESLINT_SH_SYNTAX_POSITION` | `TypeError` | A position argument does not have the required `SyntaxPos` shape. |
| `ESLINT_SH_SOURCE_INDEX` | `TypeError` | A source index is not numeric. |
| `ESLINT_SH_SOURCE_LOCATION` | `TypeError` | A source location lacks numeric line/column fields. |
| `ESLINT_SH_SOURCE_RANGE` | `RangeError` | A position is inexact, outside the source, or inside a UTF-8 character. |
| `ESLINT_SH_SYNTAX_VIEW` | `TypeError` | Upstream records and their position snapshot cannot produce a faithful lint view. This is a projection invariant failure, not a syntax diagnostic. |
| `ESLINT_SH_PRINT_ROOT` | `TypeError` | Edited syntax is missing a record type or uses an unsupported printable root. |
| `ESLINT_SH_PRINT_ENCODING` | `TypeError` | Printed bytes cannot become a UTF-8 text fix without loss. |
| `ESLINT_SH_PRINT_UNSAFE_TEXT` | `TypeError` | Edited syntax contains literal vertical tabs or form feeds the printer changes. |
| `ESLINT_SH_PACKAGE_METADATA` | `Error` | The plugin package lacks a string version. Filesystem/JSON errors keep their native identity. |
| `ESLINT_SH_FORMAT_SYNTAX` | `FormatSyntaxError` | Source is invalid for the selected dialect or cannot be formatted without known content loss. Fields: UTF-16 `offset`, `line`, `column`, UTF-8 `byteOffset`, `filename`, and original `cause`. |
| `ESLINT_SH_EDIT_INVALID_NODE` | `InvalidNodeError` | An editor argument is not a syntax node. `received` is the original value. |
| `ESLINT_SH_EDIT_FOREIGN_NODE` | `ForeignNodeError` | A node belongs to another parse. `node` is the rejected object. |
| `ESLINT_SH_EDIT_RANGE` | `RangeError` | An editor's parser snapshot supplies bounds that are not source character boundaries. No edit is queued. |
| `ESLINT_SH_EDIT_OVERLAP` | `EditOverlapError` | Two queued edits claim the same text. `first` and `second` describe the conflicting edits; no output is returned. |

## Dependency boundaries

Direct `sh-ast` and `sh-analysis` imports retain their own errors and codes without aliases. The
plugin's source helpers also preserve analysis resource/invalid-wrapper failures,
and printed replacements preserve upstream printer errors. Returning a partial
command inventory on a depth refusal would silently omit real commands.

| Dependency code | Meaning |
| --- | --- |
| `SH_AST_SYNTAX_PARSE` | Invalid shell source. `format` wraps it in `FormatSyntaxError`; `createEditor` passes it through. |
| `SH_AST_SYNTAX_LANG` | Source is invalid in the selected dialect. Same boundary as parse errors. |
| `SH_AST_SYNTAX_INPUT` | The raw parser/printer rejects an input value. High-level project option validation happens before parsing; non-option input errors pass through. |
| `SH_AST_SYNTAX_PRINT` | Printer request cannot be honored. |
| `SH_AST_SYNTAX_PRINT_PANIC` | Upstream printer failure. |
| `SH_AST_WALK_PANIC` | Upstream syntax traversal failure. |
| `SH_AST_PARSE_MAX_DEPTH` | Parser resource limit; no partial tree or formatted output is returned. |
| `SH_ANALYSIS_MAX_DEPTH` | Analysis resource limit; no partial inventory is returned. |
| `SH_ANALYSIS_RESOURCE` | Analysis-owned brace-observation copying exceeded the host stack. The error retains operation `brace-observation-copy` and its original `RangeError` cause; source helpers propagate it unchanged. |
| `SH_ANALYSIS_INVALID_WRAPPER_SPEC` | A raw analysis wrapper table or model is invalid, including non-object entries and missing array elements. Shared settings also have their own project configuration validation. |
| `SH_AST_INTERNAL` | Upstream bridge/internal failure. |

ESLint wraps errors from language-option validation in its own `TypeError`.
Direct calls to `plugin.languages.sh.validateLanguageOptions` expose the project
code on the thrown error; an ESLint configuration failure preserves that error
and its code on `cause`. Shared-setting and rule-factory errors propagate through
ESLint rule loading with their project codes intact.

The language's `parse` entry point returns ESLint fatal diagnostics rather than
throwing. Syntax diagnostics retain their source positions, resource refusals
remain resource diagnostics, and runtime failures remain distinguished from
invalid shell. ESLint's own schema errors, third-party hook exceptions and native
runtime failures are not project-owned intentional errors and keep their
existing contracts. Check each method's `@throws` for its precise boundary.
