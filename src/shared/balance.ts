import defaults from '../../config/balance.json';

/** All tunable gameplay numbers. The source of truth is config/balance.json. */
export type Balance = typeof defaults;

export const DEFAULT_BALANCE: Balance = defaults;

/**
 * Deep-merges a (possibly partial) override on top of the defaults. Unknown keys
 * and wrong types are reported instead of silently breaking the simulation.
 */
export function mergeBalance(override: unknown, warnings: string[] = []): Balance {
  const merge = (base: unknown, over: unknown, path: string): unknown => {
    if (over === undefined) return base;
    if (typeof base === 'number') {
      if (typeof over === 'number' && Number.isFinite(over)) return over;
      warnings.push(`${path}: expected a number`);
      return base;
    }
    if (base && typeof base === 'object') {
      if (!over || typeof over !== 'object') {
        warnings.push(`${path}: expected an object`);
        return base;
      }
      const result: Record<string, unknown> = { ...(base as Record<string, unknown>) };
      for (const [key, value] of Object.entries(over)) {
        if (!(key in result)) warnings.push(`${path}.${key}: unknown key`);
        else result[key] = merge(result[key], value, `${path}.${key}`);
      }
      return result;
    }
    return base;
  };
  return merge(defaults, override, 'balance') as Balance;
}
