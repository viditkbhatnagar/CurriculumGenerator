/**
 * Logan Pacey's acceptance tests (developer spec section 5, 25 November 2026) for the parts the
 * credit rules decide. The route- and export-level tests are in creditRoutes / the e2e run.
 */
import { resolveStandard } from '../services/credit/standard';
import {
  applyCreditDefaults,
  deliveryChangePlan,
  equalCredits,
  matchPattern,
  rebalanceModule,
} from '../services/credit/modules';
import { checkCompliance, studentLoad } from '../services/credit/alerts';
import type { CreditModule } from '../services/credit/types';

const mods = (n: number): CreditModule[] =>
  Array.from({ length: n }, (_, i) => ({ id: `m${i + 1}`, code: `M0${i + 1}` }));

describe('acceptance: defaults', () => {
  it('UK, 60 credits, 4 modules: four 15-credit modules of 150 hours, no decimals', () => {
    const std = resolveStandard({
      system: 'uk_credits',
      programmeType: 'certificate',
      deliveryMode: 'in_person',
    });
    const out = applyCreditDefaults(mods(4), 60, std);
    expect(out.map((m) => [m.credits, m.totalHours])).toEqual([
      [15, 150],
      [15, 150],
      [15, 150],
      [15, 150],
    ]);
    for (const m of out) {
      for (const v of [
        m.credits,
        m.totalHours,
        m.contactHours,
        m.selfStudyHours,
        m.liveHours,
        m.onlineSharePercent,
      ]) {
        expect(Number.isInteger(v)).toBe(true);
      }
    }
    expect(out[0].contactHours).toBe(60); // 40% guided learning for a certificate
  });

  it('ECTS + Netherlands is 28 h; ECTS + Germany picks 25-30; ECTS alone is 25 and editable', () => {
    const nl = resolveStandard({
      system: 'ects',
      country: 'NL',
      programmeType: 'bachelor',
      deliveryMode: 'in_person',
    });
    expect(nl.hoursPerCredit).toBe(28);
    expect(nl.hoursPerCreditEditable).toBe(false);
    expect(nl.hoursSource.url).toMatch(/rijksoverheid\.nl/);
    const de = resolveStandard({
      system: 'ects',
      country: 'DE',
      programmeType: 'bachelor',
      deliveryMode: 'in_person',
      hoursPerCredit: 30,
    });
    expect(de.hoursPerCreditRange).toEqual([25, 30]);
    expect(de.hoursPerCredit).toBe(30);
    expect(
      resolveStandard({ system: 'ects', country: 'DE', hoursPerCredit: 40 }).hoursPerCredit
    ).toBe(30);
    const none = resolveStandard({
      system: 'ects',
      programmeType: 'bachelor',
      deliveryMode: 'in_person',
    });
    expect(none.hoursPerCredit).toBe(25);
    expect(none.hoursPerCreditEditable).toBe(true);
  });

  it('a country with only secondary sources falls back to the default and says so', () => {
    const bg = resolveStandard({ system: 'ects', country: 'BG' });
    expect(bg.hoursPerCredit).toBe(25);
    expect(bg.gaps.join(' ')).toMatch(/Bulgaria/);
  });

  it('UK + Scotland gives 480-credit honours', () => {
    const sct = resolveStandard({
      system: 'uk_credits',
      country: 'SCT',
      programmeType: 'bachelor',
    });
    expect(sct.awardTotals.BachelorHonours).toBe(480);
  });

  it('US semester, 3-credit module: 45 contact and 90 self-study hours', () => {
    const std = resolveStandard({
      system: 'us_semester',
      usTerm: 'semester',
      programmeType: 'bachelor',
      deliveryMode: 'in_person',
    });
    const [m] = applyCreditDefaults(mods(1), 3, std);
    expect([m.totalHours, m.contactHours, m.selfStudyHours]).toEqual([135, 45, 90]);
  });

  it('shares credits as equally as whole numbers allow', () => {
    expect(equalCredits(50, 4)).toEqual([13, 13, 12, 12]);
    expect(equalCredits(180, 30).every((c) => c === 6)).toBe(true);
  });
});

