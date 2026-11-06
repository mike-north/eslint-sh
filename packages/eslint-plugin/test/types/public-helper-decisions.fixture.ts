/** Public root annotations survive while runtime construction and split helpers are unavailable. */
import sh, {
  defineShellRule,
  getDeclaredCommands,
  resolveDeclarationConvention,
} from '@eslint-sh/eslint-plugin';
import type { ShellLanguage, ShellSourceCode, WordResolution } from '@eslint-sh/eslint-plugin';
import type {
  ShellLanguage as UmbrellaLanguage,
  ShellSourceCode as UmbrellaSource,
} from '../../../eslint-sh/src/index.js';
import * as runtimeRoot from '@eslint-sh/eslint-plugin';
import * as umbrellaRoot from '../../../eslint-sh/src/index.js';
// @ts-expect-error -- lint-view resolution belongs to the source-code instance.
import { resolveWord as _removedResolveWord } from '@eslint-sh/eslint-plugin';
// @ts-expect-error -- split reading is not a public API.
import { readDeclaredCommands as _removedReadDeclaredCommands } from '@eslint-sh/eslint-plugin';
// @ts-expect-error -- binding no longer exposes a separate public context.
import type { DeclarationConventionBindingContext as _removedBindingContext } from '@eslint-sh/eslint-plugin';
// @ts-expect-error -- reading no longer exposes a separate public context.
import type { DeclarationReadContext as _removedReadContext } from '@eslint-sh/eslint-plugin';

/** A registered language is usable as a public annotation through either root. @internal */
export const language: ShellLanguage = sh.languages.sh;
/** The umbrella preserves the same registered instance type. @internal */
export const umbrellaLanguage: UmbrellaLanguage = sh.languages.sh;

/** Rules receive the typed source instance from ESLint. @internal */
export const rule = defineShellRule({
  meta: { schema: [], messages: {} },
  create(context) {
    const source: ShellSourceCode = context.sourceCode;
    const _umbrellaSource: UmbrellaSource = source;
    getDeclaredCommands(context);
    resolveDeclarationConvention({ settings: context.settings });
    return {
      Word(word) {
        const _resolution: WordResolution = source.resolveWord(word);
      },
    };
  },
});

/* eslint-disable @typescript-eslint/no-unsafe-call -- Deliberately nonexistent constructors are negative TypeScript contract cases. */
/** Type-only imports cannot expose a constructor or instanceof operand. @internal */
export function invalid(source: ShellSourceCode): void {
  // @ts-expect-error -- a public annotation is not a constructor value.
  new runtimeRoot.ShellLanguage();
  // @ts-expect-error -- a public annotation is not a constructor value.
  new runtimeRoot.ShellSourceCode({ text: '', ast: source.ast });
  // @ts-expect-error -- umbrella types also have no public constructor value.
  new umbrellaRoot.ShellLanguage();
  // @ts-expect-error -- umbrella types also have no instanceof value.
  const _umbrellaInstance = source instanceof umbrellaRoot.ShellSourceCode;
  // @ts-expect-error -- runtime instanceof needs a value export.
  const _pluginInstance = source instanceof runtimeRoot.ShellSourceCode;
}
