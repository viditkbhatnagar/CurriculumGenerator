import { markStaleAfterSources, sourcesSignature, staleIssues } from '../services/sourcesStaleness';
import { recordStepApproved, recordStepGenerated } from '../services/stepGating';

const src = (id: string, title = `Source ${id}`) => ({
  id,
  moduleId: 'm1',
  title,
  url: `https://x/${id}`,
});

describe('Step 5 sources rule', () => {
  it('fingerprints the source list, ignoring order', () => {
    const a = sourcesSignature({ sources: [src('1'), src('2')] });
    expect(a).toBe(sourcesSignature({ sources: [src('2'), src('1')] }));
    expect(a).not.toBe(sourcesSignature({ sources: [src('1'), src('2', 'Renamed')] }));
    expect(sourcesSignature({ sources: [] })).toBeNull();
  });

  it('regenerating Step 5 marks Steps 6-14 out of date and removes their approval', () => {
    const wf: any = {
      stepProgress: [
        { step: 6, status: 'approved' },
        { step: 7, status: 'completed' },
        { step: 8, status: 'pending' },
      ],
      step6: { readings: [], approvedAt: new Date() },
      step7: { formativeAssessments: [] },
    };
    const marked = markStaleAfterSources(wf, new Date('2026-11-30T10:00:00Z'));
    expect(marked).toEqual([6, 7]);
    expect(wf.stepProgress[0].status).toBe('completed');
    expect(wf.step6.approvedAt).toBeUndefined();
    expect(wf.staleSteps[6].message).toBe('Out of date: sources changed');
    expect(wf.staleSteps[8]).toBeUndefined();
    expect(staleIssues(wf.staleSteps)[0]).toMatch(
      /^Step 6 is out of date: Step 5's sources changed on 2026-11-30/
    );
  });

  it('a step generated or approved again is current', () => {
    const wf: any = {
      stepProgress: [
        { step: 6, status: 'completed' },
        { step: 7, status: 'completed' },
      ],
      staleSteps: { 6: { reason: 'sources' }, 7: { reason: 'sources' } },
    };
    recordStepGenerated(wf, 6);
    recordStepApproved(wf, 7, { opensNext: false });
    expect(wf.staleSteps).toEqual({});
  });
});
