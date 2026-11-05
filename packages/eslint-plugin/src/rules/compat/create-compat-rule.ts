/**
 * `createCompatRule`: the factory every `compat/*` rule is built with.
 *
 * A compat rule reports one gated feature (a row of the gate table in
 * `./version-gates.ts`) wherever a file uses it while its `languageOptions`
 * say the feature is unavailable. The factory owns the gate decision, so no
 * compat rule reads `minBashVersion` or `dialect` itself:
 *
 * - when {@link isFeatureAvailable} says the feature is available, the rule
 *   returns no listeners at all, so it costs nothing and cannot report;
 * - otherwise the rule's own `create()` runs and receives the
 *   {@link GateDescription} (`required`, `target`) to interpolate into its
 *   messages as `{{required}}` and `{{target}}`.
 *
 * Compat rules have no options: what they gate on is the language options,
 * which the user already sets once for the whole file set.
 */
import { createRule } from '../create-rule.js';
import type { BuiltInRuleMeta } from '../create-rule.js';
import type { ShellRule, ShellRuleContext, ShellRuleVisitor } from '../define-shell-rule.js';
import { describeGate, isFeatureAvailable } from './version-gates.js';
import type { CompatFeature, GateDescription } from './version-gates.js';

/**
 * What a compat rule hands to {@link createCompatRule}.
 *
 * @internal
 */
export interface CompatRuleSpec<MessageIds extends string> {
  /**
   * The registry name, always under the `compat/` namespace
   * (`compat/no-mapfile`, written `sh/compat/no-mapfile` in a config). Its
   * docs page is `docs/rules/compat/<name>.md`.
   */
  readonly name: `compat/${string}`;
  /** The gate-table row this rule enforces. */
  readonly feature: CompatFeature;
  /** The rule's metadata; `schema` is fixed to `[]` by the factory. */
  readonly meta: Omit<BuiltInRuleMeta<[], MessageIds>, 'schema'>;
  /**
   * Builds the listeners for a file in which the feature is unavailable.
   * `gate` describes the requirement and the file's target for messages.
   */
  readonly create: (
    context: ShellRuleContext<[], MessageIds>,
    gate: GateDescription,
  ) => ShellRuleVisitor;
}

/**
 * Builds a `compat/*` rule: a built-in rule (through `createRule`) that is
 * a no-op unless the file's `languageOptions` make `spec.feature`
 * unavailable.
 *
 * @internal
 */
export function createCompatRule<MessageIds extends string>(
  spec: CompatRuleSpec<MessageIds>,
): ShellRule<[], MessageIds> {
  const { name, feature, meta, create } = spec;
  return createRule<[], MessageIds>({
    name,
    meta: { ...meta, schema: [] },
    create(context) {
      const { languageOptions } = context;
      if (isFeatureAvailable(feature, languageOptions)) return {};
      return create(context, describeGate(feature, languageOptions));
    },
  });
}

/**
 * What a compat rule that reports several gate-table rows hands to
 * {@link createMultiFeatureCompatRule}: one rule for one construct whose
 * minimum version depends on how it is written (such as `${v@op}`, where
 * the operator decides the release).
 *
 * @internal
 */
export interface MultiFeatureCompatRuleSpec<MessageIds extends string> extends Omit<
  CompatRuleSpec<MessageIds>,
  'feature' | 'create'
> {
  /** The gate-table rows this rule enforces. */
  readonly features: readonly CompatFeature[];
  /**
   * Builds the listeners for a file in which at least one of `features` is
   * unavailable. `gates` holds a {@link GateDescription} for exactly the
   * unavailable ones, so a feature missing from it must not be reported.
   */
  readonly create: (
    context: ShellRuleContext<[], MessageIds>,
    gates: ReadonlyMap<CompatFeature, GateDescription>,
  ) => ShellRuleVisitor;
}

/**
 * Builds a `compat/*` rule over several gate-table rows: a no-op unless the
 * file's `languageOptions` make at least one of `spec.features`
 * unavailable, and then given the description of each unavailable one.
 *
 * @internal
 */
export function createMultiFeatureCompatRule<MessageIds extends string>(
  spec: MultiFeatureCompatRuleSpec<MessageIds>,
): ShellRule<[], MessageIds> {
  const { name, features, meta, create } = spec;
  return createRule<[], MessageIds>({
    name,
    meta: { ...meta, schema: [] },
    create(context) {
      const { languageOptions } = context;
      const gates = new Map<CompatFeature, GateDescription>();
      for (const feature of features) {
        if (!isFeatureAvailable(feature, languageOptions)) {
          gates.set(feature, describeGate(feature, languageOptions));
        }
      }
      if (gates.size === 0) return {};
      return create(context, gates);
    },
  });
}
