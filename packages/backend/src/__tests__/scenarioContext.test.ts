/**
 * Where scenarios are set, and which organisation they are about.
 *
 * Both rules exist because the programme's reviewer measured the output and found it
 * lopsided: 7,328 UK markers across Steps 7 and 8 with zero references to the UAE on a Dubai
 * programme, and "Meridian Retail" in 59 of 89 case studies.
 */

import {
  scenarioProfileFor,
  isUkSetting,
  scenarioDirective,
  INTERNATIONAL_BALANCE_RULE,
  ukLawInNonUkCases,
  ukLawRepairNote,
} from '../services/scenarioContext';
import { scenarioExpansionPrompt } from '../services/caseStudySpec';

describe('scenarioProfileFor', () => {
  it('is deterministic, so a regenerated module keeps its organisation', () => {
    // An author who regenerates one module should not find the company renamed under them.
    expect(scenarioProfileFor(7)).toEqual(scenarioProfileFor(7));
  });

  it('does not make any one region the default', () => {
    const regions = Array.from({ length: 46 }, (_, i) => scenarioProfileFor(i).region);
    const counts = regions.reduce<Record<string, number>>((acc, r) => {
      acc[r] = (acc[r] || 0) + 1;
      return acc;
    }, {});
    // Seven regions over 46 modules: none should hold more than a fifth of the programme.
    // Before this, one region held effectively all of it.
    const worst = Math.max(...Object.values(counts));
    expect(worst).toBeLessThanOrEqual(Math.ceil(46 / 5));
  });

  it('includes the UAE/GCC, which the programme had none of', () => {
    const regions = Array.from({ length: 46 }, (_, i) => scenarioProfileFor(i).region);
    expect(regions.some((r) => r.includes('UAE'))).toBe(true);
  });

  it('keeps the UK in the rotation without letting it dominate', () => {
    // The objection was to the UK being the default, not to its presence.
    const regions = Array.from({ length: 46 }, (_, i) => scenarioProfileFor(i).region);
    const uk = regions.filter((r) => r.includes('United Kingdom')).length;
    expect(uk).toBeGreaterThan(0);
    expect(uk).toBeLessThanOrEqual(Math.ceil(46 / 5));
  });

  it('gives 46 consecutive modules 46 distinct organisations', () => {
    // This is the fix for "Meridian Retail" appearing in 59 of 89 cases: names are assigned,
    // not invented independently ninety-two times over.
    const names = Array.from({ length: 46 }, (_, i) => scenarioProfileFor(i).organisation);
    expect(new Set(names).size).toBe(46);
  });

  it('varies industry and size independently of region', () => {
    const sameRegion = [0, 7, 14, 21].map((i) => scenarioProfileFor(i));
    expect(new Set(sameRegion.map((p) => p.region)).size).toBe(1);
    // Otherwise every UAE case would be a retailer.
    expect(new Set(sameRegion.map((p) => p.industry)).size).toBeGreaterThan(1);
  });

  it('survives a nonsense index rather than throwing', () => {
    for (const bad of [-3, NaN, 1.7]) {
      expect(scenarioProfileFor(bad as number).organisation).toBeTruthy();
    }
  });
});

