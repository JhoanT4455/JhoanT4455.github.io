/** Small, pure functions for the decisions around an A/B test. Money can be in any currency, as long as it is the same one. */

const positive = (value, name) => {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} must be above zero`);
  return value;
};
const oneToFive = (value, name) => {
  if (!Number.isInteger(value) || value < 1 || value > 5) throw new RangeError(`${name} must be a whole number from 1 to 5`);
  return value;
};

/** Sources that count as evidence. An opinion is not on the list. */
export const EVIDENCE = ['analytics', 'heatmap', 'recording', 'survey', 'review', 'support', 'user-test', 'past-test'];

/**
 * Confidence comes from the evidence, so nobody can type a 5 for a favourite idea.
 * No evidence is 1. Every different source adds one, up to 5.
 */
export function confidence(evidence = []) {
  const unknown = evidence.filter((source) => !EVIDENCE.includes(source));
  if (unknown.length) throw new RangeError(`Unknown evidence: ${unknown.join(', ')}`);
  return Math.min(5, 1 + new Set(evidence).size);
}

/** Best idea first. `ease` is 5 for an hour of work and 1 for weeks. Ties go to the idea with more impact. */
export function rankIdeas(ideas) {
  return ideas
    .map((idea) => {
      const sure = confidence(idea.evidence);
      const score = oneToFive(idea.impact, 'impact') + sure + oneToFive(idea.ease, 'ease');
      return { ...idea, confidence: sure, score, next: sure === 1 ? 'research first' : score >= 12 ? 'test now' : score >= 8 ? 'test later' : 'park' };
    })
    .sort((a, b) => b.score - a.score || b.impact - a.impact);
}

const PARTS = { evidence: 'what you saw', change: 'the change', audience: 'who sees it', metric: 'the main number', direction: 'up or down', minimum: 'the smallest lift that matters' };

/** One sentence for the team, or the list of parts that are missing. */
export function hypothesis(input) {
  const missing = Object.keys(PARTS).filter((key) => input[key] === undefined || input[key] === '').map((key) => PARTS[key]);
  if (missing.length) return { ok: false, missing };
  if (!['up', 'down'].includes(input.direction)) throw new RangeError('direction must be up or down');
  const { evidence, change, audience, metric, direction, minimum } = input;
  return { ok: true, text: `Because ${evidence}, we believe that ${change} for ${audience} will move ${metric} ${direction} by at least ${positive(minimum, 'minimum') * 100}%.` };
}

/**
 * Where the funnel loses more than expected, and what the gap is worth.
 * `expected` is the share that should continue to the next step. It is your target, so it must come from your own history.
 * The amount is a ceiling: it assumes that the recovered visitors buy like the others.
 */
export function funnelGaps(steps, { orderValue }) {
  positive(orderValue, 'orderValue');
  if (steps.length < 2) throw new RangeError('A funnel needs two steps or more');
  const share = steps.slice(1).map((step, i) => {
    if (step.count > steps[i].count) throw new RangeError(`${step.name} is higher than ${steps[i].name}`);
    return step.count / positive(steps[i].count, steps[i].name);
  });
  return steps.slice(1)
    .map((step, i) => {
      const rest = share.slice(i + 1).reduce((all, s) => all * s, 1);
      const extra = Math.max(0, (step.expected ?? share[i]) - share[i]) * steps[i].count;
      return { from: steps[i].name, to: step.name, actual: share[i], expected: step.expected ?? null, worth: extra * rest * orderValue };
    })
    .sort((a, b) => b.worth - a.worth);
}

/** Conversion and order value can move in opposite directions. Revenue per visitor joins them. */
export function revenuePerVisitor({ visitors, orders, revenue }) {
  positive(visitors, 'visitors');
  return { conversion: orders / visitors, orderValue: orders ? revenue / orders : 0, perVisitor: revenue / visitors };
}

/** For each free shipping limit: the orders that already pass it, and the ones close enough to reach it. */
export function shippingLimits(orderValues, limits, { reach = 0.25 } = {}) {
  if (!orderValues.length) throw new RangeError('orderValues is empty');
  const total = orderValues.length;
  return limits.map((limit) => {
    const close = positive(limit, 'limit') * (1 - reach);
    return {
      limit,
      alreadyThere: orderValues.filter((v) => v >= limit).length / total,
      closeEnough: orderValues.filter((v) => v < limit && v >= close).length / total,
    };
  });
}

/** Full weeks only, and never less than two, so every weekday counts the same. */
export function weeksNeeded({ perVersion, versions = 2, visitorsPerWeek }) {
  return Math.max(2, Math.ceil((positive(perVersion, 'perVersion') * versions) / positive(visitorsPerWeek, 'visitorsPerWeek')));
}

/** What to do when the store is small. More than eight weeks mixes seasons and returning visitors. */
export function method(plan) {
  const weeks = weeksNeeded(plan);
  if (weeks <= 8) return { weeks, use: 'A/B test' };
  return { weeks, use: 'no A/B test', instead: 'Fix clear problems, talk to customers, or test a bigger change on a page with more traffic' };
}