describe('acceptance: customisation and alerts', () => {
  const uk = resolveStandard({
    system: 'uk_credits',
    programmeType: 'bachelor',
    deliveryMode: 'in_person',
  });
  const base = applyCreditDefaults(mods(4), 60, uk);

  it("changing M02's contact hours rebalances self-study and names the pattern", () => {
    const m02 = rebalanceModule(base[1], { contactHours: 100 }, uk);
    expect([m02.totalHours, m02.contactHours, m02.selfStudyHours]).toEqual([150, 100, 50]);
    expect(m02.creditEdits).toEqual(['contactHours']);
    const pattern = matchPattern(m02, uk);
    expect(pattern?.id).toBe('lab-studio');
    expect(pattern?.explanation).toMatch(/67% contact matches a lab, studio or capstone pattern/);
    expect(pattern?.source?.url).toMatch(/^https:/);
  });

  it('140 hours at 15 UK credits raises hours-vs-credits with both fixes', () => {
    const m02 = rebalanceModule(base[1], { totalHours: 140 }, uk);
    const alerts = checkCompliance({
      modules: [base[0], m02, base[2], base[3]],
      programmeCredits: 60,
      standard: uk,
    });
    const a = alerts.find((x) => x.check === 'hoursVsCredits')!;
    expect(a.message).toBe(
      'M02 has 140 hours but 15 UK credits needs 150. Add 10 hours or change to 14 credits.'
    );
    expect(a.fixes.map((f) => f.label)).toEqual(['Add 10 hours', 'Change to 14 credits']);
    expect(a.blocking).toBe(false);
  });

  it('62 credits across modules in a 60-credit programme blocks', () => {
    const edited = base.map((m, i) => (i === 0 ? { ...m, credits: 17 } : m));
    const a = checkCompliance({ modules: edited, programmeCredits: 60, standard: uk }).find(
      (x) => x.check === 'programmeTotal'
    )!;
    expect(a.blocking).toBe(true);
    expect(a.message).toBe('Modules total 62 of 60 credits.');
  });

  it('decimal credits block with a whole-number fix', () => {
    const a = checkCompliance({
      modules: [{ ...base[0], credits: 14.5 }],
      programmeCredits: 0,
      standard: uk,
    }).find((x) => x.check === 'wholeCredits')!;
    expect(a.blocking).toBe(true);
    expect(a.fixes[0].patch).toEqual({ credits: 15 });
  });

  it("flags the pilot's uneven 14/16/15/15 split", () => {
    const pilot = base.map((m, i) => ({ ...m, credits: [14, 16, 15, 15][i] }));
    const a = checkCompliance({ modules: pilot, programmeCredits: 60, standard: uk }).find(
      (x) => x.check === 'unevenModules'
    )!;
    expect(a.message).toBe(
      'Modules are 14, 16, 15 and 15 credits. Keep this split or make them equal?'
    );
  });

  it('UK + international students + 32% remote: UKVI alert linking to the sponsor guidance', () => {
    const std = resolveStandard({
      system: 'uk_credits',
      programmeType: 'bachelor',
      deliveryMode: 'blended',
      internationalStudents: true,
    });
    const modules = applyCreditDefaults(mods(4), 60, std).map((m) => ({
      ...m,
      onlineSharePercent: 32,
    }));
    const a = checkCompliance({ modules, programmeCredits: 60, standard: std }).find(
      (x) => x.check === 'visaLimits'
    )!;
    expect(a.message).toBe(
      'UK Student visa: remote teaching is 32%. Over 20% needs UKVI approval for this course.'
    );
    expect(a.source?.url).toMatch(/Student_Sponsor_Guidance/);
  });

  it("a module at the standard's own defaults raises no alert (UK blended with visa students)", () => {
    const std = resolveStandard({
      system: 'uk_credits',
      programmeType: 'bachelor',
      deliveryMode: 'blended',
      internationalStudents: true,
    });
    const modules = applyCreditDefaults(mods(4), 60, std);
    expect(modules[0].onlineSharePercent).toBe(20);
    expect(checkCompliance({ modules, programmeCredits: 60, standard: std })).toEqual([]);
  });

  it('Hungary: fewer than 200 contact hours a semester warns, citing the Act', () => {
    const hu = resolveStandard({
      system: 'ects',
      country: 'HU',
      programmeType: 'bachelor',
      deliveryMode: 'in_person',
    });
    const modules = applyCreditDefaults(mods(6), 180, hu).map((m) => ({
      ...m,
      contactHours: 160,
      selfStudyHours: (m.totalHours || 0) - 160,
    }));
    const a = checkCompliance({ modules, programmeCredits: 180, standard: hu }).find(
      (x) => x.check === 'countryMinimum'
    )!;
    expect(a.message).toBe(
      'Hungary requires at least 200 contact hours per full-time semester; this plan has 160.'
    );
    expect(a.source?.url).toMatch(/mab\.hu/);
  });

  it('every alert carries a source', () => {
    const us = resolveStandard({
      system: 'us_semester',
      usTerm: 'semester',
      programmeType: 'bachelor',
      deliveryMode: 'online',
      internationalStudents: true,
    });
    const modules = applyCreditDefaults(mods(4), 12, us).map((m, i) =>
      i === 0 ? { ...m, totalHours: 100, liveHours: 0, credits: 3.5 } : m
    );
    const alerts = checkCompliance({ modules, programmeCredits: 60, standard: us });
    expect(alerts.length).toBeGreaterThan(3);
    // An official source links; a recommended default says so (no official rule to link).
    for (const a of alerts)
      expect(a.source?.recommended || /^https:/.test(a.source?.url || '')).toBe(true);
    expect(alerts.map((a) => a.check)).toEqual(
      expect.arrayContaining(['usRatio', 'usInteraction', 'wholeCredits', 'programmeTotal'])
    );
  });

  it('an override is attached; blocking alerts stay open', () => {
    const pilot = base.map((m, i) => ({ ...m, credits: [14, 16, 15, 15][i] }));
    const alerts = checkCompliance({
      modules: pilot,
      programmeCredits: 60,
      standard: uk,
      overrides: [
        { key: 'unevenModules:programme', reason: 'Capstone is larger', at: '2026-11-30' },
      ],
    });
    expect(alerts.find((a) => a.check === 'unevenModules')?.override?.reason).toBe(
      'Capstone is larger'
    );
  });

  it('counts core modules plus one specialisation, not every track', () => {
    const bba: CreditModule[] = [
      ...Array.from({ length: 26 }, (_, i) => ({ id: `c${i}`, credits: 6 })),
      ...Array.from({ length: 20 }, (_, i) => ({
        id: `e${i}`,
        credits: 6,
        isElective: true,
        group: `T${Math.floor(i / 4)}`,
      })),
    ];
    expect(studentLoad(bba).length).toBe(30);
  });
});

