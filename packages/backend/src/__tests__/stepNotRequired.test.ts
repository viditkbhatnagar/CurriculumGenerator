import {
  isNotRequired,
  markNotRequired,
  markRequiredAgain,
  notRequiredProblem,
  withoutNotRequired,
} from '../services/stepNotRequired';
import { publicationProblem } from '../services/publication';

const programme = () => ({
  currentStep: 13,
  status: 'step13_pending',
  stepProgress: [
    { step: 12, status: 'approved' },
    { step: 13, status: 'in_progress' },
  ],
  step12: { approvedAt: new Date(), moduleAssignmentPacks: [{ moduleId: 'm1' }] },
});

describe('a step the programme does not need', () => {
  it('refuses a step that later steps are built from, and one whose predecessor is open', () => {
    expect(notRequiredProblem(programme(), 4)).toMatch(/cannot be left out/);
    expect(notRequiredProblem({ currentStep: 9, stepProgress: [] }, 11)).toMatch(/Step 10/);
    expect(notRequiredProblem(programme(), 13)).toBeNull();
  });

  it('lets a programme with no exam be submitted', () => {
    const w: any = programme();
    expect(publicationProblem(w, 'submit', 'administrator')).toMatch(/All 13 steps/);
    markNotRequired(w, 13, 'user-1');
    expect(isNotRequired(w, 13)).toBe(true);
    expect(w.step13.approvedAt).toBeInstanceOf(Date);
    expect(publicationProblem(w, 'submit', 'administrator')).toBeNull();
  });

  it('lets a programme with no assignment packs and no exam be submitted', () => {
    const w: any = { ...programme(), step12: undefined, currentStep: 12 };
    w.stepProgress = [{ step: 11, status: 'approved' }];
    markNotRequired(w, 12, 'user-1');
    markNotRequired(w, 13, 'user-1');
    expect(publicationProblem(w, 'submit', 'administrator')).toBeNull();
  });

  it('sets generated content aside and brings it back unchanged', () => {
    const w: any = programme();
    const exam = { overview: { examTitle: 'Final exam' }, sectionA: [{ id: 'q1' }] };
    w.step13 = { ...exam };
    markNotRequired(w, 13, 'user-1');
    expect(w.step13.sectionA).toBeUndefined();
    markRequiredAgain(w, 13);
    expect(w.step13).toEqual(exam);
    expect(isNotRequired(w, 13)).toBe(false);
  });

  it('leaves a not-required step out of a download and keeps the others', () => {
    const w: any = { ...programme(), step9: { terms: [{ term: 'x' }] }, step13: { sectionA: [1] } };
    markNotRequired(w, 13, 'user-1');
    const out: any = withoutNotRequired(w);
    expect(out.step13).toBeUndefined();
    expect(out.step9.terms).toHaveLength(1);
    expect(out.step12.moduleAssignmentPacks).toHaveLength(1);
  });

  it('returns a step that was never generated to waiting', () => {
    const w: any = programme();
    markNotRequired(w, 13, 'user-1');
    markRequiredAgain(w, 13);
    expect(w.step13).toBeUndefined();
    expect(w.stepProgress.find((p: any) => p.step === 13).status).toBe('in_progress');
  });
});
