/**
 * The helpers bats-core defines for every test file: data for the command
 * harvest under the `bats` dialect, never rule logic.
 *
 * A `.bats` file runs inside bats, which defines these as shell functions
 * before any test runs. They are not external commands, so a test file never
 * declares them. They are not defined in the file either, so the harvest's
 * in-file function check cannot see them. Hence this list.
 *
 * Source: the bats-core manual, "Writing tests": `run` ("Test other
 * commands"), `bats_pipe` ("Run commands with pipes"), `load` and
 * `bats_load_safe` ("Share common code"), `bats_load_library` ("Load system
 * wide libraries"), `skip` ("Easily skip tests"),
 * `bats_require_minimum_version`, and `bats_test_function` ("Dynamic test
 * registration").
 *
 * Absent by design: the hooks a test file defines itself (`setup`,
 * `teardown`, `setup_file`, `teardown_file`, `bats::on_failure`), which the
 * in-file function check already covers, and helpers from separately
 * installed libraries such as bats-assert (`assert_success`), which are not
 * part of bats-core.
 *
 * @see https://bats-core.readthedocs.io/en/stable/writing-tests.html
 */
import type { WrapperSpec } from 'sh-ast/analyze';

/**
 * Every helper function bats-core provides to test files.
 *
 * @internal
 */
export const BATS_HELPERS: readonly string[] = Object.freeze([
  'run',
  'bats_pipe',
  'load',
  'bats_load_safe',
  'bats_load_library',
  'skip',
  'bats_require_minimum_version',
  'bats_test_function',
]);

/**
 * bats' `run`, as a transparent wrapper: it runs the command after its own
 * options and captures the result, so `run curl x` uses `curl`.
 * Only the exact function name has these semantics; an executable path such
 * as `/tmp/run` is an external dependency whose arguments remain opaque.
 *
 * Its options, all before the command (bats-core manual, "`run`: Test other
 * commands"): `-N` (expect exit status N, 0–255), `!` (expect a nonzero
 * status), `--keep-empty-lines`, `--separate-stderr`, and `--` to end option
 * parsing. `!` is not dash-prefixed, but `noArgFlags` matches it as an exact
 * word all the same.
 *
 * @see https://bats-core.readthedocs.io/en/stable/writing-tests.html#run-test-other-commands
 * @internal
 */
export const BATS_RUN_WRAPPER: WrapperSpec = Object.freeze({
  names: Object.freeze(['run']),
  shellBuiltin: true,
  noArgFlags: Object.freeze(['!', '--keep-empty-lines', '--separate-stderr']),
  noArgFlagPattern: /^-\d+$/u,
});