describe('scenarioDirective', () => {
  const text = scenarioDirective(scenarioProfileFor(0), 'Introduction to Management');

  it('names the organisation and forbids inventing another', () => {
    expect(text).toContain(scenarioProfileFor(0).organisation);
    expect(text).toMatch(/Do NOT invent a\s+different company/i);
  });

  it('separates UK spelling from a UK setting', () => {
    // The single line "Use UK English spelling throughout" is what produced the bias.
    expect(text).toMatch(/SPELLING/);
    expect(text).toMatch(/does NOT mean the scenario is\s+British/i);
  });

  it('restricts national law to modules where it is relevant', () => {
    expect(text).toMatch(/Bribery Act/);
    expect(text).toMatch(/ONLY where the module's own topics or outcomes/i);
  });

  it('names the module so the setting is visibly per-module', () => {
    expect(text).toContain('Introduction to Management');
  });
});

describe('INTERNATIONAL_BALANCE_RULE', () => {
  it("states the balance in the reviewer's own terms", () => {
    expect(INTERNATIONAL_BALANCE_RULE).toMatch(/UAE\/GCC/);
    expect(INTERNATIONAL_BALANCE_RULE).toMatch(/Asia-Pacific/);
    expect(INTERNATIONAL_BALANCE_RULE).toMatch(/jurisdiction-neutral/);
  });
});

describe("the reviewer's second round of scenario defects", () => {
  it('gives a company an industry that fits its name', () => {
    // She found four: "Broadleaf Utilities is a fashion and apparel scale-up", "Cortado
    // Foods... construction and real estate", "Vantage Rail is a healthcare services SME",
    // "Kilimanjaro Telecom... education technology". Industry used to be rotated separately
    // from the name and simply collided with it.
    const expected = {
      'Broadleaf Utilities': 'utilities',
      'Cortado Foods': 'food',
      'Vantage Rail': 'rail',
      'Kilimanjaro Telecom': 'telecommunications',
      'Silverbirch Publishing': 'publishing',
      'Khaleej Renewables': 'renewable',
      'Straits Clinics': 'healthcare',
      'Atlas Coast Construction': 'construction',
    };
    const seen = {};
    for (let i = 0; i < 46; i += 1) {
      const p = scenarioProfileFor(i);
      seen[p.organisation] = p.industry;
    }
    for (const [org, mustContain] of Object.entries(expected)) {
      if (seen[org]) expect(seen[org]).toContain(mustContain);
    }
  });

  it('pins one headcount per company so its two cases cannot disagree', () => {
    // Khaleej Renewables had 6,500 employees in one case and 7,800 in its pair; the two
    // cases are separate model calls that never see each other.
    const p = scenarioProfileFor(5);
    expect(typeof p.headcount).toBe('number');
    expect(p.headcount).toBeGreaterThan(0);
    const text = scenarioDirective(p, 'Any module');
    expect(text).toContain('approximately ' + p.headcount + ' employees');
    expect(text).toMatch(/must use these exact/i);
  });

  it('forbids UK statutes outside the UK, and permits them inside it', () => {
    // A Nairobi construction case aligned its compliance to the UK Bribery Act, and a Gulf
    // food producer did the same.
    const all = Array.from({ length: 46 }, (_, i) => scenarioProfileFor(i));
    const uk = all.find((p) => p.region.startsWith('United Kingdom'));
    const nonUk = all.find((p) => p.region.startsWith('Africa'));
    expect(scenarioDirective(uk, 'M')).toContain('This scenario IS set in the UK');
    const other = scenarioDirective(nonUk, 'M');
    expect(other).toContain('Do NOT cite the UK Bribery Act');
    expect(other).toContain('aligned with');
  });

  it('states the sector as a requirement, not a suggestion', () => {
    const p = scenarioProfileFor(3);
    const text = scenarioDirective(p, 'M');
    expect(text).toContain('operates in ' + p.industry);
    expect(text).toMatch(/do not describe it as being in any other industry/i);
  });
});

describe('ukLawInNonUkCases', () => {
  const modules = [{ id: 'M1' }, { id: 'M2' }, { id: 'M3' }, { id: 'M4' }, { id: 'M5' }];
  const indexOf = (id) => modules.findIndex((m) => m.id === id);

  it('flags a UK statute in a scenario set elsewhere', () => {
    // Six cases did this on the last run: Vallonia Health in the EU, Atlas Coast in Kenya,
    // Sahara Foods in the Gulf — all "aligned to UK Bribery Act principles".
    const nonUkIdx = [0, 1, 2, 3, 4].find(
      (i) => !scenarioProfileFor(i).region.startsWith('United Kingdom')
    );
    const cases = [
      {
        moduleId: modules[nonUkIdx].id,
        brandName: 'Vallonia Health',
        scenario: 'aligned to the UK Bribery Act',
      },
    ];
    const leaks = ukLawInNonUkCases(cases, scenarioProfileFor, indexOf);
    expect(leaks).toHaveLength(1);
    expect(leaks[0].markers).toContain('Bribery Act');
  });

  it('permits UK statutes in a scenario that IS set in the UK', () => {
    const ukIdx = Array.from({ length: 46 }, (_, i) => i).find((i) =>
      scenarioProfileFor(i).region.startsWith('United Kingdom')
    );
    const cases = [{ moduleId: 'UKMOD', scenario: 'complies with the UK Bribery Act' }];
    const leaks = ukLawInNonUkCases(cases, scenarioProfileFor, () => ukIdx);
    expect(leaks).toHaveLength(0);
  });

  it('passes clean cases', () => {
    const cases = [{ moduleId: 'M1', scenario: 'anti-bribery controls and due diligence' }];
    expect(ukLawInNonUkCases(cases, scenarioProfileFor, indexOf)).toHaveLength(0);
  });

  it('ignores a case whose module cannot be resolved rather than guessing', () => {
    const cases = [{ moduleId: 'UNKNOWN', scenario: 'UK Bribery Act' }];
    expect(ukLawInNonUkCases(cases, scenarioProfileFor, () => -1)).toHaveLength(0);
  });
});

describe('ukLawRepairNote', () => {
  it('quotes the violation back rather than restating the rule', () => {
    // The standing rule already forbids these by name and was ignored three runs running.
    const note = ukLawRepairNote(['Bribery Act'], 'Africa / Middle East (non-GCC)');
    expect(note).toContain('THIS CASE WAS REJECTED');
    expect(note).toContain('Bribery Act');
    expect(note).toContain('Africa / Middle East (non-GCC)');
  });

  it('says what to write instead, and what to preserve', () => {
    const note = ukLawRepairNote(['UK GDPR'], 'Asia-Pacific');
    expect(note).toMatch(/names an instrument or regulator that genuinely applies/);
    expect(note).toMatch(/states the underlying principle/);
    expect(note).toMatch(/Keep everything else about the case/);
  });
});

describe('a programme that states its target market', () => {
  const market = 'Private hospitals in India';

  it('keeps the rotation exactly as it was when no market is stated', () => {
    expect(scenarioProfileFor(1)).toEqual(scenarioProfileFor(1, ''));
    expect(scenarioProfileFor(1).organisation).not.toBe('');
  });

  it('sets every module in the stated market, never in the rotation sector', () => {
    // On the hospital diploma the rotation gave modules 2, 4 and 6 an energy company in
    // Madrid, an education-technology firm and an agri-tech company in Casablanca.
    for (let i = 0; i < 12; i += 1) {
      const rotation = scenarioProfileFor(i);
      const profile = scenarioProfileFor(i, market);
      const directive = scenarioDirective(profile, 'Quality and Patient Safety');
      expect(profile.region).toBe(market);
      expect(directive).toContain(market);
      expect(directive).not.toContain(rotation.organisation);
      expect(directive).not.toContain(rotation.city);
    }
  });

  it('gives each case of each module a different first letter for its organisation', () => {
    const letters = [];
    for (let i = 0; i < 6; i += 1) {
      letters.push(
        scenarioProfileFor(i, market, 0).initial,
        scenarioProfileFor(i, market, 1).initial
      );
    }
    expect(new Set(letters).size).toBe(12);
  });

  it('treats a stated UK market as a UK setting for the law rule', () => {
    expect(isUkSetting('United Kingdom')).toBe(true);
    expect(isUkSetting('Private hospitals in the UK')).toBe(true);
    expect(isUkSetting(market)).toBe(false);
    expect(scenarioDirective(scenarioProfileFor(0, market))).toContain('NOT set in the UK');
    expect(scenarioDirective(scenarioProfileFor(0, 'NHS trusts in England'))).toContain(
      'IS set in the UK'
    );
  });
});

describe('scenarioExpansionPrompt', () => {
  it('quotes the count, the range and the scenario, and asks for the scenario only', () => {
    const prompt = scenarioExpansionPrompt('Asha Rao faced a choice.', 312, {
      min: 700,
      max: 1200,
    });
    expect(prompt).toContain('312 words');
    expect(prompt).toContain('700 to 1200');
    expect(prompt).toContain('about 950 words');
    expect(prompt).toContain('Asha Rao faced a choice.');
    expect(prompt).toContain('Return only the scenario text');
  });
});
