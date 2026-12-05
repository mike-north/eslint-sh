# eslint-sh

## 0.13.1

### Patch Changes

- Updated dependencies [[`db7ced6`](https://github.com/mike-north/eslint-sh/commit/db7ced65c084e9b8a8986fb5e9c5ec726cdea7aa), [`8ab777b`](https://github.com/mike-north/eslint-sh/commit/8ab777ba26683a32aea061cb9f4232c7d0b3e046), [`47dc6ed`](https://github.com/mike-north/eslint-sh/commit/47dc6edf6c85755581bbaf4dea2cadbf1fe9da93)]:
  - @eslint-sh/eslint-plugin@0.14.0

## 0.13.0

### Minor Changes

- [#374](https://github.com/mike-north/eslint-sh/pull/374) [`5b4d8ee`](https://github.com/mike-north/eslint-sh/commit/5b4d8eee86b007df4ba6a5f64e6c5eb0f838641b) Thanks [@mike-north](https://github.com/mike-north)! - Upgrade to `sh-ast` 0.13, based on mvdan/sh 3.14.1, and use the dialect-aware word facts from `sh-analysis` 0.4. Function context frames in `getCommandInventory()` now expose a `names` array in declaration order, which is empty for anonymous functions. Update custom rules to read `frame.names` in place of `frame.name`. Command sites expose a frozen `argvFacts` array alongside `argv`, with the same original word indices.

  Built-in rules use the parsed dialect and the word's AST position. Bats uses Bash expansion rules. Custom `resolveWord()` calls use the source dialect and retain their conservative context default outside command arguments. Pass `{ context: 'assignment-value' }` to resolve an escaped assignment value like `a\ b` in `label=a\ b`. When handling propagated parser errors, match their `code`; the constructor belongs to the parser instance used by the operation.

  - `no-dynamic-invocation` matches any declared Zsh dispatcher name after quote removal, so `allowInFunctions: ['two']` covers `function one tw\o { "$@"; }`.
  - `require-tty-guard` reads descriptor and option syntax by dialect. A Bash prompt that supplies one field leaves the later descriptor visible. mksh coprocess input is recognized, and the wrapper suggestion is withheld when it could hide an invalid descriptor or option or change an observed exit status.
  - `compat/no-nounset-empty-array` uses field bounds to prove a surviving array member and recognizes inert single-field tests. The strict-mode, directory-change and masked-exit-status rules require proof that `set` ran before crediting an enabled option.
  - `compat/no-test-v` retains a proven operator across unresolved trailing fields and accounts for empty `"$@"` after a plain `set --` only across operations that cannot evaluate shell code. The wait and printf compatibility rules distinguish valid options and destination operands from rejected ones.
  - Dependency declarations and wrapper rules use a known basename when the directory is unresolved. An unresolved word with no basename can still make dependency usage incomplete.
  - `no-eval` and `no-secret-flags` honor the literal assignment-shaped tilde spelling in dash and default Zsh. The declaration-split suggestion still requires enough information to rule out changes to variable lookup.

  Strict-mode insertion is an editor suggestion. It changes shell options and can stop scripts that currently continue after an error or an unset expansion. The negative-index rule reports without offering a length-based rewrite, since array density is unproven. The POSIX source rule gives manual advice because lint cannot prove that the file will be readable. The mapfile read-loop suggestion requires a trailing here-string and intentionally changes `REPLY`.

  ### Remaining analysis limits

  The rules assume the analyzer's default shell options. For example, Zsh's literal `file(.)` and `secret(.)` after `unsetopt GLOB` can still produce a `dynamicSource` report or suppress a `secretFlag` report. `MAGIC_EQUAL_SUBST` is also outside the default Zsh model. mksh's unquoted equals signs are intentionally widened by the analyzer, so `. PATH=a:~/bin` can report and `printf '%s\n' --token TOKEN=a:~/bin` can stay quiet even when mksh passes those arguments literally.

  Bash ANSI-C Unicode escapes can occupy one field without resolving to exact text. `no-eval` still reports a locale-dependent path such as `. ./$'\u00e9'/lib.sh`. `no-secret-flags` still requires exact text to distinguish literal values from empty arguments and other flags, so `printf '%s\n' --token $'\u00e9'` can stay quiet.

### Patch Changes

- Updated dependencies [[`5b4d8ee`](https://github.com/mike-north/eslint-sh/commit/5b4d8eee86b007df4ba6a5f64e6c5eb0f838641b)]:
  - @eslint-sh/eslint-plugin@0.13.0

## 0.12.0

### Minor Changes

- [#369](https://github.com/mike-north/eslint-sh/pull/369) [`c1935be`](https://github.com/mike-north/eslint-sh/commit/c1935be31d038fc7c4c2f7a21c7f0abed8700642) Thanks [@mike-north-bot](https://github.com/mike-north-bot)! - Protect printed subtree replacements when a heredoc extends beyond the source range, and preserve literal vertical tabs and form feeds in printed fixes. Keep background assignments out of `prefer-local` and retain external command declarations when a function of the same name might not be defined at the call. Insert shebangs at byte zero with LF, and require `env` split-string syntax for multiple operands.

  Keep CRLF strict-mode prologues executable, recognize static quoted and clustered `env` split-string shebangs, isolate coprocess and disowned assignments, and reject printed replacements across interleaved heredoc headers.

- [#369](https://github.com/mike-north/eslint-sh/pull/369) [`ee03944`](https://github.com/mike-north/eslint-sh/commit/ee03944ce0aefd0b3908ca28bee8a6256e7c6389) Thanks [@mike-north-bot](https://github.com/mike-north-bot)! - Refuse printed fixes when carriage returns may change a heredoc boundary. Account for Zsh `disable -f` and variable-only `unset` when pruning dependency declarations. Recognize `env -S` shebangs with signal options or expansions in interpreter arguments.

- [#371](https://github.com/mike-north/eslint-sh/pull/371) [`6d2cbac`](https://github.com/mike-north/eslint-sh/commit/6d2cbacad76315427d6fe375ce2547d9a9a1e5f9) Thanks [@mike-north](https://github.com/mike-north)! - Recognize GNU env long-option abbreviations, nested static split strings, and environment assignments with empty or expanded names. Reject bare CRLF interpreter paths or names and escape the whitespace that the kernel retains in diagnostics.

  Apply the existing strict-mode option reader to the kernel and GNU env arguments, including flags after an unquoted carriage return. Preserve the recognized prefix before an uncertain or unrecognized argument. Withhold startup-option credit when an argument contains whitespace or when GNU env changes the working directory or overrides argv0.

  Merge equivalent nested split readings and superseded directory choices, share argument suffixes, and bound work by the original argument length with a floor that covers a 256-byte Linux shebang.

  Known limitations. The shared parser can credit options when dash rejects `-euB` or Bash `-t` or BusyBox `sh -o nolog` skips the body. Valid startup switches outside the shared syntax can end option reading before later flags, as in Bash `-O extglob -eu`. The shared fixer can emit `set -b` for `notify`, which Zsh rejects.

- [#369](https://github.com/mike-north/eslint-sh/pull/369) [`06aa0fe`](https://github.com/mike-north/eslint-sh/commit/06aa0fe21b53414fe93429d5bebb30802a5a0109) Thanks [@mike-north-bot](https://github.com/mike-north-bot)! - Keep `sh/prefer-local` diagnostics and leave scope changes to the script author. Recognize GNU `env -S` interpreters after `--argv0`, short option clusters, and expansions that leave option or assignment boundaries fixed. Reject ambiguous or unusable option operands, including unset names containing a literal `=`, and invalid signal requests. Keep unused-declaration diagnostics enabled after Bash variable-only `unset` and Zsh `disable -f` without operands.

  Recognize a bare GNU `env` interpreter path containing spaces as one operand. Use the edited line's terminator for strict-mode fixes and for TTY guard and declaration split suggestions, and keep inserted carriage returns out of shell tokens.

  Read the physical env shebang up to its first LF or NUL. Preserve blanks before NUL and pass embedded carriage returns to the split-string reader. Validate a split-string suffix after an expansion that can make an adjacent hash literal.

  Preserve a carriage return in a direct interpreter path before an optional argument on a CRLF shebang line.

  Refuse printed replacements that change carriage-return positions in the replaced text. Recognize a GNU `env -S` interpreter when a disappearing option argument leaves every option reading with the same usable executable.

- [#369](https://github.com/mike-north/eslint-sh/pull/369) [`e259026`](https://github.com/mike-north/eslint-sh/commit/e259026059498acc81e83d5ca7d0af1ad5f63ca8) Thanks [@mike-north-bot](https://github.com/mike-north-bot)! - Preserve external command declarations when `unset` or Zsh’s `unfunction` may remove a function with the same name.

### Patch Changes

- Updated dependencies [[`c1935be`](https://github.com/mike-north/eslint-sh/commit/c1935be31d038fc7c4c2f7a21c7f0abed8700642), [`ee03944`](https://github.com/mike-north/eslint-sh/commit/ee03944ce0aefd0b3908ca28bee8a6256e7c6389), [`6d2cbac`](https://github.com/mike-north/eslint-sh/commit/6d2cbacad76315427d6fe375ce2547d9a9a1e5f9), [`06aa0fe`](https://github.com/mike-north/eslint-sh/commit/06aa0fe21b53414fe93429d5bebb30802a5a0109), [`e259026`](https://github.com/mike-north/eslint-sh/commit/e259026059498acc81e83d5ca7d0af1ad5f63ca8)]:
  - @eslint-sh/eslint-plugin@0.12.0

## 0.11.0

### Minor Changes

- [#363](https://github.com/mike-north/eslint-sh/pull/363) [`09724e3`](https://github.com/mike-north/eslint-sh/commit/09724e30a3339040a8b0b8b7fb0afa722a0d3c26) Thanks [@mike-north](https://github.com/mike-north)! - Lint long flat shell command lists and arithmetic expressions, including expressions in command arguments.

### Patch Changes

- Updated dependencies [[`09724e3`](https://github.com/mike-north/eslint-sh/commit/09724e30a3339040a8b0b8b7fb0afa722a0d3c26)]:
  - @eslint-sh/eslint-plugin@0.11.0

## 0.10.1

### Patch Changes

- [#351](https://github.com/mike-north/eslint-sh/pull/351) [`17b0b00`](https://github.com/mike-north/eslint-sh/commit/17b0b0086727696f42191323444d90e49ab26a1b) Thanks [@mike-north](https://github.com/mike-north)! - Traverse shell syntax trees without recursion. Building the lint view, ESLint's traversal steps, `walkShell`, the printed-fix copy returned by `getEditableSyntax`, and the rule helpers that search a subtree now use an explicit stack, so a very long left-nested command list or arithmetic expression no longer fails with a `RangeError`.
- Updated dependencies [[`17b0b00`](https://github.com/mike-north/eslint-sh/commit/17b0b0086727696f42191323444d90e49ab26a1b)]:
  - @eslint-sh/eslint-plugin@0.10.1

## 0.10.0

### Minor Changes

- [#335](https://github.com/mike-north/eslint-sh/pull/335) [`1e71333`](https://github.com/mike-north/eslint-sh/commit/1e7133352220f7789a77cbeea60bc776e1f23091) Thanks [@mike-north](https://github.com/mike-north)! - Consume faithful syntax from sh-ast ^0.11.0 and reusable observations from the independent sh-analysis ^0.1.0 package. sh-ast 0.11.0 corrects here-document data, quoted backtick arguments and bracket words in arrays; reverse-subscript patterns keep the selected Go syntax representation, and sh-analysis reports explicit uncertainty instead of synthetic nested commands.

  Breaking: remove the `@eslint-sh/eslint-plugin/syntax`, `@eslint-sh/eslint-plugin/syntax/analyze`, `eslint-sh/syntax` and `eslint-sh/syntax/analyze` subpaths; import `sh-ast` and `sh-analysis` directly. Breaking: `ShellSourceCode#getCommandSites()` is removed; use `getCommandInventory()`, which returns `{ commands, uncertainties }` with explicit opaque execution boundaries. Report opaque executable syntax in no-dynamic-invocation and preserve declarations when execution completeness is unknown. The supported Node range is now `^22.14.0 || >=24`, the floor `sh-analysis` declares.

### Patch Changes

- Updated dependencies [[`1e71333`](https://github.com/mike-north/eslint-sh/commit/1e7133352220f7789a77cbeea60bc776e1f23091)]:
  - @eslint-sh/eslint-plugin@0.10.0

## 0.9.0

### Minor Changes

- [#324](https://github.com/mike-north/eslint-sh/pull/324) [`b29add6`](https://github.com/mike-north/eslint-sh/commit/b29add6e7abb2054d109760b69c2d3ccfb2ee61f) Thanks [@mike-north](https://github.com/mike-north)! - Add consistent replacement and additive list options for secret, TTY, and network policies.

- [#326](https://github.com/mike-north/eslint-sh/pull/326) [`57ce0bc`](https://github.com/mike-north/eslint-sh/commit/57ce0bc21abbdacd7b60e6f8877bbe93133ba3a3) Thanks [@mike-north](https://github.com/mike-north)! - Make `:command` match invocation sites, excluding assignment-only calls such as `FOO=1`; use `CallExpr` to select every call.

- [#328](https://github.com/mike-north/eslint-sh/pull/328) [`6e6fc23`](https://github.com/mike-north/eslint-sh/commit/6e6fc235b31af171d5c90ed97e4886320aed4889) Thanks [@mike-north](https://github.com/mike-north)! - Unify shared declaration reading, add position-aware source-code word resolution, and expose language classes as types only.

- [#331](https://github.com/mike-north/eslint-sh/pull/331) [`82f074a`](https://github.com/mike-north/eslint-sh/commit/82f074a128d42520034e4e74f98e68715a12491d) Thanks [@mike-north](https://github.com/mike-north)! - Add stable intentional error codes for plugin configuration, source helpers, and printed fixes.

- [#325](https://github.com/mike-north/eslint-sh/pull/325) [`1271719`](https://github.com/mike-north/eslint-sh/commit/1271719e239cb4bb6f422fb77446c1b4869a5dc2) Thanks [@mike-north](https://github.com/mike-north)! - Validate requiredOptions, share strictModePrologue settings, and keep target presets limited to target-dependent rules.

- [#330](https://github.com/mike-north/eslint-sh/pull/330) [`b777800`](https://github.com/mike-north/eslint-sh/commit/b777800def2067cd2b4b415fb35b6071a80706bf) Thanks [@mike-north](https://github.com/mike-north)! - Use sh-ast 0.10.0 for corrected here-document data, quoted backtick arguments, and bracket words in arrays, while preserving reverse-subscript command visibility and native resource refusals.

### Patch Changes

- [#251](https://github.com/mike-north/eslint-sh/pull/251) [`28a4edb`](https://github.com/mike-north/eslint-sh/commit/28a4edb851fdb94e8f53d7dde38f58ca4df82c0d) Thanks [@mike-north](https://github.com/mike-north)! - Return the plugin directly from plain CommonJS `require()`, retaining default and named helper identities with matching published types for modern Node TypeScript modes.
- Updated dependencies [[`b29add6`](https://github.com/mike-north/eslint-sh/commit/b29add6e7abb2054d109760b69c2d3ccfb2ee61f), [`57ce0bc`](https://github.com/mike-north/eslint-sh/commit/57ce0bc21abbdacd7b60e6f8877bbe93133ba3a3), [`28a4edb`](https://github.com/mike-north/eslint-sh/commit/28a4edb851fdb94e8f53d7dde38f58ca4df82c0d), [`6e6fc23`](https://github.com/mike-north/eslint-sh/commit/6e6fc235b31af171d5c90ed97e4886320aed4889), [`82f074a`](https://github.com/mike-north/eslint-sh/commit/82f074a128d42520034e4e74f98e68715a12491d), [`1271719`](https://github.com/mike-north/eslint-sh/commit/1271719e239cb4bb6f422fb77446c1b4869a5dc2), [`b777800`](https://github.com/mike-north/eslint-sh/commit/b777800def2067cd2b4b415fb35b6071a80706bf)]:
  - @eslint-sh/eslint-plugin@0.9.0

## 0.8.0

### Minor Changes

- [#313](https://github.com/mike-north/eslint-sh/pull/313) [`baab4b9`](https://github.com/mike-north/eslint-sh/commit/baab4b9f93be279ac25aa5830faeedd37d775ba2) Thanks [@mike-north](https://github.com/mike-north)! - Rename `languageOptions.shellVersion` to `languageOptions.minBashVersion` and
  `ShellSourceCode.shellVersion` to `ShellSourceCode.minBashVersion`. Migrate configs
  and custom rule reads to the new name; the old option is removed and now fails
  with migration guidance. The normalized and JSON option types use the new name.

  `minBashVersion: '3.2'` requires support for Bash 3.2 and every newer Bash, with no
  upper version limit. It is accepted only with `dialect: 'bash'` (the default) or
  `'bats'`; remove it for `posix`, `mksh` and `zsh`. The `bash-3.2` preset uses the
  new option, and compatibility diagnostics describe required support while
  preserving their portable alternatives.

- [#305](https://github.com/mike-north/eslint-sh/pull/305) [`12d5de6`](https://github.com/mike-north/eslint-sh/commit/12d5de631415a93f1f223c79a46d4ccf02e618eb) Thanks [@mike-north](https://github.com/mike-north)! - Adopt sh-ast 0.9.0, based on mvdan/sh v3.13.1 with maintained patches and built with Go 1.26.10. Unicode U+0080 and U+0081 preserve later source text; excessive native nesting produces a fatal resource-limit diagnostic without a partial tree, and flat comment runs have no comment-count limit. Pending here-document bodies attach to their original command when the operator line opens a subshell, including `( :`; command-substitution scope is unchanged.

  Command analysis follows absolute-path utility wrappers, while `command`, `exec`, and wrappers marked `shellBuiltin: true` require exact names. An executable with a builtin's basename keeps its arguments opaque, preventing false command-policy and dependency findings. Interpreter command strings remain `embedded-command`, with interpreter dependencies, explicit secret-sink allowances, declaration-splitting suggestions and configured interpreter policies preserved.

  The container entrypoint example retains absolute privilege-wrapper warnings and finds root-only commands through absolute `env`. Recommended, bash-3.2 and posix-portable findings and parser diagnostics are unchanged on the same pinned 16-project corpus. Changes to findings on hand-written fixtures and the parser minor require minor releases of both packages.

- [#302](https://github.com/mike-north/eslint-sh/pull/302) [`0802994`](https://github.com/mike-north/eslint-sh/commit/0802994c79162ff88da3ddc5abfc695d7a18877a) Thanks [@mike-north](https://github.com/mike-north)! - Avoid empty-array compatibility reports when local assignments, nounset changes, or length guards prove an expansion safe. Keep reporting when intervening calls, mutations, or execution boundaries prevent a proof.

- [#307](https://github.com/mike-north/eslint-sh/pull/307) [`58c5c98`](https://github.com/mike-north/eslint-sh/commit/58c5c980c2aa1d293694ce9da458991ba6ae649d) Thanks [@mike-north](https://github.com/mike-north)! - Refuse formatting source with literal vertical tabs or form feeds rather than changing string values, and decode byte-valued filenames in formatting errors. Do not credit strict-mode flags from relative env interpreters or space-separated --split-string shebangs; reject that long shebang form when recognizing the interpreter. Report negative hexadecimal, octal, and base-prefixed integer array indices for older Bash targets, while ignoring zero and invalid integer spellings.

  Refuse printed ESLint replacements containing literal vertical tabs or form feeds with TypeError,
  including values introduced by an edited syntax tree. Credit shell flags in GNU env's
  `--split-string=bash -eu` shebang form. The low-level `/syntax` printer remains unchanged.

- [#310](https://github.com/mike-north/eslint-sh/pull/310) [`3853345`](https://github.com/mike-north/eslint-sh/commit/3853345cc6c0d6af60f34896e7ec6952c1fde588) Thanks [@mike-north](https://github.com/mike-north)! - Make `sh/compat/no-nounset-empty-array` an explicit opt-in for the `bash-3.2` preset, reducing findings where caller or helper contracts guarantee non-empty arrays. Enable it explicitly for scripts using `set -u` on Bash below 4.4 with arrays that can really be empty. The rule and its Bash 4.4 boundary are unchanged; `posix-portable` retains its existing membership.

- [#314](https://github.com/mike-north/eslint-sh/pull/314) [`2c9c705`](https://github.com/mike-north/eslint-sh/commit/2c9c7051afabf3851b431069ce013f771f3573da) Thanks [@mike-north](https://github.com/mike-north)! - Declare project wrapper facts once with `settings: { sh: { transparentWrappers: ['with-retry'] } }`.
  Every wrapper-following rule and `createWrapperRule` now reads this shared list of names or
  JSON-expressible wrapper specs, together with the shared network wrapper. Explicit specs for
  default wrapper names take effect, and path-invoked utility wrappers are followed consistently.
  Conflicting network options/settings and contradictory shared wrapper specs fail clearly.

  Remove the per-rule `transparentWrappers` options from `no-undeclared-commands` and
  `no-unused-declarations`, and `allowWrappers` from `no-dynamic-invocation`; ESLint now rejects
  these removed options. Move their lists to the shared nested setting with no per-rule override.
  `allowWrappers` made its rule stricter by exposing dynamic wrapped commands; moving its list
  preserves those checks and extends wrapper visibility to the other rules. Use `allowInFunctions`
  or a justified ESLint disable comment if an actual allowance was intended.

  Configured project wrappers can expose new eval, unchecked-directory-change, dynamic-invocation,
  network-policy, and compatibility findings on unchanged scripts. They can also make an allowed
  secret sink recognizable and suppress unsafe unused-declaration fixes when usage is incomplete.

  Wrapper overrides also remove the lower-priority name's path semantics while retaining unrelated
  aliases. Omitted and empty flag lists are equivalent. Shared specs compare option shapes only for
  overlapping names; extra transparent aliases do not become approved network wrappers. Relative
  utility wrapper paths are followed consistently even without shared settings or in rule-pack tables.

  Explicit path specs take precedence over basename fallbacks in either configuration order.
  Unused-declaration completeness also honors the resolved wrapper table instead of restoring
  an overridden default's path semantics.

  Wrapper comparisons use the published matcher's canonical effective grammar, including
  explicit scalar defaults, assignment grammar/legacy alias semantics, and expanded built-in
  flag-pattern source/flags. Explicit specs remain complete replacements and settings remain
  JSON-only: internal regex fields are not configurable. Conflicting patternless/default specs
  fail clearly instead of silently hiding the wrapped command.

  Allowed-secret-sink exemptions now apply only to arguments after the final resolved command.
  Wrapper-owned options and operands, including those of default wrappers, remain checked
  normally and can produce new secret-read findings on unchanged scripts.

- [#312](https://github.com/mike-north/eslint-sh/pull/312) [`b965721`](https://github.com/mike-north/eslint-sh/commit/b965721dd223586bd96c4c2293bedf00642f151a) Thanks [@mike-north](https://github.com/mike-north)! - Compile every regex option with Unicode (`u`) semantics. `no-secret-flags` keeps
  case-insensitive matching (`iu`), including capitals in custom patterns;
  `no-secret-env-reads` and `prefer-local` remain case-sensitive. Unicode property
  and code point escapes now work consistently. Each rule page documents and tests
  its matching examples and links to the shared regex-option contract.

  Migration: custom sources invalid under `u` now raise configuration errors naming
  the rule, option and pattern. Examples include `\-` outside a character class,
  `\q` (including `[\q]`) and incomplete quantifiers such as `a{,5}`. Remove an
  unnecessary identity escape or escape literal braces. `[\-]` remains valid: an
  escaped hyphen inside a character class does not need migration.

  All regex syntax errors, including `(`, fail when the enabled rule first runs on
  a file, naming the rule, option and pattern; the ESLint CLI exits with status 2.
  `--print-config` will not catch any regex syntax errors. JSON-schema checks still
  validate option shapes, but regex syntax is checked only by the shared compiler
  with the actual flags. ESLint's flagless `regex` format is deliberately omitted:
  it would reject valid Unicode sources such as `^[\u{41}-\u{5A}]+$`.

### Patch Changes

- [#309](https://github.com/mike-north/eslint-sh/pull/309) [`4297b1a`](https://github.com/mike-north/eslint-sh/commit/4297b1a756cd74509a99ee2a34de6ca5f96cf309) Thanks [@mike-north](https://github.com/mike-north)! - Correct the documented differences from ShellCheck for unchecked directory changes, missing shebangs, and unquoted expansions, and link to the deliberate overlaps list without a fixed count.
- Updated dependencies [[`4297b1a`](https://github.com/mike-north/eslint-sh/commit/4297b1a756cd74509a99ee2a34de6ca5f96cf309), [`baab4b9`](https://github.com/mike-north/eslint-sh/commit/baab4b9f93be279ac25aa5830faeedd37d775ba2), [`12d5de6`](https://github.com/mike-north/eslint-sh/commit/12d5de631415a93f1f223c79a46d4ccf02e618eb), [`4814ba8`](https://github.com/mike-north/eslint-sh/commit/4814ba8dc6254dfccfd3b41633b99b7bf0235fdb), [`0802994`](https://github.com/mike-north/eslint-sh/commit/0802994c79162ff88da3ddc5abfc695d7a18877a), [`58c5c98`](https://github.com/mike-north/eslint-sh/commit/58c5c980c2aa1d293694ce9da458991ba6ae649d), [`3853345`](https://github.com/mike-north/eslint-sh/commit/3853345cc6c0d6af60f34896e7ec6952c1fde588), [`2c9c705`](https://github.com/mike-north/eslint-sh/commit/2c9c7051afabf3851b431069ce013f771f3573da), [`b965721`](https://github.com/mike-north/eslint-sh/commit/b965721dd223586bd96c4c2293bedf00642f151a)]:
  - @eslint-sh/eslint-plugin@0.8.0

## 0.7.0

### Minor Changes

- [#298](https://github.com/mike-north/eslint-sh/pull/298) [`42ab270`](https://github.com/mike-north/eslint-sh/commit/42ab2705d97f3a30f7e2e8c401802a277300b38e) Thanks [@mike-north](https://github.com/mike-north)! - Add `sh/compat/no-brace-sequence-padding-step`, which reports zero-padded (`{01..10}`) and stepped (`{1..10..2}`, `{a..e..2}`) brace sequences when the target shell lacks them (Bash 4.0; POSIX sh has no brace expansion). Bash 3.2 expands the padded form without the padding and leaves the stepped form as a literal word, with no error. The rule is in the `bash-3.2` and `posix-portable` presets.

### Patch Changes

- [#295](https://github.com/mike-north/eslint-sh/pull/295) [`b71837a`](https://github.com/mike-north/eslint-sh/commit/b71837a826b7a91d2e8e259939339574726e6cd4) Thanks [@mike-north](https://github.com/mike-north)! - `sh/require-tty-guard` no longer suggests a wrapper that pulls a following command into the guard. For `read x 3<<EOF; echo hi` the suggestion wrapped the whole line, so `echo hi` ran only when stdin was a terminal. A statement whose here-document opener shares its line with another command or a comment is now reported without a suggestion.

- [#267](https://github.com/mike-north/eslint-sh/pull/267) [`517204c`](https://github.com/mike-north/eslint-sh/commit/517204c1adfffe5d6a168c29b360985c6f7d9749) Thanks [@mike-north](https://github.com/mike-north)! - Document linting code you don't control. A new guide, `docs/untrusted-code.md`, shows what a script's `# eslint-disable` and `# eslint <rule>: off` comments can switch off, a policy config with `linterOptions.noInlineConfig` that ignores them (and what `reportUnusedDisableDirectives` does and doesn't add), a recipe that runs ESLint from a job directory outside the contributor's files, with guards that refuse anything else in that directory and a `node_modules` in any parent, so that the contributor's files can't change the configuration or the exit code, a check for files the policy's patterns miss, and what a clean lint still doesn't tell you. Both READMEs link to it.

- [#299](https://github.com/mike-north/eslint-sh/pull/299) [`74a54b5`](https://github.com/mike-north/eslint-sh/commit/74a54b59bc6d650177f0a58a1f2304cd323c5767) Thanks [@mike-north](https://github.com/mike-north)! - Correct the guide to linting code you don't control so archive wrappers cannot hide scripts in `bin/`. The policy now covers direct children of every `bin/` under `checkout`, including vendored directories, and tarballs are extracted without stripping or moving paths. Keep the input archive outside the job directory so the documented clean flow passes its guard. Also clarify the recipe's guards, renaming `checkout`, a top-level `.git` in a tarball, and names that collide on macOS.
- Updated dependencies [[`42ab270`](https://github.com/mike-north/eslint-sh/commit/42ab2705d97f3a30f7e2e8c401802a277300b38e), [`b71837a`](https://github.com/mike-north/eslint-sh/commit/b71837a826b7a91d2e8e259939339574726e6cd4), [`517204c`](https://github.com/mike-north/eslint-sh/commit/517204c1adfffe5d6a168c29b360985c6f7d9749), [`74a54b5`](https://github.com/mike-north/eslint-sh/commit/74a54b59bc6d650177f0a58a1f2304cd323c5767)]:
  - @eslint-sh/eslint-plugin@0.7.0

## 0.6.0

### Minor Changes

- [#178](https://github.com/mike-north/eslint-sh/pull/178) [`f1b2477`](https://github.com/mike-north/eslint-sh/commit/f1b2477ffda2b52e3e4ab7270db9a8728017e384) Thanks [@mike-north](https://github.com/mike-north)! - Complete the bash-3.2 version-compat rules with `sh/compat/no-case-modification` (`${v,,}`, `${v^^}` and the first-character forms, with a `tr` alternative; Bash 4.0), `sh/compat/no-negative-array-index` (`${arr[-1]}`, `arr[-1]=x`; Bash 4.3; suggests a `${#arr[@]}`-based index for bare reads), `sh/compat/no-declare-g` (`declare -g`, `typeset -g`; Bash 4.2), `sh/compat/no-coproc` (`coproc`; Bash 4.0) and `sh/compat/no-lastpipe-semantics` (`shopt -s lastpipe`; Bash 4.2). Like the other `compat/*` rules they report only when `shellVersion` is set below the feature's minimum or `dialect` is `"posix"`, and no preset enables them yet. See `docs/compat.md`.

- [#273](https://github.com/mike-north/eslint-sh/pull/273) [`a7caf62`](https://github.com/mike-north/eslint-sh/commit/a7caf62d9d81c0e42c30d399175f1bcfa7654c18) Thanks [@mike-north](https://github.com/mike-north)! - Add fourteen version-compat rules for Bash features that had no gate, each boundary checked against Bash 3.2 to 5.3 and dash built from source: `sh/compat/no-nameref` (`declare -n`, `local -n`; Bash 4.3), `sh/compat/no-parameter-transformation` (`${v@Q}` and the other 4.4 operators; `@U`, `@u`, `@L`, `@K` from 5.1; `@k` from 5.2), `sh/compat/no-test-v` (`[[ -v x ]]`, `test -v x`; 4.2), `sh/compat/no-printf-time-format` (`printf '%(fmt)T'`; 4.2), `sh/compat/no-wait-n` (4.3), `sh/compat/no-epoch-variables` (`$EPOCHSECONDS`, `$EPOCHREALTIME`; 5.0), `sh/compat/no-globstar` (4.0), `sh/compat/no-append-all-redirect` (`&>>`; 4.0; suggests `>> file 2>&1`), `sh/compat/no-pipe-all` (`|&`; 4.0; suggests `2>&1 |`), `sh/compat/no-case-fallthrough` (`;&`, `;;&`; 4.0), `sh/compat/no-case-attributes` (`declare -l`, `declare -u`; 4.0), `sh/compat/no-nounset-empty-array` (`"${a[@]}"` under `set -u`; 4.4; suggests `${a[@]+"${a[@]}"}`), `sh/compat/no-fd-variable` (`exec {fd}>file`; 4.1) and `sh/compat/no-unicode-escape` (`\u` escapes in `$'…'`; 4.2, or 4.3 for U+0080 to U+00FF). The `bash-3.2` and `posix-portable` presets enable all of them at `error`, so a project on either preset gets new findings. See `docs/compat.md`.

- [#169](https://github.com/mike-north/eslint-sh/pull/169) [`fd4cbf6`](https://github.com/mike-north/eslint-sh/commit/fd4cbf68badfa97783587c1fa57b451d3789105e) Thanks [@mike-north](https://github.com/mike-north)! - Add the first version-compat rules, `sh/compat/no-associative-arrays` and `sh/compat/no-mapfile`, and make `languageOptions.shellVersion` meaningful. Both rules report a Bash 4.0 feature when the file targets an older Bash (for example `shellVersion: "3.2"`, the Bash macOS ships) or `dialect: "posix"`. `no-associative-arrays` reports `declare -A` and `typeset -A` and suggests moving keyed lookups into `jq`. `no-mapfile` reports `mapfile` and `readarray`, and for `mapfile -t NAME` offers a suggestion that rewrites it as a `while IFS= read -r` loop that fills the same array. An unset `shellVersion` means the newest Bash, so neither rule reports until you set one. Versions compare numerically (`"3.10"` is older than `"4.0"`). No preset enables these rules yet. See `docs/compat.md`.

- [#268](https://github.com/mike-north/eslint-sh/pull/268) [`8d8c37f`](https://github.com/mike-north/eslint-sh/commit/8d8c37faa5693041f08227d609b10b9a43fa0172) Thanks [@mike-north](https://github.com/mike-north)! - Precision fixes from a review of these rules' findings on real scripts:

  - `sh/quote-expansions` no longer reports a bare reference to a Bash variable that always holds an integer under `dialect: "bash"` or `"bats"`: `$RANDOM`, `$SECONDS`, `$LINENO`, `$PPID`, `$OPTIND` and `$BASH_SUBSHELL`. Each always expands to a single word with no glob characters, like `$?` and `$#`. They still report under `dialect: "posix"`, where they are ordinary variables, and with an operator that substitutes other text (`${RANDOM/1/ }`). `$UID`, `$EUID`, `$BASHPID`, `$EPOCHSECONDS` and `$SRANDOM` still report: Bash imports `UID` and `EUID` verbatim from the environment, and an older Bash leaves the others unset.
  - `sh/quote-expansions` now reports an unquoted indirect expansion of a special parameter, such as `${!#}` (the last positional parameter). It was skipped as if it were `$#`.
  - `sh/no-secret-env-reads` no longer reports a length (`${#API_KEY}`) or an alternate value (`${API_KEY:+word}`, `${API_KEY+word}`), which expand to a number or to `word`, never to the secret. A read nested inside `word` still reports.

- [#194](https://github.com/mike-north/eslint-sh/pull/194) [`8423bed`](https://github.com/mike-north/eslint-sh/commit/8423bed9e793daa39a3c4d08a5369db62e063f43) Thanks [@mike-north](https://github.com/mike-north)! - CRLF scripts now lint like their LF equivalents. The parser keeps the `\r` of a `\r\n` line ending as part of whatever ends the line, so a line-final word or unbraced `$var` used to carry it: `sh/quote-expansions` printed `` `$z\r` `` and suggested `ls "$z\r"`, report ranges ran one column long, and static word text read `ls\r`, so `# uses: ls` did not declare an `ls` at the end of a CRLF line and `--password=` at a line end counted as a non-empty value. The language now ends such a node's range before the `\r`, drops it from view `Lit` values and comment text, and drops it from the static text that `resolveWord`, `resolveWordText`, `getCommandName`, `resolveInvokedCommand` and `getCommandSites` return, so every rule sees the LF result. A `\r` that is part of the word itself (`$'a\r'`) is kept. In CRLF files, `sh/require-tty-guard`'s suggestion now wraps a multi-line statement with CRLF line breaks, and `sh/quote-expansions` prints a multi-line expansion with `\n` line breaks in its message.

- [#132](https://github.com/mike-north/eslint-sh/pull/132) [`8b36bd2`](https://github.com/mike-north/eslint-sh/commit/8b36bd2b3c75af90c0dc5c309e0fa3b28cddab28) Thanks [@mike-north](https://github.com/mike-north)! - Add the `DeclarationConvention` extension point, which defines how a project declares the external commands its scripts use. A convention implements `declaredCommands(sourceCode)`, which returns each declared command's `name` and source `range`. It can also implement an optional `removeDeclaration(sourceCode, declared, fixer)` hook that returns the fix deleting one stale declaration. Bind a convention with `settings: { sh: { declarationConvention } }`. A value without a `declaredCommands` method stops linting with an error that names the setting. The reference convention, `commentPragma`, reads `# uses: jq curl` comments from a script's header. A word starting with `#` ends a pragma's name list, so `# uses: jq # for json` declares only `jq`. Its edit hook removes a single name, or the whole line, including its line ending, when that name was the line's last. `docs/declaration-conventions.md` documents the interface and includes a tested example of a custom convention.

- [#206](https://github.com/mike-north/eslint-sh/pull/206) [`6740b84`](https://github.com/mike-north/eslint-sh/commit/6740b84e193d17f7d861438ceaf0f3c8e400186f) Thanks [@mike-north](https://github.com/mike-north)! - A declaration convention can now say where each declaration lives, and is told which file is being linted.

  - `DeclaredCommand` is now one of three kinds, told apart by a required `kind`:
    - `ScriptDeclaredCommand` (`kind: 'script'`, with a `range` inside the text): written in the script.
    - `FileDeclaredCommand` (`kind: 'file'`, with a `path` and an optional 1-based `line`): written in another file. `path` says where to look, relative to `cwd` unless absolute.
    - `DescribedDeclaredCommand` (`kind: 'described'`, with a `description`): from a source that can only be described in words, such as a list in the config or a tool registry snapshot. `description` holds those words.

    All three, and `LintedFile`, are exported.

  - `declaredCommands(sourceCode, file)` receives a `LintedFile` (`filename`, `physicalFilename`, `cwd`) as its second argument, so a convention can read a per-script sidecar next to the linted file.
  - New `readDeclaredCommands(convention, context)` (with `DeclarationReadContext`): the checked path the built-in rules use, for a pack rule to read declarations the same way.
  - `sh/no-unused-declarations` reports a declaration in the script exactly as before. A declaration in another file or a described source reports `unusedFileDeclaration` or `unusedDescribedDeclaration`, naming its source once (`scripts/deploy.commands:3`, or the description). It sits at line 1, column 1 with no end, and has no fix. In a script with a shebang no comment can silence that report; the docs give the ways out (a `files` override, bulk suppressions, or fixing the declaration).
  - `sh/no-undeclared-commands` counts every kind as a declaration.
  - A declaration with a missing or unknown `kind`, without its kind's fields, or with a `range` outside the text now stops linting with an error starting `Invalid settings.sh.declarationConvention:`.
  - `docs/declaration-conventions.md` has two tested sidecar examples and says what `eslint --cache` does and does not see.

  Migrating:

  - Add `kind: 'script'` to every in-script declaration your convention returns: `{ name, range }` becomes `{ kind: 'script', name, range }`.
  - In a rule of your own, read declarations with `readDeclaredCommands(convention, context)`, and check `kind === 'script'` before reading `range`.

- [#281](https://github.com/mike-north/eslint-sh/pull/281) [`91c20e0`](https://github.com/mike-north/eslint-sh/commit/91c20e06f60d36cac04d25ddc34788af36f5964e) Thanks [@mike-north](https://github.com/mike-north)! - A file in which the parser silently drops text at a U+0080 now fails with a fatal parse error at that character instead of being linted only up to it. The parser reads U+0080 as end of input in some positions (a comment, an unquoted word, the start of the file, a word or line of its own at the end of the file, an unquoted heredoc delimiter): it returned a tree for the text before the character with no error, and every rule silently skipped the rest of the file (an `eval` after it went unreported). `format` likewise returned only the code before the character, and now throws `FormatSyntaxError`; `createEditor` now throws a `ParseError` instead of returning the truncated tree. A U+0080 the parser reads as an ordinary character (the body of a heredoc with a quoted delimiter, after a backslash, at the end of a word or comment) loses nothing and keeps linting, formatting and editing as before, and one the parser rejects (inside quotes, `$'...'`, `$(...)`, a case pattern, an unquoted heredoc body) keeps the parser's own error.

- [#121](https://github.com/mike-north/eslint-sh/pull/121) [`c2565c4`](https://github.com/mike-north/eslint-sh/commit/c2565c48a29fb509b50fe74dd583862987e288aa) Thanks [@mike-north](https://github.com/mike-north)! - Require ESLint 10.2.0 or newer. The `eslint` peer dependency is now `^10.2.0` (was `^10.0.0`). ESLint 10.2.0 is the first release that checks a rule's `meta.languages`, which is what turns a shell config missing `language: 'sh/sh'` into a clear configuration error. ESLint 10.0 and 10.1 ignore that key, so a `.sh` file gets a misleading JavaScript `Parsing error` instead. Upgrade ESLint to 10.2 or later before you update.

- [#278](https://github.com/mike-north/eslint-sh/pull/278) [`2ff3e34`](https://github.com/mike-north/eslint-sh/commit/2ff3e346357e81e26db0a32f57eeef08ca9e2591) Thanks [@mike-north](https://github.com/mike-north)! - `ShellListener`, `ShellTypedListeners` and `ShellNodeField` are now exported from the package entry point. They are the types `ShellRuleVisitor` and `ShellNodeMap` are built from, so a helper that builds listeners for several rules can name its return type with a named import instead of indexing into `ShellRuleVisitor`. `ShellNodeField` is the former internal `ViewValue`. API Extractor's `ae-forgotten-export` is now an error in every package, so a public type can no longer refer to an unexported symbol.

- [#265](https://github.com/mike-north/eslint-sh/pull/265) [`1f558d7`](https://github.com/mike-north/eslint-sh/commit/1f558d76b70d3c35983a927f7b9ab43a0d924202) Thanks [@mike-north](https://github.com/mike-north)! - Reject regex options that nest one repetition inside another. `sh/no-secret-flags` and `sh/no-secret-env-reads` (`patterns`) and `sh/prefer-local` (`allowPattern`) test the configured expression against names the linted script chooses, and a pattern such as `^([A-Z]+_?)*_KEY$` could take seconds per name on a long one. Such a pattern is now a configuration error that names the rule, the option and the offending group. Rewrite it with one level of repetition, for example `^[A-Z0-9_]*_KEY$`. The default patterns and patterns without nested repetition behave as before. The rule docs explain the risk and the check's limits.

- [#146](https://github.com/mike-north/eslint-sh/pull/146) [`2e98f7e`](https://github.com/mike-north/eslint-sh/commit/2e98f7eee565d15059e24fe07e2926aac45952e5) Thanks [@mike-north](https://github.com/mike-north)! - Document the shell linter launch with a recommended-preset quickstart, an index of all eight built-in rules and their presets and fix capabilities, and guidance to run shellcheck alongside eslint-sh. Update package descriptions to reflect the built-in policy rules and shared presets.

- [#274](https://github.com/mike-north/eslint-sh/pull/274) [`d809ba4`](https://github.com/mike-north/eslint-sh/commit/d809ba43112fce2c0f466c959695e6a86c0a0214) Thanks [@mike-north](https://github.com/mike-north)! - `sh/max-script-complexity` now treats a limit of `0` as a real limit, matching ESLint's `max-depth`, `max-params` and `max-statements`: `maxFunctions: 0` forbids function declarations, `maxNesting: 0` forbids any nested construct and `maxStatements: 0` forbids any statement. A single limit is switched off by setting it to `null` (`{ maxFunctions: null }`); omitting a field still takes the default.

  **Breaking for configs that used `0` to disable a limit:** `0` stays schema-valid, so no schema error will flag it, and those configs will start reporting. Replace `0` with `null` to keep the limit off. The built-in presets (`agent-authored` uses the defaults) are unaffected.

- [#287](https://github.com/mike-north/eslint-sh/pull/287) [`5d25054`](https://github.com/mike-north/eslint-sh/commit/5d25054a8e6f071c73ed24058c09ea8d7f414636) Thanks [@mike-north](https://github.com/mike-north)! - Declare your network wrapper once with the new shared setting `settings.sh.networkWrapper`, a name or a `WrapperSpec`. It turns on `sh/require-network-wrapper`, and `sh/no-undeclared-commands` and `sh/no-unused-declarations` read it as well. With it set, `curl` in `with-retry curl x` counts as used, and an undeclared `curl` there is reported.

  Before this change, the wrapper had to be named in three places: the network rule's `wrapper` option, and `transparentWrappers` on both declaration rules. Configs that set only `wrapper` let an undeclared `curl` behind the wrapper pass silently.

  The `wrapper` rule option still works, and takes precedence for the network rule. Only the setting reaches the declaration rules, though, so move the wrapper into settings. A malformed setting stops linting with an error that starts `Invalid settings.sh.networkWrapper:`.

- [#173](https://github.com/mike-north/eslint-sh/pull/173) [`65a58df`](https://github.com/mike-north/eslint-sh/commit/65a58df7775177dff0d4c396dc6fb283b3539db7) Thanks [@mike-north](https://github.com/mike-north)! - Add `sh/no-secret-env-reads`, which reports reads of secret-shaped environment variables (names ending in `_TOKEN`, `_SECRET`, `_PASSWORD` or `_KEY`) outside an allow-list of sink commands. Passing the secret to a child as an assignment prefix (`TOKEN=$GITHUB_TOKEN tool`) is clean. The `patterns` and `allowedSinks` options configure it. It is enabled at `error` in `sh.configs['agent-authored']`.

- [#122](https://github.com/mike-north/eslint-sh/pull/122) [`8976370`](https://github.com/mike-north/eslint-sh/commit/8976370e9bc76da2caa27814e1e9301e614f22e6) Thanks [@mike-north](https://github.com/mike-north)! - Explain a shell config that reaches non-shell files. When `language: 'sh/sh'` applies to a file with a common non-shell extension (`.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.mts`, `.cts`, `.tsx`, `.json`, `.jsonc`, `.json5`, `.md`, `.css`, `.html`, `.vue`, `.svelte`, `.yml`, `.yaml`), the plugin no longer tries to parse it as shell. It reports one fatal message at line 1, column 1 that names the file type and shows the fix. The usual cause is `sh.configs.recommended` used on its own, without `files`:

  ```js
  export default defineConfig([{ files: ['**/*.sh'], extends: [sh.configs.recommended] }]);
  ```

  Shell extensions, extensionless files and any other extension are parsed as before.

- [#275](https://github.com/mike-north/eslint-sh/pull/275) [`932449d`](https://github.com/mike-north/eslint-sh/commit/932449d1141f36396a79593262fe1567727a21ac) Thanks [@mike-north](https://github.com/mike-north)! - Type `ShellRuleContext["languageOptions"]` (and `ShellRule`'s language options) as `NormalizedShellLanguageOptions`, which is what rules receive at run time. `context.languageOptions.dialect` is now `ShellDialect` instead of `ShellDialect | undefined`, so rules no longer need `?? 'bash'`. `ShellLanguageOptions` stays the type of the config-facing input. Type-only change; code that assigns a `ShellRuleContext` to a type expecting the raw shape keeps compiling.

- [#248](https://github.com/mike-north/eslint-sh/pull/248) [`7800cda`](https://github.com/mike-north/eslint-sh/commit/7800cda5a517e8abaef0a29492f3e5e5b76e7eb6) Thanks [@mike-north](https://github.com/mike-north)! - `posix-portable` now reports `[[ … ]]`, `let` and `source`, through three new rules at `error`: `sh/compat/no-double-bracket`, `sh/compat/no-let` and `sh/compat/no-source`. Each construct fails on dash with `not found`, and an `if [[ … ]]` there silently takes its `else` branch, yet a `#!/bin/sh` script using them linted clean. Scripts linted under this preset can get new findings. The rules report only under `dialect: "posix"`, so `dialect: "bash"` and the `bash-3.2` preset do not change. `no-source` suggests `.` where the rewrite reads the same file with the same effect, except that `.` ends the script when the file is missing. A `let` or `source` function defined anywhere in the file exempts direct calls by name only, so a call the function cannot reach at run time stays silent; a call through a wrapper such as `command` is reported.

  The preset no longer claims to cover any POSIX `sh`. `local`, `echo -e` and the other constructs listed in `docs/compat.md` stay with shellcheck, and a clean run does not prove a script is portable. `local` works on dash and BusyBox ash, and `echo -e` exits 0 everywhere with only its output differing.

- [#207](https://github.com/mike-north/eslint-sh/pull/207) [`484b55d`](https://github.com/mike-north/eslint-sh/commit/484b55d410ac9b3ae0b2d158d63333b081d6b1a9) Thanks [@mike-north](https://github.com/mike-north)! - `sh/prefer-local`'s autofix now declares all of a function's leaked names in one `local` statement (`local a b`), and every report in the function carries that same fix. Before, each name's fix inserted at the same offset, so ESLint applied one per pass and stopped after 10, leaving a function with more than 10 names unfixed after `eslint --fix` (11 files in the pinned corpus). Findings, messages and positions are unchanged. The output changes on unchanged input: two names used to end up as two lines (`local b` above `local a`, in reverse order of first assignment) and now are `local a b`. The declaration also covers a name whose report a directive suppressed.

- [#143](https://github.com/mike-north/eslint-sh/pull/143) [`cd77c0d`](https://github.com/mike-north/eslint-sh/commit/cd77c0d9aa845e30c95af868526f73866c3960ac) Thanks [@mike-north](https://github.com/mike-north)! - Enable rules in the shipped presets, and add the `agent-authored` preset. `sh.configs.recommended` now enables `sh/require-strict-mode`, `sh/require-shebang` and `sh/no-eval` at `error`, and `sh/no-secret-flags` at `warn`. Projects that extend it will see new findings on scripts that lack a shebang or strict mode, use `eval`, or pass a literal secret flag. The new `sh.configs['agent-authored']`, for machine-written scripts that people review, enables every `recommended` rule plus `sh/no-dynamic-invocation`, `sh/no-undeclared-commands`, `sh/no-unused-declarations` and `sh/require-network-wrapper`, all at `error`. `sh/no-secret-flags` is `error` here too. It has the same shape as `recommended`: one config object with no `files` key, extended with `{ files: [...], extends: [sh.configs['agent-authored']] }`. Three of its rules report nothing until configured. Bind a declaration convention in `settings.sh.declarationConvention` to enable `sh/no-undeclared-commands` and `sh/no-unused-declarations`, and set the `wrapper` option to enable `sh/require-network-wrapper`. The umbrella `eslint-sh` package re-exports both presets unchanged.

- [#145](https://github.com/mike-north/eslint-sh/pull/145) [`205555a`](https://github.com/mike-north/eslint-sh/commit/205555ae427ee6a4b00eeb65707a03516782afcd) Thanks [@mike-north](https://github.com/mike-north)! - Add first-class printed fixes. `sourceCode.getEditableSyntax(node)` returns an independent copy of a view node's original sh-ast record (an ordinary `structuredClone`, the copy sh-ast supports), so a rule can edit syntax without re-parsing the file or touching the records other rules read. `sourceCode.getPrintedReplacement(node, edited, options)` prints the edited copy with `printSync` and returns `{ range, text }` for `fixer.replaceTextRange`: `node.range`, or the whole file for a `File` root. It throws `TypeError` for a root `printSync` cannot print and for output that is not valid UTF-8. A `Stmt` root keeps its `;` terminator and leaves out its own comments, so the text matches the statement's range. Printed text starts at column 0, so replacing a multi-line nested root keeps its meaning but may change its formatting; `Word` and `WordPart` roots give surgical fixes. The custom-rule tutorial has a new step, "Printed fixes", with a tested example that rewrites backtick command substitution to `$(…)`.

- [#193](https://github.com/mike-north/eslint-sh/pull/193) [`86e690a`](https://github.com/mike-north/eslint-sh/commit/86e690af868ab32c1ed704efba544030f518c9f6) Thanks [@mike-north](https://github.com/mike-north)! - Add a public rule-authoring API. `defineShellRule({ meta, create })` builds a shell rule and always sets `meta.languages: ["sh/sh"]`, so ESLint refuses to run the rule on another language instead of letting it silently match nothing; in TypeScript, writing `meta.languages` yourself is a compile error. Its types are exported too: `ShellRule` (what it returns, and always declares `meta.languages: ["sh/sh"]`), `ShellRuleSpec`, `ShellRuleMeta`, `ShellRuleContext` (with `context.sourceCode` typed `ShellSourceCode`) and `ShellRuleVisitor`. A rule pack no longer needs `@eslint/core` as a direct dependency or its own rule types. The built-in rules are built with the same helper; their behavior is unchanged.

  `resolveDeclarationConvention(context)` and `DeclarationConventionBindingContext` are now public, so a rule of your own can read the bound declaration convention with the same precedence, validation and error messages as `sh/no-undeclared-commands` and `sh/no-unused-declarations`.

  `createWrapperRule` now returns `ShellRule<[], 'unwrappedCommand'>` instead of `RuleDefinition`. The new type is a `RuleDefinition`, so existing code keeps compiling, and a pack's emitted declarations no longer need to name `@eslint/core`.

  The custom-rule tutorial and the README now teach `defineShellRule`, including when a printed fix reflows code and a position-based text edit is the better choice, and a TypeScript rule. The declaration-conventions page shows a rule that reads the bound convention.

- [#194](https://github.com/mike-north/eslint-sh/pull/194) [`8423bed`](https://github.com/mike-north/eslint-sh/commit/8423bed9e793daa39a3c4d08a5369db62e063f43) Thanks [@mike-north](https://github.com/mike-north)! - `sh/quote-expansions` no longer reports the value of a `NAME=value` operand of `local`, `export`, `readonly`, `declare` or `typeset` under `dialect: "posix"` (for example `local x=$1` in a `#!/bin/sh` script). Under `posix` the parser reads these utilities as ordinary commands, so the assignment value was reported as a split argument, although the rule exempts assignment values in every dialect but zsh. A bare operand (`local $names`) still reports.

- [#117](https://github.com/mike-north/eslint-sh/pull/117) [`2102a24`](https://github.com/mike-north/eslint-sh/commit/2102a2469fefacac71f564779c4a3afac09a81c1) Thanks [@mike-north](https://github.com/mike-north)! - Add `configs.recommended`, a preset that supplies `plugins: { sh }` and `language: 'sh/sh'` so your config no longer needs a `language` key. It is a single config object with no `files` key, so it lints exactly the paths you match, including extensionless scripts:

  ```js
  import { defineConfig } from 'eslint/config';
  import sh from 'eslint-sh';

  export default defineConfig({
    files: ['**/*.sh', 'bin/?*'],
    extends: [sh.configs.recommended],
  });
  ```

  The preset enables no rules yet. The `eslint-sh` umbrella exposes the same object.

- [#139](https://github.com/mike-north/eslint-sh/pull/139) [`5879fc3`](https://github.com/mike-north/eslint-sh/commit/5879fc363e0698ff5df02f594d90dba58fc34df9) Thanks [@mike-north](https://github.com/mike-north)! - Add `createWrapperRule`, a factory for "command X must be run through wrapper Y" rules, and the `sh/require-network-wrapper` rule built with it. A rule pack calls `createWrapperRule({ commands, wrapper, subcommands })` to get a rule for the `sh/sh` language that reports (`unwrappedCommand`) every listed command not run through the wrapper. Wrapping is decided from the transparent-wrapper chain, so `retry sudo curl x` is wrapped and `sudo curl x` is not. A `WrapperSpec` wrapper declares the wrapper's own options (`retry -n 3 curl x`). A command or wrapper run by path matches by basename, so `/usr/bin/curl x` is `curl` and `/usr/local/bin/retry curl x` is wrapped. An optional `docs: { url, description }` sets the rule's `meta.docs` fields to a pack's own documentation. Commands inside `$(…)` are checked, and a command that is not statically known is never reported.

  `sh/require-network-wrapper` checks `curl`, `wget`, `nc`, `ssh`, `scp`, `rsync`, and `git` (only `fetch`, `clone`, `pull`, and `push`, after git's global options, so `git -C dir fetch` reports). Its options are `wrapper`, `commands`, and `alsoTreatAsNetwork`. The wrapper has no default: without a `wrapper` option the rule reports nothing. The rule is not in any preset config yet. `WrapperSpec` is now re-exported from `sh-ast/analyze`. See `docs/wrapper-rules.md`.

- [#127](https://github.com/mike-north/eslint-sh/pull/127) [`e94825d`](https://github.com/mike-north/eslint-sh/commit/e94825d52fe0a1a32b6d8dfa55a49a9ff1c8904b) Thanks [@mike-north](https://github.com/mike-north)! - Add the `sh/require-shebang` rule. It reports a file whose line 1 is not a shebang (`missingShebang`), and a shebang that does not run `bash`, `sh`, `dash`, `ksh`, `mksh`, `zsh` or `bats` by absolute path or through an absolute-path `env` such as `/usr/bin/env` (`unrecognizedInterpreter`). A UTF-8 byte order mark before `#!` is allowed. The rule does not compare the shebang with `languageOptions.dialect`.

  The autofix inserts a missing shebang built from the configured dialect (`posix` becomes `sh`). The `style` option picks `#!/usr/bin/env <shell>` (`'env'`, the default) or `#!/bin/<shell>` (`'absolute'`). An unrecognized interpreter has no autofix. The rule is not in any preset config yet, so turn it on with `'sh/require-shebang': 'error'`.

- [#129](https://github.com/mike-north/eslint-sh/pull/129) [`604f21f`](https://github.com/mike-north/eslint-sh/commit/604f21f9ba9b18ac0c1b4174db83244028c9e595) Thanks [@mike-north](https://github.com/mike-north)! - Add the `sh/require-strict-mode` rule. It reports a script that does not turn on its strict-mode shell options within its first few top-level statements. By default, `errexit`, `nounset` and `pipefail` must all be on within the first 5 statements. It checks which options end up on, not the text, so `set -euo pipefail`, `set -e; set -u; set -o pipefail` and `set -o errexit -o nounset -o pipefail` all pass, while a `set +e` later in the window turns `errexit` off again. The autofix inserts the prologue after the shebang, or at line 1, using the file's line ending.

  Options: `mode` (a `set` command string, or a list of option names such as `['errexit', 'nounset']` for POSIX `sh`), `withinStatements` (default `5`) and `allowShebangOnly` (default `false`; when `true`, options on the shebang line such as `#!/usr/bin/env -S bash -euo pipefail` count). The rule is not enabled in any shipped config.

- [#118](https://github.com/mike-north/eslint-sh/pull/118) [`2f07755`](https://github.com/mike-north/eslint-sh/commit/2f07755ac4ca1fe50e2328e8c822e0cc7aad65ac) Thanks [@mike-north](https://github.com/mike-north)! - The plugin object's `rules` is now typed `Record<string, RuleDefinition>` (from `@eslint/core`) instead of `{}`, in preparation for built-in rules. It is still empty at runtime. Every built-in rule will declare `meta.languages: ["sh/sh"]`, so ESLint reports a configuration error if one is enabled for a non-shell file, and its `meta.docs.url` will link to its page under `docs/rules/`.

- [#171](https://github.com/mike-north/eslint-sh/pull/171) [`650f6f0`](https://github.com/mike-north/eslint-sh/commit/650f6f06e9ba135294677cba1d2ddfa6b9602290) Thanks [@mike-north](https://github.com/mike-north)! - Add the `sh/max-script-complexity` rule, enabled by the `agent-authored` preset. It caps `maxFunctions` (default 20, reported at the file level), `maxNesting` (default 4, counting `if`/`for`/`while`/`until`/`case`/subshell/brace-group depth) and `maxStatements` (default 300). Each exceeded limit reports once with its own message, and setting a limit to `0` disables that check.

- [#136](https://github.com/mike-north/eslint-sh/pull/136) [`737803c`](https://github.com/mike-north/eslint-sh/commit/737803c7b9cc9979548637ebbd47ef397e8fb4e6) Thanks [@mike-north](https://github.com/mike-north)! - Add the `sh/no-dynamic-invocation` rule. It reports every command whose executed command can't be statically determined, such as `"$cmd" args`, `${tool} x`, `$(pick-tool) x`, `"${cmd[@]}"`, `exec "$@"` and `sudo -u x "$prog"`, including commands nested in command substitutions. Wrappers such as `time`, `sudo`, `env` and `exec` are followed to the command they run, so `time ls` is clean. Commands that run a string of shell code, such as `bash -c "$x"` or `sh -c '…'`, report with a separate `embeddedCommand` message. Option `allowInFunctions` exempts dynamic invocations inside named dispatcher functions, and option `allowWrappers` adds project wrappers, such as `with-retry`, to the wrappers that are followed. The rule has no autofix or suggestions, and no shipped config enables it yet.

- [#125](https://github.com/mike-north/eslint-sh/pull/125) [`46505e5`](https://github.com/mike-north/eslint-sh/commit/46505e5024cbf7f5ddc0ad2b4edd21e8a32ca412) Thanks [@mike-north](https://github.com/mike-north)! - Add the `sh/no-eval` rule. It reports every `eval`, including `eval "literal"` and `eval` reached through a wrapper such as `command eval` or `builtin eval`, because code that `eval` runs can't be statically reviewed. It also reports `source <path>` and `. <path>` when the path is not a static literal, such as `source "$DIR/lib.sh"` or `. $(pick)`. The rule has no options, no autofix, and no suggestions, and no shipped config enables it yet.

- [#293](https://github.com/mike-north/eslint-sh/pull/293) [`1d75fa2`](https://github.com/mike-north/eslint-sh/commit/1d75fa2b7257dd14e1cb44bc40bbf91e5630bc18) Thanks [@mike-north](https://github.com/mike-north)! - Add the `sh/no-masked-exit-status` rule, enabled in `configs['agent-authored']` (not in `recommended`, which runs beside shellcheck). It reports a `local`, `declare`, `typeset`, `export` or `readonly` operand whose value contains a command substitution (`local x=$(cmd)`), because the builtin's exit status replaces the command's and neither `set -e` nor `&&` sees a failure (shellcheck SC2155). It reads the builtins behind `builtin` and `command`, and skips process substitutions and array values. Options: `builtins` (default all five), `onlyWithErrexit` (default `false`) and `allowShebangOnly` (default `false`). There is no autofix; an editor suggestion declares the variable first and assigns it on its own statement (`export` assigns first, then exports), withheld where the split would change meaning.

- [#128](https://github.com/mike-north/eslint-sh/pull/128) [`4f30950`](https://github.com/mike-north/eslint-sh/commit/4f3095087755d3af7e9eaf2dcb5bdf19f843e211) Thanks [@mike-north](https://github.com/mike-north)! - Add the `sh/no-secret-flags` rule. It reports a secret-shaped command-line flag with a literal value, such as `--token=abc` or `--password hunter2`, because any user can read a command's arguments with `ps` and the value is committed with the script. A dynamic value (`--token="$TOKEN"`, `--password=$(cat f)`) and a flag with no value (`--auth --verbose`) are fine. The default flag pattern is `^(?!.*-(?:stdin|file)$)--?(?:access-|auth-?)?(?:password|passwd|token|secret|api-?key|auth(?:key|orization)?)(?![a-z])`, matched case-insensitively. The `patterns` option replaces it with your own regex sources, and an invalid source fails config validation. The rule is not in any preset yet; enable it with `'sh/no-secret-flags': 'warn'`.

- [#170](https://github.com/mike-north/eslint-sh/pull/170) [`f2df8ec`](https://github.com/mike-north/eslint-sh/commit/f2df8ec3a5a935045adf11905aacc41f35016138) Thanks [@mike-north](https://github.com/mike-north)! - Add `sh/no-unchecked-cd`, which reports `cd`, `pushd` and `popd` whose failure is not checked, with a suggestion that appends ` || exit`. It is quiet in files that enable `set -e` in their prologue (option `ignoreWhenErrexit`, default `true`), and is enabled at `error` in the `recommended` and `agent-authored` presets.

- [#138](https://github.com/mike-north/eslint-sh/pull/138) [`2c3ea23`](https://github.com/mike-north/eslint-sh/commit/2c3ea236fc9401fa9a6ffa1381b81f42162b649d) Thanks [@mike-north](https://github.com/mike-north)! - Add the `sh/no-undeclared-commands` rule. With a declaration convention bound in `settings.sh.declarationConvention`, it reports each external command a script uses but does not declare, once, at the word naming the command in its first use. Usage covers every command whose name is known from the source, wherever it appears, including inside `$(…)`. It excludes dynamic command words, functions defined in the file, and the builtins of the file's `dialect`: the bash builtins for `bash`, the bash builtins plus bats-core's helpers (`run`, `load`, `skip`, …) for `bats`, and the POSIX special and regular built-ins plus `echo`, `printf`, `test` and `[` for `posix`. Transparent wrappers count along with the command they run, so `sudo rsync` uses both. In `bats` files, `run curl` uses `curl`. The `transparentWrappers` option adds your own wrappers, so with `['with-retry']`, `with-retry curl` also uses `curl`. With no convention bound, the rule reports nothing. It is not part of any shipped config.

- [#142](https://github.com/mike-north/eslint-sh/pull/142) [`f457eaf`](https://github.com/mike-north/eslint-sh/commit/f457eaf62b90da10be3a3609c5ffe4f3414138b7) Thanks [@mike-north](https://github.com/mike-north)! - Add the `sh/no-unused-declarations` rule. With a declaration convention bound in `settings.sh.declarationConvention`, it reports each declaration of a command the script never uses, once, at the declaration's range. The fix deletes declarations, so the rule reports only names the script certainly doesn't run:

  - A file reports nothing when it may run code the rule can't read: a dynamic command word (`"$cmd"`, `"$@"`, a loop variable, `$(…)` in command position), `bash -c`, `sh -c` or `env -S` (also run by path, as in `/bin/bash -c`, or handed to another command, as in `xargs sh -c` or `find -exec sh -c`), `eval`, a `trap` whose action is a code string, sourcing a file (`.` or `source`), or a shell that reads its code from standard input (`curl x | bash`, `bash < script`). `sh/no-dynamic-invocation` reports the dynamic command words and embedded command strings.
  - A name is used when the script runs it as a command, counted exactly as `sh/no-undeclared-commands` counts it, including through wrappers.
  - A name is also used when it is a whole argument word of any command (`xargs jq`, `find -exec jq {} \;`).
  - A path also uses its basename (`/usr/bin/jq` uses `jq`).

  The `transparentWrappers` option adds your own wrappers. When the convention provides a `removeDeclaration` hook, each report carries that hook's fix: with `commentPragma`, fixing `# uses: jq curl` when only `jq` is used yields `# uses: jq`, and a line whose names are all unused is removed. Without the hook, the rule reports with no fix. With no convention bound, the rule reports nothing. It is not part of any shipped config.

- [#208](https://github.com/mike-north/eslint-sh/pull/208) [`a0716d8`](https://github.com/mike-north/eslint-sh/commit/a0716d826ae5e5f72b2d6c48c6f09578543d2f1d) Thanks [@mike-north](https://github.com/mike-north)! - Rule precision from the real-world corpus soak. Findings change on unchanged input:

  - `sh/no-unchecked-cd` no longer reports a bare `cd`, `pushd` or `popd` written directly in the body of a `@test`, `setup`, `teardown`, `setup_file` or `teardown_file` under `dialect: "bats"` (or directly in a `( … )` subshell there), because bats runs those bodies with `errexit`. It is reported again after a `set +e` in the same body, until a `set -e`. Other functions and other dialects are unchanged.
  - `sh/require-network-wrapper` no longer reports `curl --version`/`-V`, `curl --help`/`-h`, `curl --help all`, `wget --version`/`-V`, `wget --help`/`-h`, or `git clone` from a literal local source (`./x`, `../x`, `/x`, `file://…`; a `--recurse-submodules` or `--bundle-uri` clone still reports), and no longer reports a call to a function the file defines. `createWrapperRule` takes a new `localInvocations` option for these local-only forms.
  - `sh/compat/no-declare-g` has a new message for options a plain assignment cannot express (`declare -Ag`, `declare -g -A`), which no longer suggests `name=value`.
  - A parser runtime failure is reported as `eslint-sh parser runtime failure (not a syntax error in this file)` instead of a bare error message; syntax errors are unchanged.

  Docs: `sh/max-script-complexity` states that statements inside `$(…)` are counted, the three Bash forms the parser rejects are listed with workarounds, and the compat docs show the disable-comment idiom for version-guarded code.

- [#175](https://github.com/mike-north/eslint-sh/pull/175) [`e90adb9`](https://github.com/mike-north/eslint-sh/commit/e90adb9fdbcf19d4b5ec0fa85e16f9884d162397) Thanks [@mike-north](https://github.com/mike-north)! - Add the `sh/prefer-local` rule, enabled in `configs['agent-authored']`. It reports a variable assigned inside a function (`x=…`, `read x`, `for x in`) that the function did not declare `local`, `declare` or `typeset`. Names assigned at top level before the function, `export`ed or `declare -g` names, and UPPER_CASE names are exempt. Options: `allow` (a list of names) and `allowPattern` (default `^[A-Z][A-Z0-9_]*$`). The autofix inserts `local x` as the first statement of the function body without rewriting the assignment, so `x=$(cmd)` keeps the exit status of `cmd`. The rule is inert under `dialect: "posix"`.

- [#168](https://github.com/mike-north/eslint-sh/pull/168) [`b75f86e`](https://github.com/mike-north/eslint-sh/commit/b75f86e5b1c2839d0577833220c1eac7a9bb6b92) Thanks [@mike-north](https://github.com/mike-north)! - Add the `sh/quote-expansions` rule. It reports an unquoted parameter expansion or command substitution (`rm $file`, `echo $(date)`, `echo $@`) in a word the shell splits and globs: command arguments, `for` and `select` lists, array literal elements, and redirect targets other than here-documents. It does not report `[[ ]]` operands, assignment values, `case` words and patterns, arithmetic, single-word specials such as `$?` and `$#`, here-document bodies, or expansions already in double quotes. Under the `zsh` dialect it reports only command substitutions, because zsh does not split unquoted parameters by default. Each report offers a suggestion that wraps the expansion in double quotes. The rule never autofixes, because a script may rely on the splitting. `sh.configs.recommended` enables it at `warn` and `sh.configs['agent-authored']` at `error`, so scripts linted with either preset can get new findings. If you run shellcheck, which reports the same problem as SC2086, you can disable this rule.

- [#176](https://github.com/mike-north/eslint-sh/pull/176) [`2b2bdd4`](https://github.com/mike-north/eslint-sh/commit/2b2bdd4d38cee245f25e7d9ed576a37fe5861f12) Thanks [@mike-north](https://github.com/mike-north)! - Add the `sh/require-tty-guard` rule, enabled at `error` in the `agent-authored` preset. It reports `read` and `select` that are not guarded by a `[ -t 0 ]`, `test -t 0` or `[[ -t 0 ]]` test, because an unguarded prompt hangs when a script runs without a terminal. A command is guarded when it is inside an `if` whose condition contains the test or to the right of the test in an `&&` chain; it is also clean when its stdin is redirected or piped, or for `read -u N` from a non-zero descriptor. The check is syntactic: a guard in a calling function is not seen. The `commands` option replaces the checked commands, and each report carries a suggestion that wraps the statement in `if [ -t 0 ]; then … fi`.

- [#280](https://github.com/mike-north/eslint-sh/pull/280) [`d755a8f`](https://github.com/mike-north/eslint-sh/commit/d755a8fe09635c95a426ec73d714cf65b4c37f36) Thanks [@mike-north](https://github.com/mike-north)! - Add the `sh/shebang-matches-dialect` rule, enabled at `error` in `sh/recommended`. It reports the shebang (line 1) when it names a POSIX shell (`sh`, `dash`, `ash`, directly or through an absolute-path `env`) while `languageOptions.dialect` is `bash`, or names `bash` while the dialect is `posix`. The message tells you to set `languageOptions.dialect` for those files, with a config snippet, or to change the shebang. A file with no shebang, or a matching pair such as `#!/usr/bin/env bash` under `bash`, is clean.

  Existing `bash`-dialect projects that keep `#!/bin/sh` scripts will see new reports from `sh/recommended`; set `languageOptions: { dialect: 'posix' }` for those files. The `require-strict-mode` docs now link to this rule from their `pipefail` note.

- [#281](https://github.com/mike-north/eslint-sh/pull/281) [`91c20e0`](https://github.com/mike-north/eslint-sh/commit/91c20e06f60d36cac04d25ddc34788af36f5964e) Thanks [@mike-north](https://github.com/mike-north)! - `set` and `env` arguments are read as the shells and GNU `env` read them in two more cases. A lone `+` in `set + -euo pipefail` no longer ends option processing, so `sh/require-strict-mode` accepts that line as the strict prologue (bash and dash ignore the `+`). In a shebang, `NAME=value` assignments after `env --` are skipped when finding the command `env` runs, so `#!/usr/bin/env -- FOO=1 bash` is a recognized `bash` shebang for `sh/require-shebang` and the other shebang-reading rules instead of an unrecognized interpreter.

- [#144](https://github.com/mike-north/eslint-sh/pull/144) [`5a40bdf`](https://github.com/mike-north/eslint-sh/commit/5a40bdf80ebd60890cef600080bc30730651ae2b) Thanks [@mike-north](https://github.com/mike-north)! - Require sh-ast 0.7.0, which grows the `/syntax` and `/syntax/analyze` subpaths of `@eslint-sh/eslint-plugin` and `eslint-sh`:

  - `…/syntax/analyze` now exports the named operator constants (`And`, `AndStmt`, `AppOut`, `DplOut`, …) and `rawOperator`, so a rule that only imports the analysis subpath can compare and construct the operator values faithful records carry.
  - `resolveArgv0` results from `…/syntax/analyze`, and the root's `resolveInvokedCommand` (which returns `resolveArgv0`'s result), now include `chainIndices`: the position in the command's `argv` of each `chain` entry. When the effective command is static, its arguments are `argv.slice(chainIndices.at(-1)! + 1)`, with no need to re-parse wrapper flags.
  - `structuredClone` is now the documented way to make an independent, editable copy of a faithful syntax subtree from `…/syntax`.

  Lint results and latency are unchanged. On a 700-line script, a warm `Linter.verify` takes about 33–35 ms at best and about 40–60 ms at the median with both sh-ast 0.6.1 and 0.7.0.

- [#116](https://github.com/mike-north/eslint-sh/pull/116) [`3850d6e`](https://github.com/mike-north/eslint-sh/commit/3850d6ea3ba66e20555ce3d265d67419b766e67a) Thanks [@mike-north](https://github.com/mike-north)! - Add rule-author helpers to `ShellSourceCode`. `resolveWordText(word, options?)` returns a word's literal text, or `null` when `sh-ast/analyze` does not report it static. `getCommandName(callExpr)` returns the static command word without following wrappers. `resolveInvokedCommand(callExpr, { transparentWrappers? })` follows wrappers such as `env`, `sudo`, and `exec` and returns the full `Argv0Resolution` (now re-exported), including the wrapper `chain` and why an effective command is unknowable (for example, `sudo -u x "$prog"`). Commands are enumerated once per file, only when a rule asks. The `dialect` and `shellVersion` accessors return the file's normalized language options. Every helper delegates to `sh-ast/analyze`, so all rules get the same answer.

- [#126](https://github.com/mike-north/eslint-sh/pull/126) [`1421490`](https://github.com/mike-north/eslint-sh/commit/14214909284d443a93c72048d5d7711cf53be553) Thanks [@mike-north](https://github.com/mike-north)! - Add `sourceCode.getCommandSites()` for rules that need every command in a file. It returns one `ShellCommandSite` per command invocation, in source order, from `sh-ast/analyze`'s `enumerateCommands`, including commands inside functions, pipelines, `$(…)`, `<(…)`, `case` arms, and loops. Each entry carries the `CallExpr` node a rule can report on (the same object a `CallExpr` listener receives), its `context` frames (outermost first), its resolved `argv0` and `argv`, and `resolveInvokedCommand(options?)` for following wrappers such as `sudo` and `env`. Assignment-only statements such as `FOO=1` have no entry. Enumeration runs at most once per file and is shared with `getCommandName` and `resolveInvokedCommand`.

  `ShellCommandSite`, `CommandContext`, `WordResolution`, and `ResolveArgv0Options` are now exported as types from the package root, so rules don't need to import `sh-ast/analyze`. The custom-rule tutorial has a new "Every command in the file" section with a runnable example.

- [#279](https://github.com/mike-north/eslint-sh/pull/279) [`fe57027`](https://github.com/mike-north/eslint-sh/commit/fe5702748bff14bf7d08b79992981b691034f0e2) Thanks [@mike-north](https://github.com/mike-north)! - `ShellSourceCode.getLocFromIndex` and `getIndexFromLoc` now count from the start of the text. Before, they counted from where the root node starts, which is the first statement or comment. Any leading blank lines or indentation shifted every location they returned, and `getIndexFromLoc` rejected lines after the last statement. This moves `sh/no-unused-declarations` reports for indented `# uses:` lines, or for lines after a leading blank line, onto the declared name. Before the fix, those reports pointed columns or lines past it. `sh/compat/no-pipe-all` and `sh/compat/no-case-fallthrough` reports in such files move too. Custom rules that call either method get the same correction.

- [#137](https://github.com/mike-north/eslint-sh/pull/137) [`d1d7274`](https://github.com/mike-north/eslint-sh/commit/d1d7274418b7808cb181393c1beced7db60faeae) Thanks [@mike-north](https://github.com/mike-north)! - Give custom rules access to the original sh-ast syntax and its token positions. `sourceCode.getSyntax(node)` returns the sh-ast record a lint view node was parsed from, including the token positions the view leaves out, such as `BinaryCmd.OpPos`. It returns `undefined` for auxiliary views and for objects that did not come from the parser. `sourceCode.getViewNode(record)` maps a record of the file's original parse back to its view node. `sourceCode.getIndexFromSyntaxPos(pos)` and `sourceCode.getLocFromSyntaxPos(pos)` convert an sh-ast byte position into the UTF-16 index and one-based location ESLint uses, so a rule can report on an operator such as `&&`. They throw `RangeError` for invalid, recovered or overflowed positions, and for offsets that are not a character boundary of the file, instead of rounding. The returned records are shared by every rule linting the file and must not be modified. The custom-rule tutorial has a new step, "Report on an operator", with a tested example.

- [#140](https://github.com/mike-north/eslint-sh/pull/140) [`e841b00`](https://github.com/mike-north/eslint-sh/commit/e841b00da96971d84426c63828d2f124e94f2508) Thanks [@mike-north](https://github.com/mike-north)! - Add `@eslint-sh/eslint-plugin/syntax` and `@eslint-sh/eslint-plugin/syntax/analyze`. They re-export
  the complete public surface of `sh-ast` (currently `sh-ast@^0.6.1`) and `sh-ast/analyze` from the
  plugin's own `sh-ast` dependency, the same module instance the language parses with. Custom rules
  that edit or analyze faithful syntax (`walk`, `printSync`, `PrintOptions`, `Node`, `Word`,
  `enumerateCommands`, `DEFAULT_TRANSPARENT_WRAPPERS`, …) no longer need their own `sh-ast` install
  at a matching version. The package root is unchanged and keeps its view-aware exports such as
  `resolveWord(ShellNode)`.

  These subpaths track the plugin's pinned `sh-ast` minor: an `sh-ast` 0.x minor bump is a minor
  bump of the plugin.

  `eslint-sh` now re-exports the plugin root's named exports and provides `eslint-sh/syntax` and
  `eslint-sh/syntax/analyze`, so a project that installs only `eslint-sh` can import
  `resolveWord` and the syntax subpaths under pnpm's strict layout.

- [#179](https://github.com/mike-north/eslint-sh/pull/179) [`30cd7af`](https://github.com/mike-north/eslint-sh/commit/30cd7af73e2c617bce66a7348d15a5cb5abacc67) Thanks [@mike-north](https://github.com/mike-north)! - Add the deployment-target presets `sh.configs['bash-3.2']` and `sh.configs['posix-portable']`, and a guide to running eslint-sh beside shellcheck (`docs/shellcheck.md`). `bash-3.2` sets `languageOptions: { dialect: 'bash', shellVersion: '3.2' }` and enables all seven `sh/compat/*` version gates at `error`. `posix-portable` sets `languageOptions: { dialect: 'posix' }` and enables the same gates, `sh/shebang-matches-dialect`, and `sh/require-strict-mode` configured as `set -eu` (not `pipefail`, which older `dash` and BusyBox `ash` reject), all at `error`. Unlike `recommended` and `agent-authored`, these two presets carry `languageOptions`, because the target they name is their meaning; a `languageOptions` of your own in the same entry overrides them. Compose them after `recommended`: `extends: [sh.configs.recommended, sh.configs['bash-3.2']]`. The umbrella package re-exports both unchanged.

- [#276](https://github.com/mike-north/eslint-sh/pull/276) [`45604e4`](https://github.com/mike-north/eslint-sh/commit/45604e4d01d1fcb91b8bd6c04aa5147bf42e36c6) Thanks [@mike-north](https://github.com/mike-north)! - Tighten the parameter types of the `ShellSourceCode` command and word helpers so passing the wrong node type is a compile error instead of a `TypeError` while linting. `getCommandName` and `resolveInvokedCommand` now take `ShellNodeOf<'CallExpr'>`; `resolveWordText` and the `resolveWord` function now take `ShellNodeOf<'Word'>`. TypeScript callers that pass an unnarrowed `ShellNode` must check `node.type` first. The runtime checks stay for JavaScript callers.

- [#279](https://github.com/mike-north/eslint-sh/pull/279) [`fe57027`](https://github.com/mike-north/eslint-sh/commit/fe5702748bff14bf7d08b79992981b691034f0e2) Thanks [@mike-north](https://github.com/mike-north)! - `sh/require-tty-guard`'s suggestion no longer breaks a script when the statement shares its line with an earlier command that opened a here-document. For a statement spanning several lines, the suggestion used to put a line break after `then`. A here-document's body begins at the next line break, so the rest of the wrapper became part of that body. Such a statement is now wrapped in place: `cat <<EOF; if [ -t 0 ]; then select …; done; fi`. A line break before `fi` is kept only when the statement ends with a here-document of its own. A multi-line statement that starts its own line is wrapped on lines of its own, as before.

- [#286](https://github.com/mike-north/eslint-sh/pull/286) [`693a6b6`](https://github.com/mike-north/eslint-sh/commit/693a6b6035b33f3f6c9cebe071aa5903cd20e102) Thanks [@mike-north](https://github.com/mike-north)! - `sh/no-undeclared-commands` now tells you how to declare the command. With `commentPragma` bound, the report reads "'curl' is used but not declared. Add `# uses: curl` on a line below the shebang." In a file with no shebang, it says `as the first line of the file` instead. Following the message literally clears the finding.

  The text comes from a new optional `DeclarationConvention.declarationHint(command, sourceCode, file)` hook, which returns one sentence, or `null` for a name the convention can't express. A convention without the hook gets the shorter generic `Declare it with the project's declaration convention.` The old trailing clause, `so the script's dependencies are stated up front`, is gone. Update any test or tool that matches the old message text.

### Patch Changes

- [#215](https://github.com/mike-north/eslint-sh/pull/215) [`8a44e0c`](https://github.com/mike-north/eslint-sh/commit/8a44e0c36d95212ecdf1c9661c2db91720b72074) Thanks [@mike-north](https://github.com/mike-north)! - Document continuous integration and editor setup. The `eslint-sh` README gains a "Continuous integration" section with a complete GitHub Actions job, the `eslint` exit codes, how `--max-warnings 0` makes warnings fail, and a pre-commit hook that covers extensionless scripts. A new "Editor setup" section gives the VS Code ESLint extension settings from its documentation and lists exactly what still needs checking by hand in an editor. The command in the shellcheck guide now lints extensionless scripts too.

- [#123](https://github.com/mike-north/eslint-sh/pull/123) [`51fcac1`](https://github.com/mike-north/eslint-sh/commit/51fcac190bfa41cea45b0ee05b409e86a8164298) Thanks [@mike-north](https://github.com/mike-north)! - Document how to lint extensionless shell scripts such as `bin/deploy`. ESLint never lints a file that only a `files` pattern ending in `*` or `/**` matches, so `bin/*` and `bin/**` skip these scripts without a warning. The quickstart and the custom-rule tutorial now use `bin/?*`. A new Troubleshooting entry, "My extensionless scripts aren't being linted", lists patterns that work and shows how to check a file with `npx eslint --print-config bin/deploy`.

- [#131](https://github.com/mike-north/eslint-sh/pull/131) [`ce8baa9`](https://github.com/mike-north/eslint-sh/commit/ce8baa90521fa8cbbe04ed9ec477fcd0ca83afd9) Thanks [@mike-north](https://github.com/mike-north)! - Lint each shell file faster. Building the lint tree now uses per-node-type field plans computed once, maps UTF-8 byte offsets to source positions with a precomputed table instead of encoding every character, and records comments while the tree is built instead of walking it a second time. The tree, node locations and inline-directive behavior are unchanged.

- [#240](https://github.com/mike-north/eslint-sh/pull/240) [`46a47f9`](https://github.com/mike-north/eslint-sh/commit/46a47f948f24c1b6844cfbdfd488ec54d9156cd9) Thanks [@mike-north](https://github.com/mike-north)! - Stop publishing source maps. The `.js.map` and `.d.ts.map` files pointed at `../src/*.ts`, which the packages never shipped, so debuggers and "go to definition" landed on missing files. The packages now ship plain `dist/*.js` (readable `tsc` output with comments kept) and `dist/*.d.ts`, and stack traces name those shipped files directly.

- [#174](https://github.com/mike-north/eslint-sh/pull/174) [`3853261`](https://github.com/mike-north/eslint-sh/commit/3853261093714484dcd441eed9e9d795282b3bdc) Thanks [@mike-north](https://github.com/mike-north)! - `sh/no-eval` now checks `source` and `.` behind transparent wrappers. `command source "$p"` and `builtin . "$p"` report their dynamic path exactly as `source "$p"` does, while `command source ./static.sh` stays clean.

- [#134](https://github.com/mike-north/eslint-sh/pull/134) [`269e423`](https://github.com/mike-north/eslint-sh/commit/269e423c8399a00f2febffab9e08b2477f4d9d3f) Thanks [@mike-north](https://github.com/mike-north)! - Stop `sh/no-secret-flags` from reporting flags that only start with a secret word. The default pattern now skips names that end in `-stdin` or `-file`, such as `--password-stdin`, `--password-file`, and `--token-file`. These flags read the secret from stdin or a file, which is what the rule recommends. It also skips names with a letter directly after the secret word, such as `--author`, `--tokens`, and `--tokenizer`. A digit or a `-segment` after the secret word still reports (`--password2`, `--secret-key`), and `--authkey`, `--authorization`, and `--auth-token` keep reporting. `--access-token` is now reported too. The new default is `^(?!.*-(?:stdin|file)$)--?(?:access-|auth-?)?(?:password|passwd|token|secret|api-?key|auth(?:key|orization)?)(?![a-z])`. A `patterns` option still replaces the default list entirely.

- [#285](https://github.com/mike-north/eslint-sh/pull/285) [`a2f13e2`](https://github.com/mike-north/eslint-sh/commit/a2f13e2afaa02d057d2f1bca8ffd6a7e7cf2dd8c) Thanks [@mike-north](https://github.com/mike-north)! - Both packages now declare `engines.node: "^22.13.0 || >=24"`: Node 22.13 or later on the 22 line, or Node 24 and later. This is the range ESLint 10 supports, minus the end-of-life Node 20 line. Package managers now warn when you install on an older Node, or refuse the install under `engine-strict`. Before this, nothing signaled the problem until something failed at run time.

- [#241](https://github.com/mike-north/eslint-sh/pull/241) [`68bba18`](https://github.com/mike-north/eslint-sh/commit/68bba1829709ecafb0d9168faeb08e0194c4566d) Thanks [@mike-north](https://github.com/mike-north)! - The README's GitHub Actions example now sets `permissions: contents: read`, so the lint job's token is read-only, and the text explains how to pin each action to a commit SHA.

- [#141](https://github.com/mike-north/eslint-sh/pull/141) [`242be62`](https://github.com/mike-north/eslint-sh/commit/242be627805834d8bf45026eccc334c0226eeb8e) Thanks [@mike-north](https://github.com/mike-north)! - Stop `sh/require-strict-mode`'s autofix from inserting `pipefail` into POSIX scripts by default. When `mode` is not configured and `languageOptions.dialect` is `posix`, the rule now requires and inserts `set -eu` (`errexit` and `nounset`). Shells that predate POSIX.1-2024, such as older `dash` and BusyBox `ash`, reject `set -o pipefail`, so the old default could break a working `#!/bin/sh` script. The `bash`, `bats`, `mksh` and `zsh` dialects keep the `set -euo pipefail` default. A configured `mode` always wins, so `mode: ['errexit', 'nounset', 'pipefail']` still requires `pipefail` under `posix`.

- [#135](https://github.com/mike-north/eslint-sh/pull/135) [`61e46e7`](https://github.com/mike-north/eslint-sh/commit/61e46e7ac7b9a0d61a5be7e091d2d107b6262681) Thanks [@mike-north](https://github.com/mike-north)! - Lint shell files faster by requiring sh-ast 0.6.1, which sends parse positions from its WebAssembly parser to JavaScript in a more compact form. On a 700-line script, a warm `Linter.verify` drops from about 57 ms to about 39 ms (median of three runs on the same machine). Lint results, node locations and the public API are unchanged.

- [#114](https://github.com/mike-north/eslint-sh/pull/114) [`ab85008`](https://github.com/mike-north/eslint-sh/commit/ab850086338c69fc85ef76cd533b83506a111f52) Thanks [@mike-north](https://github.com/mike-north)! - Require sh-ast 0.6. `@eslint-sh/eslint-plugin`'s `resolveWord` no longer reports a brace-expandable word such as `{rm,-rf,/x}` as static text: it now reports `{ static: false, reason: 'brace' }`, or `'unsupported'` when backslash handling around the brace makes the outcome uncertain. Quoted braces still resolve to their literal text. Parsing is also faster: on a 700-line script, warm `Linter.verify` drops from about 120 ms to about 48 ms.

- [#216](https://github.com/mike-north/eslint-sh/pull/216) [`5ed3d95`](https://github.com/mike-north/eslint-sh/commit/5ed3d958688b4ef1c21b2cba5820d7bafc65e17f) Thanks [@mike-north](https://github.com/mike-north)! - Add "Test your rule" to the custom-rule tutorial. It shows how to test a custom rule with ESLint's `RuleTester`, with `plugins: { sh }` and `language: 'sh/sh'` set, and covers a valid case, an invalid case with `messageId`, a fixer's `output`, and a suggestion. The runnable example ships as `docs/examples/no-backticks-rule-tester.mjs`. The tutorial's opening no longer points at repository test files.

- [#147](https://github.com/mike-north/eslint-sh/pull/147) [`7e77d99`](https://github.com/mike-north/eslint-sh/commit/7e77d99783b77a7b94e287e5621836f504002819) Thanks [@mike-north](https://github.com/mike-north)! - Fix the shipped custom-rule tutorial example to detect recursive and force short flags across separate words before `--`, while preserving static-word resolution and respecting flag case.

- Updated dependencies [[`8a44e0c`](https://github.com/mike-north/eslint-sh/commit/8a44e0c36d95212ecdf1c9661c2db91720b72074), [`f1b2477`](https://github.com/mike-north/eslint-sh/commit/f1b2477ffda2b52e3e4ab7270db9a8728017e384), [`a7caf62`](https://github.com/mike-north/eslint-sh/commit/a7caf62d9d81c0e42c30d399175f1bcfa7654c18), [`fd4cbf6`](https://github.com/mike-north/eslint-sh/commit/fd4cbf68badfa97783587c1fa57b451d3789105e), [`8d8c37f`](https://github.com/mike-north/eslint-sh/commit/8d8c37faa5693041f08227d609b10b9a43fa0172), [`8423bed`](https://github.com/mike-north/eslint-sh/commit/8423bed9e793daa39a3c4d08a5369db62e063f43), [`8b36bd2`](https://github.com/mike-north/eslint-sh/commit/8b36bd2b3c75af90c0dc5c309e0fa3b28cddab28), [`6740b84`](https://github.com/mike-north/eslint-sh/commit/6740b84e193d17f7d861438ceaf0f3c8e400186f), [`91c20e0`](https://github.com/mike-north/eslint-sh/commit/91c20e06f60d36cac04d25ddc34788af36f5964e), [`c2565c4`](https://github.com/mike-north/eslint-sh/commit/c2565c48a29fb509b50fe74dd583862987e288aa), [`2ff3e34`](https://github.com/mike-north/eslint-sh/commit/2ff3e346357e81e26db0a32f57eeef08ca9e2591), [`51fcac1`](https://github.com/mike-north/eslint-sh/commit/51fcac190bfa41cea45b0ee05b409e86a8164298), [`ce8baa9`](https://github.com/mike-north/eslint-sh/commit/ce8baa90521fa8cbbe04ed9ec477fcd0ca83afd9), [`1f558d7`](https://github.com/mike-north/eslint-sh/commit/1f558d76b70d3c35983a927f7b9ab43a0d924202), [`2e98f7e`](https://github.com/mike-north/eslint-sh/commit/2e98f7eee565d15059e24fe07e2926aac45952e5), [`45dd166`](https://github.com/mike-north/eslint-sh/commit/45dd166486a85d9614db40e8736ea1f710a8daa1), [`d809ba4`](https://github.com/mike-north/eslint-sh/commit/d809ba43112fce2c0f466c959695e6a86c0a0214), [`5d25054`](https://github.com/mike-north/eslint-sh/commit/5d25054a8e6f071c73ed24058c09ea8d7f414636), [`46a47f9`](https://github.com/mike-north/eslint-sh/commit/46a47f948f24c1b6844cfbdfd488ec54d9156cd9), [`3853261`](https://github.com/mike-north/eslint-sh/commit/3853261093714484dcd441eed9e9d795282b3bdc), [`65a58df`](https://github.com/mike-north/eslint-sh/commit/65a58df7775177dff0d4c396dc6fb283b3539db7), [`269e423`](https://github.com/mike-north/eslint-sh/commit/269e423c8399a00f2febffab9e08b2477f4d9d3f), [`a2f13e2`](https://github.com/mike-north/eslint-sh/commit/a2f13e2afaa02d057d2f1bca8ffd6a7e7cf2dd8c), [`8976370`](https://github.com/mike-north/eslint-sh/commit/8976370e9bc76da2caa27814e1e9301e614f22e6), [`932449d`](https://github.com/mike-north/eslint-sh/commit/932449d1141f36396a79593262fe1567727a21ac), [`7800cda`](https://github.com/mike-north/eslint-sh/commit/7800cda5a517e8abaef0a29492f3e5e5b76e7eb6), [`484b55d`](https://github.com/mike-north/eslint-sh/commit/484b55d410ac9b3ae0b2d158d63333b081d6b1a9), [`cd77c0d`](https://github.com/mike-north/eslint-sh/commit/cd77c0d9aa845e30c95af868526f73866c3960ac), [`205555a`](https://github.com/mike-north/eslint-sh/commit/205555ae427ee6a4b00eeb65707a03516782afcd), [`86e690a`](https://github.com/mike-north/eslint-sh/commit/86e690af868ab32c1ed704efba544030f518c9f6), [`8423bed`](https://github.com/mike-north/eslint-sh/commit/8423bed9e793daa39a3c4d08a5369db62e063f43), [`2102a24`](https://github.com/mike-north/eslint-sh/commit/2102a2469fefacac71f564779c4a3afac09a81c1), [`5879fc3`](https://github.com/mike-north/eslint-sh/commit/5879fc363e0698ff5df02f594d90dba58fc34df9), [`e94825d`](https://github.com/mike-north/eslint-sh/commit/e94825d52fe0a1a32b6d8dfa55a49a9ff1c8904b), [`242be62`](https://github.com/mike-north/eslint-sh/commit/242be627805834d8bf45026eccc334c0226eeb8e), [`604f21f`](https://github.com/mike-north/eslint-sh/commit/604f21f9ba9b18ac0c1b4174db83244028c9e595), [`2f07755`](https://github.com/mike-north/eslint-sh/commit/2f07755ac4ca1fe50e2328e8c822e0cc7aad65ac), [`650f6f0`](https://github.com/mike-north/eslint-sh/commit/650f6f06e9ba135294677cba1d2ddfa6b9602290), [`737803c`](https://github.com/mike-north/eslint-sh/commit/737803c7b9cc9979548637ebbd47ef397e8fb4e6), [`46505e5`](https://github.com/mike-north/eslint-sh/commit/46505e5024cbf7f5ddc0ad2b4edd21e8a32ca412), [`1d75fa2`](https://github.com/mike-north/eslint-sh/commit/1d75fa2b7257dd14e1cb44bc40bbf91e5630bc18), [`4f30950`](https://github.com/mike-north/eslint-sh/commit/4f3095087755d3af7e9eaf2dcb5bdf19f843e211), [`f2df8ec`](https://github.com/mike-north/eslint-sh/commit/f2df8ec3a5a935045adf11905aacc41f35016138), [`2c3ea23`](https://github.com/mike-north/eslint-sh/commit/2c3ea236fc9401fa9a6ffa1381b81f42162b649d), [`f457eaf`](https://github.com/mike-north/eslint-sh/commit/f457eaf62b90da10be3a3609c5ffe4f3414138b7), [`a0716d8`](https://github.com/mike-north/eslint-sh/commit/a0716d826ae5e5f72b2d6c48c6f09578543d2f1d), [`e90adb9`](https://github.com/mike-north/eslint-sh/commit/e90adb9fdbcf19d4b5ec0fa85e16f9884d162397), [`b75f86e`](https://github.com/mike-north/eslint-sh/commit/b75f86e5b1c2839d0577833220c1eac7a9bb6b92), [`2b2bdd4`](https://github.com/mike-north/eslint-sh/commit/2b2bdd4d38cee245f25e7d9ed576a37fe5861f12), [`d755a8f`](https://github.com/mike-north/eslint-sh/commit/d755a8fe09635c95a426ec73d714cf65b4c37f36), [`91c20e0`](https://github.com/mike-north/eslint-sh/commit/91c20e06f60d36cac04d25ddc34788af36f5964e), [`61e46e7`](https://github.com/mike-north/eslint-sh/commit/61e46e7ac7b9a0d61a5be7e091d2d107b6262681), [`ab85008`](https://github.com/mike-north/eslint-sh/commit/ab850086338c69fc85ef76cd533b83506a111f52), [`5a40bdf`](https://github.com/mike-north/eslint-sh/commit/5a40bdf80ebd60890cef600080bc30730651ae2b), [`3850d6e`](https://github.com/mike-north/eslint-sh/commit/3850d6ea3ba66e20555ce3d265d67419b766e67a), [`1421490`](https://github.com/mike-north/eslint-sh/commit/14214909284d443a93c72048d5d7711cf53be553), [`fe57027`](https://github.com/mike-north/eslint-sh/commit/fe5702748bff14bf7d08b79992981b691034f0e2), [`d1d7274`](https://github.com/mike-north/eslint-sh/commit/d1d7274418b7808cb181393c1beced7db60faeae), [`e841b00`](https://github.com/mike-north/eslint-sh/commit/e841b00da96971d84426c63828d2f124e94f2508), [`30cd7af`](https://github.com/mike-north/eslint-sh/commit/30cd7af73e2c617bce66a7348d15a5cb5abacc67), [`5ed3d95`](https://github.com/mike-north/eslint-sh/commit/5ed3d958688b4ef1c21b2cba5820d7bafc65e17f), [`45604e4`](https://github.com/mike-north/eslint-sh/commit/45604e4d01d1fcb91b8bd6c04aa5147bf42e36c6), [`fe57027`](https://github.com/mike-north/eslint-sh/commit/fe5702748bff14bf7d08b79992981b691034f0e2), [`31d2695`](https://github.com/mike-north/eslint-sh/commit/31d2695fee6cb502b91a22b57b771773985fdc5b), [`12c2163`](https://github.com/mike-north/eslint-sh/commit/12c21639eae259098340f9c886921e486c8f62fc), [`7e77d99`](https://github.com/mike-north/eslint-sh/commit/7e77d99783b77a7b94e287e5621836f504002819), [`693a6b6`](https://github.com/mike-north/eslint-sh/commit/693a6b6035b33f3f6c9cebe071aa5903cd20e102)]:
  - @eslint-sh/eslint-plugin@0.6.0

## 0.5.0

### Minor Changes

- Require sh-ast 0.5 so the parser resolved by shell rules supplies public traversal with documented ordinary-array mutation limits and current-tree printing. Validate printed fixes through the real ESLint adapter while retaining the original lint tree, source-position snapshot and traversal cache.

### Patch Changes

- Updated dependencies:
  - @eslint-sh/eslint-plugin@0.5.0

## 0.4.0

### Minor Changes

- [#104](https://github.com/mike-north/eslint-sh/pull/104) [`7974a51`](https://github.com/mike-north/eslint-sh/commit/7974a517c10063993517af968a3e80a923457740) Thanks [@mike-north](https://github.com/mike-north)! - Adapt the faithful sh-ast 0.4 syntax API into an ESLint-owned view with lowercase fields, UTF-16 ranges and locations, comment traversal, and selector support. Export ShellNode, ShellFile, ShellComment, ShellPosition, and ShellDialect view types; resolveWord now uses the original parsed Word associated with a lint view. Empty and comment-only files remain valid lint inputs, and syntax diagnostics and fixes retain multibyte source coordinates.

  Derive lint locations from one immutable parse-time position snapshot, avoiding repeated whole-subtree position operations while keeping live parser positions responsive to syntax edits.

- [#70](https://github.com/mike-north/eslint-sh/pull/70) [`7412616`](https://github.com/mike-north/eslint-sh/commit/7412616a48428137e16bfe8c61c64be50a7c01fb) Thanks [@mike-north](https://github.com/mike-north)! - Fix `eslint --fix` leaving a stray whitespace-only line when it removes a disable-directive
  comment that occupies an entire line by itself (e.g. a `# eslint-disable-next-line ...`
  comment on its own line, with nothing else before or after it). The comment's line is now
  removed entirely instead of collapsing to a line containing a single leftover space.

### Patch Changes

- [#70](https://github.com/mike-north/eslint-sh/pull/70) [`7412616`](https://github.com/mike-north/eslint-sh/commit/7412616a48428137e16bfe8c61c64be50a7c01fb) Thanks [@mike-north](https://github.com/mike-north)! - Documentation polish: name the `eslint@^10` peer requirement explicitly in Installation, state
  the `Sh<TypeName>Node` TypeScript-interface ↔ bare selector/`node.type`-name correspondence in
  the selector cookbook, note that `languageOptions` is optional (defaults to `dialect: 'bash'`)
  and reconcile the quickstart config with the custom-rule tutorial's config, document that an
  unknown rule id in a disable directive is a lint-time error, and document (with an upstream
  issue filed and linked) that the invalid-`language`-id error is thrown by ESLint core before
  this plugin's own code runs. Also removes every unshipped `design/*.md` citation from JSDoc
  comments that end up in the published `.d.ts` files. Repoints the two dialect-enforcement
  caveat links in the README from the now-merged `sh-ast` pull request to the durable `sh-ast`
  README section it introduced.
- Updated dependencies [[`7974a51`](https://github.com/mike-north/eslint-sh/commit/7974a517c10063993517af968a3e80a923457740), [`7412616`](https://github.com/mike-north/eslint-sh/commit/7412616a48428137e16bfe8c61c64be50a7c01fb), [`7412616`](https://github.com/mike-north/eslint-sh/commit/7412616a48428137e16bfe8c61c64be50a7c01fb)]:
  - @eslint-sh/eslint-plugin@0.4.0

## 0.3.0

### Minor Changes

- [#66](https://github.com/mike-north/eslint-sh/pull/66) [`6d2ba00`](https://github.com/mike-north/eslint-sh/commit/6d2ba00cc90b6431ec749020e45f5b46fc878a1f) Thanks [@mike-north](https://github.com/mike-north)! - Fix the custom-rule tutorial's example rule so it actually works when copied into a real
  project. The shipped example file is now named `no-rm-rf-rule.mjs` instead of `.js`, so it
  still loads correctly in a default new project (which treats `.js` files as CommonJS and would
  otherwise crash on the example's `import` statement). The example also now imports
  `resolveWord` directly from `@eslint-sh/eslint-plugin`, which now re-exports it, so following
  the tutorial no longer requires installing `sh-ast` separately.

### Patch Changes

- [#65](https://github.com/mike-north/eslint-sh/pull/65) [`25d03fd`](https://github.com/mike-north/eslint-sh/commit/25d03fd409aa18d8fbdab0962105ac94f12d961e) Thanks [@mike-north](https://github.com/mike-north)! - Fix two inaccurate examples in the README's Troubleshooting section: the dialect example now
  shows a construct that genuinely fails under `dialect: 'posix'` (a bash array literal) with its
  real error message, and the missing-`language` entry now documents both real failure modes you
  can hit (a silent fallback to JS parsing, or a hard crash) along with their exact error text and
  the one-line fix.
- Updated dependencies [[`6d2ba00`](https://github.com/mike-north/eslint-sh/commit/6d2ba00cc90b6431ec749020e45f5b46fc878a1f), [`25d03fd`](https://github.com/mike-north/eslint-sh/commit/25d03fd409aa18d8fbdab0962105ac94f12d961e)]:
  - @eslint-sh/eslint-plugin@0.3.0

## 0.2.0

### Minor Changes

- [#58](https://github.com/mike-north/eslint-sh/pull/58) [`a07289b`](https://github.com/mike-north/eslint-sh/commit/a07289bfd212d029c02e7290cbbc050c838f48f0) Thanks [@mike-north](https://github.com/mike-north)! - Upgrade the underlying `sh-ast` shell parser to version 0.3.0. Parsing and linting behavior is
  unchanged; this just picks up the parser's latest release.

### Patch Changes

- Updated dependencies [[`a07289b`](https://github.com/mike-north/eslint-sh/commit/a07289bfd212d029c02e7290cbbc050c838f48f0)]:
  - @eslint-sh/eslint-plugin@0.2.0

## 0.1.1

### Patch Changes

- [#53](https://github.com/mike-north/eslint-sh/pull/53) [`5a7b84c`](https://github.com/mike-north/eslint-sh/commit/5a7b84c756b682250912d8aa19b831771d43310a) Thanks [@mike-north](https://github.com/mike-north)! - Consolidated the install steps, config example, `languageOptions` reference table, and
  capability note into a single quickstart in the `eslint-sh` package's README, added a new
  troubleshooting section there, and trimmed the `@eslint-sh/eslint-plugin` README down to a
  one-line pointer plus its plugin-specific API reference and rule-authoring content, so the
  same setup steps aren't repeated (and don't drift) across multiple READMEs. Removed leftover
  "not yet published" placeholder language now that publishing is imminent.
- Updated dependencies [[`5a7b84c`](https://github.com/mike-north/eslint-sh/commit/5a7b84c756b682250912d8aa19b831771d43310a)]:
  - @eslint-sh/eslint-plugin@0.1.1

## 0.1.0

### Minor Changes

- [#29](https://github.com/mike-north/eslint-sh/pull/29) [`bdd55b3`](https://github.com/mike-north/eslint-sh/commit/bdd55b339540fe765ac9ee62abd55d19236fe7d3) Thanks [@mike-north](https://github.com/mike-north)! - `ShellSourceCode` now implements the suppression and inline-config surface: `getDisableDirectives()`
  recognizes all four disable-comment forms (`# eslint-disable`, `# eslint-enable`,
  `# eslint-disable-line`, `# eslint-disable-next-line`) with rule lists and `-- justification`
  capture, and `getInlineConfigNodes()`/`applyInlineConfig()` support whole-file inline rule config
  (`# eslint rule-a: "error"`). `languageOptions.directivePrefix` lets consumers configure a
  non-default directive prefix (default `"eslint"`). `linterOptions.reportUnusedDisableDirectives`
  now reports unused directives with no plugin-side special-casing, matching `@eslint/json`'s
  `JSONSourceCode` precedent.

- [#24](https://github.com/mike-north/eslint-sh/pull/24) [`53b5c37`](https://github.com/mike-north/eslint-sh/commit/53b5c373407d9a77d3e4a2295b1c262956b3e4ba) Thanks [@mike-north](https://github.com/mike-north)! - Add `@eslint-sh/eslint-plugin`: the `ShellLanguage`/`ShellSourceCode` core that lets ESLint 10
  parse and traverse shell scripts via `language: "sh/sh"`, backed by `sh-ast`. Parse
  failures surface as fatal lint messages at mvdan/sh's real reported position; `languageOptions`
  supports `dialect` (`bash`/`posix`/`mksh`/`bats`/`zsh`) and `shellVersion`. `plugin.rules` is
  empty at this milestone — rules and shared configs land in a later milestone. The `eslint-sh`
  umbrella now re-exports this plugin object as its default export (replacing the placeholder).

- [#7](https://github.com/mike-north/eslint-sh/pull/7) [`9fd7e29`](https://github.com/mike-north/eslint-sh/commit/9fd7e29e564f00577e7f80bc74533e27e127d849) Thanks [@mike-north](https://github.com/mike-north)! - Remove the dependency on the now-deleted core placeholder workspace package and replace it with a
  minimal placeholder export of `eslint-sh`'s own. `eslint-sh` is unpublished, so this is not a
  breaking release; it will eventually re-export the `@eslint-sh/eslint-plugin` plugin object per
  `design/PACKAGES.md`.

- [#28](https://github.com/mike-north/eslint-sh/pull/28) [`ef91168`](https://github.com/mike-north/eslint-sh/commit/ef91168876a4971df6fc6b96f5b28e2f5bb652fe) Thanks [@mike-north](https://github.com/mike-north)! - `ShellLanguage` now implements `matchesSelectorClass`, adding the six launch esquery selector
  classes for selector-first rule authoring against shell trees: `:command` (`CallExpr`), `:loop`
  (`ForClause`/`WhileClause`), `:conditional` (`IfClause`/`CaseClause`), `:expansion` (`ParamExp`/
  `CmdSubst`/`ArithmExp`/`ProcSubst`), `:quoted` (`SglQuoted`/`DblQuoted`), and `:function`
  (`FuncDecl`). A copy-paste selector cookbook ships alongside it at
  `packages/eslint-plugin/docs/selectors.md`.

- [#31](https://github.com/mike-north/eslint-sh/pull/31) [`8d21f54`](https://github.com/mike-north/eslint-sh/commit/8d21f54249abba17ec4e61fa1752945ed293f076) Thanks [@mike-north](https://github.com/mike-north)! - The plugin now parses shell scripts via the `sh-ast` registry dependency (a standalone,
  mvdan/sh-backed parser package) instead of an in-repo parser. `sh-ast@0.1.0` carries normalizer
  fixes not present in the previous in-repo copy — most notably, loop bodies (`for`/`while`) are
  now correctly populated and traversed, so rules that visit inside a loop body will now see those
  nodes. The public `ShellLanguage`/`ShellSourceCode` surface, node type names, and normalized AST
  shape are unchanged.

- [#40](https://github.com/mike-north/eslint-sh/pull/40) [`bdaf168`](https://github.com/mike-north/eslint-sh/commit/bdaf168f3bb0b5013348024ab16ac868a09e1e91) Thanks [@mike-north](https://github.com/mike-north)! - `languageOptions.shellVersion` is now validated to a `MAJOR[.MINOR]` numeric shape. Previously any
  string — including `''` and `'not-a-version'` — was silently accepted; invalid values now throw a
  `TypeError` naming the option, the received value, and the accepted shape, matching the existing
  `dialect` validator's style. This is a behavior change for configs that were relying on invalid
  `shellVersion` values being silently ignored, so it ships as a minor release per this project's 0.x
  semver policy (breaking changes ship as minor, never major, before 1.0).

### Patch Changes

- [#46](https://github.com/mike-north/eslint-sh/pull/46) [`1052e44`](https://github.com/mike-north/eslint-sh/commit/1052e44f17295316103548073445b433aace7b23) Thanks [@mike-north](https://github.com/mike-north)! - Documented the `languageOptions` schema (`dialect`, `shellVersion`, `directivePrefix`) in a
  reference table in both READMEs, listing the allowed values, default, and effect of each option.
  Added a plain-language note above the usage example clarifying that this release reports shell
  syntax (parse) errors only, so a "0 problems" result means the script parsed, not that it is
  free of problems. Shipped the selector cookbook with `@eslint-sh/eslint-plugin`, changed README
  references to package-relative links that resolve for registry users, and removed internal design
  and milestone terminology from the published README prose.

- [#48](https://github.com/mike-north/eslint-sh/pull/48) [`5cefa3d`](https://github.com/mike-north/eslint-sh/commit/5cefa3d78a9cde8f7138a1354e48586d161b9fec) Thanks [@mike-north](https://github.com/mike-north)! - Updated the npm description and README taglines to describe what ships today: shell script
  parsing and syntax-error reporting for ESLint, with custom-rule authoring over a typed shell
  AST. Previously the tagline read "Lint your shell scripts with ESLint", which could be misread
  as promising built-in lint rules that are not implemented yet. Added a short Roadmap note to
  each README indicating that built-in lint rules and shared configs are planned.

- [#45](https://github.com/mike-north/eslint-sh/pull/45) [`4879c20`](https://github.com/mike-north/eslint-sh/commit/4879c207d29af54131d4942ae824cdab1d9248bb) Thanks [@mike-north](https://github.com/mike-north)! - Add a step-by-step tutorial for writing your own lint rules, showing how to turn a selector from
  the cookbook into a complete, working rule and wire it into your ESLint config. The tutorial and
  its runnable example files now ship with the package itself, and are linked from the selector
  cookbook and the package README.

- [#43](https://github.com/mike-north/eslint-sh/pull/43) [`3b93b4b`](https://github.com/mike-north/eslint-sh/commit/3b93b4b72a6077ac22fa07e84d649ce214a7bde4) Thanks [@mike-north](https://github.com/mike-north)! - Fixed the `eslint-sh` and `@eslint-sh/eslint-plugin` READMEs' Status sections, which falsely
  claimed disable directives / inline config were out of scope for this milestone — that surface
  (`getDisableDirectives()`, `getInlineConfigNodes()`, `applyInlineConfig()`, all four
  `# eslint-disable*` forms, `noInlineConfig` interplay) is implemented and works through ESLint's
  native machinery. Also documented the previously-undocumented
  `languageOptions.directivePrefix` option and aligned the `validateLanguageOptions` doc comment
  with `validateShellLanguageOptions`'s option list.

- [#41](https://github.com/mike-north/eslint-sh/pull/41) [`0ac38ae`](https://github.com/mike-north/eslint-sh/commit/0ac38ae594bd4c552dbd684b712a7a3fd6e91785) Thanks [@mike-north](https://github.com/mike-north)! - Renamed the quick-start config example in the `eslint-sh` and `@eslint-sh/eslint-plugin`
  READMEs from `eslint.config.js` to `eslint.config.mjs`. The documented `import`-based example
  crashed with `SyntaxError: Cannot use import statement outside a module` in the common case of a
  fresh CommonJS project (`npm init -y`); `.mjs` is always parsed as ESM regardless of the
  project's `"type"` field, so the copy-paste example now works without also requiring
  `"type": "module"`.

- [#42](https://github.com/mike-north/eslint-sh/pull/42) [`8184ebb`](https://github.com/mike-north/eslint-sh/commit/8184ebb58e0c4f04a4ecd401e51d17107d09e69d) Thanks [@mike-north](https://github.com/mike-north)! - Fatal parse-error lint messages no longer embed a duplicated `path:line:col:` prefix in the
  message text. mvdan/sh's formatted error string already carries that prefix, but ESLint separately
  renders the same position from the lint message's `line`/`column` fields — the prefix was
  appearing twice and, for absolute file paths, exposing the sandbox-absolute path a second time
  inside the message body. The reported `line`/`column` are unchanged; only the message text is
  cleaned up.
- Updated dependencies [[`1052e44`](https://github.com/mike-north/eslint-sh/commit/1052e44f17295316103548073445b433aace7b23), [`5cefa3d`](https://github.com/mike-north/eslint-sh/commit/5cefa3d78a9cde8f7138a1354e48586d161b9fec), [`4879c20`](https://github.com/mike-north/eslint-sh/commit/4879c207d29af54131d4942ae824cdab1d9248bb), [`bdd55b3`](https://github.com/mike-north/eslint-sh/commit/bdd55b339540fe765ac9ee62abd55d19236fe7d3), [`53b5c37`](https://github.com/mike-north/eslint-sh/commit/53b5c373407d9a77d3e4a2295b1c262956b3e4ba), [`3b93b4b`](https://github.com/mike-north/eslint-sh/commit/3b93b4b72a6077ac22fa07e84d649ce214a7bde4), [`0ac38ae`](https://github.com/mike-north/eslint-sh/commit/0ac38ae594bd4c552dbd684b712a7a3fd6e91785), [`ef91168`](https://github.com/mike-north/eslint-sh/commit/ef91168876a4971df6fc6b96f5b28e2f5bb652fe), [`8184ebb`](https://github.com/mike-north/eslint-sh/commit/8184ebb58e0c4f04a4ecd401e51d17107d09e69d), [`8d21f54`](https://github.com/mike-north/eslint-sh/commit/8d21f54249abba17ec4e61fa1752945ed293f076), [`bdaf168`](https://github.com/mike-north/eslint-sh/commit/bdaf168f3bb0b5013348024ab16ac868a09e1e91)]:
  - @eslint-sh/eslint-plugin@0.1.0
