import { approvalDecision, failedChecks } from '../services/approvalChecks';
import { failedChecksOf } from '../services/unresolvedIssues';
import { DEFAULT_FORMATIVE_TYPES } from '../types/assessmentGenerator';

// Audit of 21 December 2026: Steps 7, 8 and 9 were approved with failed checks and no reason
// asked, and a Step 7 request that named no types got the two quiz types alone.
describe('approval over failed checks, Steps 7 to 13', () => {
  it('a glossary whose checks failed is held until a reason is given', () => {
    const workflow = {
      step9: {
        terms: [{ term: 'Triage' }],
        validationReport: { hasTerms: true, definitionLengthValid: false, noDuplicateEntries: true },
      },
    };
    const issues = failedChecksOf(workflow, 9, 2026);
    expect(issues).toEqual(['Every definition is 20 to 40 words']);
    expect(approvalDecision(issues, undefined).allowed).toBe(false);
    expect(approvalDecision(issues, 'ok').allowed).toBe(false);
    const withReason = approvalDecision(issues, 'Two long definitions kept for accuracy');
    expect(withReason.allowed).toBe(true);
    expect(withReason.override?.issues).toEqual(issues);
  });

  it('a step whose checks passed, or that is missing, holds nothing', () => {
    expect(failedChecksOf({ step9: { validationReport: { hasTerms: true } } }, 9, 2026)).toEqual([]);
    expect(failedChecksOf({}, 9, 2026)).toEqual([]);
  });

  it('Step 7 is held when marks disagree or a graded quiz does not fit its outcomes', () => {
    const issues = failedChecks(7, {
      validation: { marksConsistent: false, summativeFormatsFit: false, autoGradableMet: true },
    });
    expect(issues).toHaveLength(2);
    expect(issues[0]).toMatch(/mark total/);
    expect(issues[1]).toMatch(/written or practical work/);
    expect(failedChecks(7, { validation: { marksConsistent: null } })).toEqual([]);
  });

  it("the server's default assessment types are the form's, not quizzes alone", () => {
    expect(DEFAULT_FORMATIVE_TYPES).toHaveLength(8);
    expect(DEFAULT_FORMATIVE_TYPES).toEqual(
      expect.arrayContaining(['Mini-case exercises', 'Short written reflections'])
    );
    expect(DEFAULT_FORMATIVE_TYPES).not.toContain('None');
    expect(DEFAULT_FORMATIVE_TYPES).not.toContain('Coding / technical tasks');
  });
});
