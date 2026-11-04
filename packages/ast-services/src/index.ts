/** Exposes the non-lint services over the `sh-ast` parser as one package boundary. */
export { format, type FormatOptions } from './format.js';
export { FormatSyntaxError } from './format-syntax-error.js';
export { createEditor, type Editor } from './editor.js';
export {
  EditOverlapError,
  ForeignNodeError,
  InvalidNodeError,
  type TextEdit,
} from './edit-errors.js';
export {
  harvestCommands,
  _harvestEnumeratedCommands,
  harvestFileCommands,
  type CommandUsage,
  type CommandUsageBase,
  type DynamicCommandUsage,
  type HarvestCommandsOptions,
  type HarvestFileOptions,
  type HarvestVariant,
  type StaticCommandUsage,
} from './harvest/harvest-commands.js';
export { defaultHarvestWrappers } from './harvest/wrappers.js';