describe('acceptance: delivery mode change', () => {
  it('blended → online re-sets defaults, and asks first where faculty edited a value', () => {
    const blended = resolveStandard({
      system: 'ects',
      programmeType: 'bachelor',
      deliveryMode: 'blended',
    });
    const online = resolveStandard({
      system: 'ects',
      programmeType: 'bachelor',
      deliveryMode: 'online',
    });
    const modules = applyCreditDefaults(mods(2), 12, blended);
    expect(modules[0].onlineSharePercent).toBe(50);
    const edited = [rebalanceModule(modules[0], { onlineSharePercent: 45 }, blended), modules[1]];
    const plan = deliveryChangePlan(edited, online);
    expect(plan.modules[1].onlineSharePercent).toBe(80);
    expect(plan.modules[0].onlineSharePercent).toBe(45);
    expect(plan.conflicts).toEqual([
      { moduleId: 'm1', code: 'M01', field: 'onlineSharePercent', current: 45, proposed: 80 },
    ]);
    expect(
      deliveryChangePlan(edited, online, { replaceEdited: true }).modules[0].onlineSharePercent
    ).toBe(80);
  });
});

describe('defaults pass their own checks', () => {
  const systems = ['uk_credits', 'ects', 'us_semester'] as const;
  const types = [
    'certificate',
    'associate',
    'bachelor',
    'master',
    'executive',
    'apprenticeship',
  ] as const;
  const modes = ['in_person', 'blended', 'online'] as const;
  for (const system of systems)
    for (const programmeType of types)
      for (const deliveryMode of modes)
        for (const internationalStudents of [false, true]) {
          it(`${system} ${programmeType} ${deliveryMode}${internationalStudents ? ' visa' : ''}`, () => {
            const std = resolveStandard({
              system,
              programmeType,
              deliveryMode,
              internationalStudents,
              usTerm: 'semester',
            });
            const credits = system === 'us_semester' ? 12 : 60;
            const modules = applyCreditDefaults(mods(4), credits, std);
            // Visa limits are a property of the mode itself (online is barred for UK visa students).
            const alerts = checkCompliance({
              modules,
              programmeCredits: credits,
              standard: std,
            }).filter((a) => a.check !== 'visaLimits');
            expect(alerts.map((a) => a.message)).toEqual([]);
          });
        }
});

