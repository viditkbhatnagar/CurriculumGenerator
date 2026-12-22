import {
  LEVEL_RULE,
  OUTCOME_COUNT_RULE,
  levelSummary,
  minOutcomesFor,
  modulesShortOfOutcomes,
} from '../services/step4Guidance';
import { progressionAudit } from '../services/step4Progression';
import { step4ValidationReport } from '../services/step4Validation';

// Rejin sir, 22 December 2026: the generator must beat a plain chat. On the private-hospital
// diploma of 21 December every 100-hour module had two outcomes, and Step 4 was refused five
// times in five by a level rule the prompt never stated.
describe('Step 4 guidance', () => {
  it('asks for more outcomes from a larger module', () => {
    expect(minOutcomesFor(40)).toBe(2);
    expect(minOutcomesFor(100)).toBe(3);
    expect(minOutcomesFor(150)).toBe(3);
    expect(minOutcomesFor(200)).toBe(4);
    expect(minOutcomesFor(undefined)).toBe(2);
    expect(OUTCOME_COUNT_RULE).toMatch(/80 hours.*at least 3/);
  });

  it('names the modules that are short, with a sentence to send back', () => {
    const modules = [
      { code: 'M01', contactHours: 40, independentHours: 60, mlos: [{}, {}] },
      { code: 'M02', totalHours: 100, mlos: [{}, {}, {}] },
    ];
    expect(modulesShortOfOutcomes(modules)).toEqual([
      { code: 'M01', problem: 'M01 has 2 outcomes; a module of 100 hours needs at least 3' },
    ]);
    const report = step4ValidationReport({ modules: modules as any, ploIds: [], declaredHours: 0 });
    expect(report.minMLOsPerModule).toBe(false);
  });

  it('states the rule the level check applies', () => {
    expect(LEVEL_RULE).toMatch(/more than 1 level below the module before it/);
    expect(LEVEL_RULE).toMatch(/marked "late"/);
  });

  // The hospital diploma's second attempt: M05 (apply, analyze) after M04 (create, evaluate).
  it('the level check names the modules at fault', () => {
    const mk = (code: string, seq: number, levels: string[]) => ({
      code,
      sequenceOrder: seq,
      mlos: levels.map((bloomLevel) => ({ bloomLevel })),
    });
    const modules = [
      mk('M01', 1, ['understand', 'evaluate']),
      mk('M02', 2, ['analyze', 'apply']),
      mk('M03', 3, ['analyze', 'apply']),
      mk('M04', 4, ['create', 'evaluate']),
      mk('M05', 5, ['apply', 'analyze']),
      mk('M06', 6, ['create', 'apply']),
    ];
    const levels = modules.map((_, i) => ({
      level: 5,
      year: 1,
      position: (i >= 4 ? 'late' : i >= 2 ? 'middle' : 'early') as 'early' | 'middle' | 'late',
    }));
    const audit = progressionAudit(modules, levels, 5);
    expect(audit.checks.bloomRising).toBe(false);
    expect(audit.offenders).toEqual(['M05']);
    expect(levelSummary(modules)).toContain('M05: apply, analyze');
  });
});

describe('essential items no outcome links', () => {
  const { unlinkedEssentials } = require('../services/step4Guidance');
  const modules = [
    {
      code: 'M01',
      title: 'Healthcare systems and regulation',
      topics: [],
      mlos: [{ linkedKSCs: ['K1'] }],
    },
    {
      code: 'M03',
      title: 'Hospital operations, facilities and supply chain',
      topics: ['Equipment maintenance'],
      mlos: [{ linkedKSCs: ['S1'] }],
    },
  ];
  it('names the item and the module asked to take it', () => {
    const found = unlinkedEssentials(modules, [
      { id: 'K1', statement: 'Explain how hospitals are regulated' },
      { id: 'S5', statement: 'Handle facilities and equipment maintenance requests' },
    ]);
    expect(found).toHaveLength(1);
    expect(found[0].code).toBe('M03');
    expect(found[0].problem).toMatch(/essential item S5/);
  });
  it('is empty when every essential item is linked', () => {
    expect(unlinkedEssentials(modules, [{ id: 'K1' }, { id: 'S1' }])).toEqual([]);
  });
});

describe('programme outcomes no module supports', () => {
  const { unlinkedProgrammeOutcomes } = require('../services/step4Guidance');
  it('names the outcome and the module asked to take it', () => {
    const modules = [
      {
        code: 'M04',
        title: 'Quality, patient safety and accreditation',
        mlos: [{ linkedPLOs: ['PLO1'] }],
      },
      {
        code: 'M05',
        title: 'Hospital finance, billing and insurance',
        mlos: [{ linkedPLOs: ['PLO2'] }],
      },
    ];
    const found = unlinkedProgrammeOutcomes(modules, [
      { code: 'PLO1', statement: 'Apply quality standards' },
      { code: 'PLO4', statement: 'Manage billing and insurance claims' },
    ]);
    expect(found.map((f: any) => f.code)).toEqual(['M05']);
    expect(found[0].problem).toMatch(/programme outcome PLO4/);
  });
});

describe('topics no outcome teaches', () => {
  const { untaughtTopics } = require('../services/step4Guidance');
  const m05 = {
    code: 'M05',
    topics: [
      { title: 'Patient billing processes' },
      { title: 'Human resource management in healthcare' },
    ],
    mlos: [
      { statement: 'Create detailed patient billing and estimate costs for services rendered.' },
      { statement: 'Analyze hospital financial management strategies to optimize resources.' },
    ],
  };
  it('names the topic left without an outcome', () => {
    const found = untaughtTopics([m05]);
    expect(found).toHaveLength(1);
    expect(found[0].problem).toMatch(/Human resource management/);
  });
  it('is satisfied once an outcome names the subject', () => {
    const fixed = {
      ...m05,
      mlos: [...m05.mlos, { statement: 'Apply human resource management practices to staffing.' }],
    };
    expect(untaughtTopics([fixed])).toEqual([]);
  });
});
