/**
 * Step 4's stored totals after module hours change, counted over the modules one student takes
 * (core plus one specialisation), with a credit system's rounding allowed for.
 */
import { studentLoad } from './alerts';
import { creditConfirmedAt } from './programme';

export function recomputeStep4Totals(workflow: any): void {
  const step4 = workflow?.step4;
  if (!step4 || !Array.isArray(step4.modules)) return;
  const load = studentLoad(step4.modules as any[]);
  const sum = (key: string) => load.reduce((n: number, m: any) => n + (Number(m[key]) || 0), 0);
  const total = sum('totalHours');
  const contact = sum('contactHours');
  step4.totalContactHours = contact;
  step4.totalIndependentHours = total - contact;
  step4.studentProgramHours = total;
  const declared = Number(workflow.step1?.creditFramework?.totalHours) || 0;
  if (declared) {
    // Fractional hours per credit (26.7 for Latvia and Sweden) round per module, so a confirmed
    // standard allows one hour of rounding per module; otherwise the old exact check stands.
    const tolerance = creditConfirmedAt(workflow.step1) ? load.length : 0;
    step4.totalProgramHours = declared;
    step4.hoursIntegrity = Math.abs(total - declared) <= tolerance;
  }
}