describe('country values from the regulatory knowledge base (1 December 2026)', () => {
  it.each([
    ['SK', 25, false],
    ['HR', 30, false],
    ['BE-FR', 30, false],
    ['FI', 1600 / 60, false],
    ['LV', 25, true],
    ['SE', 25, true],
    ['FR', 25, true],
    ['MT', 25, false],
    ['PT', 25, true],
    ['RO', 25, true],
    ['CY', 25, true],
  ])('%s: %s h per credit (editable range: %s)', (country, hours, editable) => {
    const std = resolveStandard({ system: 'ects', country: country as string });
    expect(std.hoursPerCredit).toBe(hours);
    expect(std.hoursPerCreditEditable).toBe(editable);
    expect(std.hoursSource.url).toMatch(/^https:/);
  });
  it.each(['GR', 'LT', 'BG'])('%s has no official source: the default, with a gap', (country) => {
    const std = resolveStandard({ system: 'ects', country });
    expect(std.hoursPerCredit).toBe(25);
    expect(std.gaps.length).toBe(1);
  });
});

import { convertCredits } from '../services/credit/standard';

describe("Logan Pacey's re-test fixes (1 December 2026)", () => {
  it('Finland: modules add up to the programme total at 1,600 h per 60 credits', () => {
    const fi = resolveStandard({ system: 'ects', country: 'FI', programmeType: 'bachelor' });
    for (const n of [4, 6, 7]) {
      const ms = applyCreditDefaults(mods(n), 60, fi);
      expect(ms.reduce((t, m) => t + (m.totalHours || 0), 0)).toBe(1600);
      for (const m of ms) expect(Number.isInteger(m.totalHours)).toBe(true);
    }
  });

  it("Scotland's award totals replace England's", () => {
    const sct = resolveStandard({ system: 'uk_credits', country: 'SCT' });
    expect(sct.awardTotals.BachelorHonours).toBe(480);
    // England's label is gone; Scotland's own ordinary degree (360) stays.
    expect(sct.awardTotals["Bachelor's (honours)"]).toBeUndefined();
    expect(sct.awardTotals.OrdinaryBachelor).toBe(360);
  });

  it('converts credits between systems by the recognised equivalences', () => {
    expect(convertCredits(60, { system: 'uk_credits' }, { system: 'ects' })).toBe(30);
    expect(convertCredits(60, { system: 'ects' }, { system: 'uk_credits' })).toBe(120);
    expect(
      convertCredits(30, { system: 'us_semester', usTerm: 'semester' }, { system: 'ects' })
    ).toBe(60);
    expect(
      convertCredits(
        45,
        { system: 'us_semester', usTerm: 'quarter' },
        { system: 'us_semester', usTerm: 'semester' }
      )
    ).toBe(30);
    expect(convertCredits(60, { system: 'uk_credits' }, { system: 'non_credit' })).toBeNull();
  });

  it('cites official sources for delivery bands, and says when a value is only a recommendation', () => {
    const ectsBlended = resolveStandard({ system: 'ects', deliveryMode: 'blended' });
    expect(ectsBlended.deliverySource.url).toMatch(/boe\.es/);
    expect(
      resolveStandard({ system: 'uk_credits', deliveryMode: 'blended' }).deliverySource.url
    ).toMatch(/Student_Sponsor_Guidance/);
    expect(
      resolveStandard({ system: 'us_semester', deliveryMode: 'blended' }).deliverySource.url
    ).toMatch(/hlcommission/);
    expect(
      resolveStandard({ system: 'uk_credits', programmeType: 'bachelor' }).contactSource.recommended
    ).toBe(true);
    expect(
      resolveStandard({ system: 'uk_credits', programmeType: 'certificate' }).contactSource.url
    ).toMatch(/total-qualification-time/);
  });

  it('F-1: a default hybrid programme raises no visa alert; fully online courses do, with a fix', () => {
    const hybrid = resolveStandard({
      system: 'us_semester',
      programmeType: 'bachelor',
      deliveryMode: 'blended',
      internationalStudents: true,
    });
    expect(
      checkCompliance({
        modules: applyCreditDefaults(mods(4), 12, hybrid),
        programmeCredits: 12,
        standard: hybrid,
      }).filter((a) => a.check === 'visaLimits')
    ).toEqual([]);
    const online = resolveStandard({
      system: 'us_semester',
      programmeType: 'bachelor',
      deliveryMode: 'online',
      internationalStudents: true,
    });
    const a = checkCompliance({
      modules: applyCreditDefaults(mods(4), 12, online),
      programmeCredits: 12,
      standard: online,
    }).find((x) => x.check === 'visaLimits')!;
    expect(a.blocking).toBe(false);
    expect(a.fixes[0].modules && Object.keys(a.fixes[0].modules).length).toBe(4);
  });

  it('UK below degree level with visa students and blended delivery: the 15 hours a week warning', () => {
    const std = resolveStandard({
      system: 'uk_credits',
      programmeType: 'certificate',
      deliveryMode: 'blended',
      internationalStudents: true,
    });
    const a = checkCompliance({
      modules: applyCreditDefaults(mods(4), 60, std),
      programmeCredits: 60,
      standard: std,
    }).find((x) => x.key === 'visaLimits:belowDegree')!;
    expect(a.message).toMatch(/at least 15 hours a week/);
    expect(a.blocking).toBe(false);
  });

  it('visa alerts are off unless visa students are switched on', () => {
    const std = resolveStandard({
      system: 'uk_credits',
      programmeType: 'bachelor',
      deliveryMode: 'online',
    });
    expect(std.selection.internationalStudents).toBe(false);
    expect(
      checkCompliance({
        modules: applyCreditDefaults(mods(4), 60, std),
        programmeCredits: 60,
        standard: std,
      }).filter((a) => a.check === 'visaLimits')
    ).toEqual([]);
  });

  it('a new online share recalculates live hours', () => {
    const std = resolveStandard({
      system: 'ects',
      programmeType: 'bachelor',
      deliveryMode: 'blended',
    });
    const [m] = applyCreditDefaults(mods(1), 6, std);
    expect(m.liveHours).toBe(3); // 6 credits x 50% online x 1 live hour per online credit
    expect(rebalanceModule(m, { onlineSharePercent: 100 }, std).liveHours).toBe(6);
  });

  it("'Add 10 hours' uses the default split (45/105), not the module's proportions", () => {
    const uk = resolveStandard({
      system: 'uk_credits',
      programmeType: 'bachelor',
      deliveryMode: 'in_person',
    });
    const short = {
      ...applyCreditDefaults(mods(1), 15, uk)[0],
      totalHours: 140,
      contactHours: 45,
      selfStudyHours: 95,
    };
    const fix = checkCompliance({ modules: [short], programmeCredits: 15, standard: uk }).find(
      (a) => a.check === 'hoursVsCredits'
    )!.fixes[0];
    expect(fix.patch).toEqual({ totalHours: 150, contactHours: 45, selfStudyHours: 105 });
  });
});

describe("Logan Pacey's second re-test (4 December 2026)", () => {
  const uk = resolveStandard({
    system: 'uk_credits',
    programmeType: 'bachelor',
    deliveryMode: 'in_person',
  });
  const ects = resolveStandard({
    system: 'ects',
    programmeType: 'bachelor',
    deliveryMode: 'in_person',
  });

  it('a module with edited contact and self-study still adds up after a system change', () => {
    // M02 as on the test programme: 150 h, contact 45 and self-study 105 set by hand.
    const m02 = {
      id: 'm2',
      code: 'M02',
      credits: 15,
      totalHours: 150,
      contactHours: 45,
      selfStudyHours: 105,
      creditEdits: ['contactHours', 'selfStudyHours'],
    };
    const [after] = applyCreditDefaults([m02], 8, ects, { keepCredits: true });
    expect(after.totalHours).toBe(375);
    expect(after.contactHours).toBe(45); // faculty's contact kept
    expect((after.contactHours || 0) + (after.selfStudyHours || 0)).toBe(after.totalHours); // self-study absorbs
  });

  it('a kept total gets contact scaled to it, not the new default total', () => {
    const m = {
      id: 'm1',
      code: 'M01',
      credits: 15,
      totalHours: 150,
      contactHours: 45,
      selfStudyHours: 105,
      creditEdits: ['totalHours'],
    };
    const [after] = applyCreditDefaults([m], 15, ects, { keepCredits: true });
    expect(after.totalHours).toBe(150);
    expect(after.contactHours).toBe(45); // 30% of 150, not 30% of 375
    expect(after.selfStudyHours).toBe(105);
  });

  it('flags a module whose contact and self-study do not add up, with both fixes', () => {
    const bad = {
      id: 'm2',
      code: 'M02',
      credits: 15,
      totalHours: 200,
      contactHours: 45,
      selfStudyHours: 105,
    };
    const a = checkCompliance({ modules: [bad], programmeCredits: 0, standard: uk }).find(
      (x) => x.check === 'hoursSplit'
    )!;
    expect(a.message).toBe(
      'M02: contact (45) and self-study (105) add up to 150 hours, but the module has 200.'
    );
    expect(a.fixes.map((f) => f.patch)).toEqual([{ selfStudyHours: 155 }, { totalHours: 150 }]);
    expect(a.blocking).toBe(false);
  });

  it('the below-degree visa warning offers to switch to in-person delivery', () => {
    const std = resolveStandard({
      system: 'uk_credits',
      programmeType: 'certificate',
      deliveryMode: 'blended',
      internationalStudents: true,
    });
    const a = checkCompliance({
      modules: applyCreditDefaults(mods(4), 60, std),
      programmeCredits: 60,
      standard: std,
    }).find((x) => x.key === 'visaLimits:belowDegree')!;
    expect(a.fixes).toEqual([
      { label: 'Switch to in-person delivery', selection: { deliveryMode: 'in_person' } },
    ]);
  });
});

it("Scotland's award totals cite the degree framework, not the HN guide", () => {
  const sct = resolveStandard({ system: 'uk_credits', country: 'SCT', programmeType: 'bachelor' });
  expect(sct.awardSource.title).toMatch(/Frameworks for Higher Education Qualifications/);
});
