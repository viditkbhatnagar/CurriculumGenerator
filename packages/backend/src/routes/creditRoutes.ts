/**
 * The credit-system panel (Step 1) and Step 4's compliance alerts (Logan Pacey's developer spec,
 * 25 November 2026; services/credit).
 *
 *   GET    /:id/credit-system                     selection, standard, countries, alerts
 *   PUT    /:id/credit-system                     save (and confirm) a selection
 *   POST   /:id/credit-system/replace-edited      replace hand-edited values with the new mode's defaults
 *   POST   /:id/step4/credit-fix                  apply an alert's suggested fix
 *   POST   /:id/step4/credit-override             keep a value, with a reason
 *   DELETE /:id/step4/credit-override             withdraw an override
 *   POST   /:id/step4/module/:moduleId/credit-undo undo the last hours/credits edit
 */
import { Router, Request, Response } from 'express';
import { isValidObjectId } from 'mongoose';
import { validateJWT, loadUser } from '../middleware/auth';
import { CurriculumWorkflow } from '../models/CurriculumWorkflow';
import { loggingService } from '../services/loggingService';
import { snapshotStep } from '../services/stepVersionService';
import { COUNTRIES, SYSTEMS, US_TERMS } from '../services/credit/rulesData';
import {
  convertCredits,
  normaliseSelection,
  resolveStandard,
  standardDiff,
} from '../services/credit/standard';
import {
  applyCreditDefaults,
  defaultLiveHours,
  deliveryChangePlan,
  matchPattern,
  moduleDefaults,
} from '../services/credit/modules';
import {
  complianceOf,
  creditConfirmedAt,
  creditFrameworkFor,
  programmeCreditsOf,
  selectionOf,
  standardOf,
  step1DeliveryMode,
} from '../services/credit/programme';
import { recomputeStep4Totals } from '../services/credit/step4Totals';
import { withKbLinks } from '../services/regulatory/sourceLinks';

const router = Router();

const MIN_REASON = 5;

const fail = (res: Response, status: number, error: string, extra: object = {}) =>
  res.status(status).json({ success: false, error, ...extra });

async function load(id: string) {
  if (!isValidObjectId(id)) return null;
  return CurriculumWorkflow.findById(id);
}

/** The pattern each module's split matches, for the Step 4 cards. */
function patternsOf(workflow: any) {
  const standard = standardOf(workflow.step1);
  return Object.fromEntries(
    (workflow.step4?.modules || []).map((m: any) => [m.id, matchPattern(m, standard)])
  );
}

/** The panel's data, each source linked to its stored document (services/regulatory). */
async function view(workflow: any) {
  return withKbLinks(plainView(workflow));
}

function plainView(workflow: any) {
  const standard = standardOf(workflow.step1);
  return {
    selection: standard.selection,
    confirmedAt: creditConfirmedAt(workflow.step1),
    credits: programmeCreditsOf(workflow.step1),
    standard,
    alerts: complianceOf(workflow),
    patterns: patternsOf(workflow),
    lastFix: workflow.step4?.lastCreditFix
      ? { label: workflow.step4.lastCreditFix.label, at: workflow.step4.lastCreditFix.at }
      : null,
  };
}

router.get('/:id/credit-system', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const workflow: any = await load(req.params.id);
    if (!workflow) return fail(res, 404, 'Workflow not found');
    res.json({
      success: true,
      data: {
        ...(await view(workflow)),
        options: {
          systems: Object.entries(SYSTEMS).map(([id, s]) => ({ id, label: s.label })),
          usTerms: Object.entries(US_TERMS).map(([id, t]) => ({
            id,
            label: t.label,
            hoursPerCredit: t.hoursPerCredit,
          })),
          countries: COUNTRIES.map((c) => ({
            system: c.system,
            code: c.code,
            name: c.name,
            hoursPerCredit: c.hoursPerCredit,
            range: c.range,
            gap: c.gaps[0] || null,
          })),
        },
      },
    });
  } catch (error) {
    loggingService.error('Error reading credit system', { error });
    fail(res, 500, 'Failed to read the credit system');
  }
});

router.put('/:id/credit-system', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const workflow: any = await load(req.params.id);
    if (!workflow) return fail(res, 404, 'Workflow not found');
    if (!workflow.step1) return fail(res, 400, 'Complete Step 1 before choosing the credit system');

    const before = standardOf(workflow.step1);
    const selection = normaliseSelection({ ...before.selection, ...(req.body?.selection || {}) });
    const oldCredits = programmeCreditsOf(workflow.step1);
    const requested = Number(req.body?.credits);
    // A new credit system converts the programme's credits (120 UK = 60 ECTS = 30 US semester)
    // unless faculty typed a new number; keeping the number turned 600 hours into 1,680 (Logan Pacey,
    // 1 December 2026).
    const systemChanged =
      before.selection.system !== selection.system ||
      (selection.system === 'us_semester' && before.selection.usTerm !== selection.usTerm);
    const keptNumber = !(Number.isFinite(requested) && requested > 0) || requested === oldCredits;
    const converted =
      systemChanged && keptNumber && oldCredits
        ? convertCredits(oldCredits, before.selection, selection)
        : null;
    const credits =
      selection.system === 'non_credit'
        ? 0
        : (converted ??
          (Number.isFinite(requested) && requested > 0 ? requested : oldCredits || 60));
    if (selection.system !== 'non_credit' && !Number.isInteger(credits)) {
      return fail(res, 400, 'Programme credits must be a whole number');
    }

    await snapshotStep(req.params.id, 1);
    const { standard, creditFramework } = creditFrameworkFor(
      workflow.step1.creditFramework,
      selection,
      credits
    );
    const changed =
      JSON.stringify(before.selection) !== JSON.stringify(standard.selection) ||
      credits !== oldCredits;
    const previousConfirmation = creditConfirmedAt(workflow.step1);
    creditFramework.confirmedAt = req.body?.confirm
      ? new Date().toISOString()
      : changed
        ? null
        : previousConfirmation;
    workflow.step1.creditFramework = creditFramework;
    workflow.step1.delivery = {
      ...(workflow.step1.delivery || {}),
      mode: step1DeliveryMode(selection.deliveryMode, workflow.step1.delivery?.mode),
    };
    workflow.markModified('step1');

    const diff = standardDiff(before, standard);
    if (converted !== null && converted !== oldCredits) {
      diff.push(
        `Programme credits converted: ${oldCredits} ${before.systemLabel} → ${credits} ${standard.systemLabel} (120 UK credits = 60 ECTS = 30 US semester credits). Change the number if your programme differs.`
      );
    } else if (credits !== oldCredits && oldCredits) {
      diff.push(`Programme credits: ${oldCredits} → ${credits}`);
    }

    // Step 4 follows: hours re-set to the new standard where faculty did not edit them, and a
    // delivery-mode change re-sets online share and live hours, asking first about edited ones.
    let conflicts: any[] = [];
    const modules = workflow.step4?.modules;
    if (Array.isArray(modules) && modules.length && changed) {
      await snapshotStep(req.params.id, 4);
      let next = applyCreditDefaults(modules, credits, standard, {
        keepCredits: !!workflow.step4.followedBlueprint,
      });
      if (before.selection.deliveryMode !== standard.selection.deliveryMode) {
        const plan = deliveryChangePlan(next, standard);
        next = plan.modules;
        conflicts = plan.conflicts;
      }
      const moved = next.filter(
        (m: any, i: number) =>
          m.totalHours !== modules[i].totalHours ||
          m.contactHours !== modules[i].contactHours ||
          m.onlineSharePercent !== modules[i].onlineSharePercent ||
          m.credits !== modules[i].credits
      ).length;
      if (moved)
        diff.push(`Step 4: ${moved} module${moved === 1 ? '' : 's'} re-set to the new defaults`);
      workflow.step4.modules = next;
      recomputeStep4Totals(workflow);
      workflow.markModified('step4');
    }

    await workflow.save();
    res.json({ success: true, data: { ...(await view(workflow)), diff, conflicts } });
  } catch (error) {
    loggingService.error('Error saving credit system', { error });
    fail(res, 500, 'Failed to save the credit system');
  }
});

router.post(
  '/:id/credit-system/replace-edited',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const workflow: any = await load(req.params.id);
      if (!workflow?.step4?.modules) return fail(res, 404, 'Step 4 not found');
      const picks: Array<{ moduleId: string; field: string }> = Array.isArray(req.body?.conflicts)
        ? req.body.conflicts
        : [];
      const standard = standardOf(workflow.step1);
      await snapshotStep(req.params.id, 4);
      workflow.step4.modules = workflow.step4.modules.map((m: any) => {
        const fields = picks.filter((p) => p.moduleId === m.id).map((p) => p.field);
        if (!fields.length) return m;
        const d: any = moduleDefaults(Number(m.credits) || 0, standard);
        const out = { ...m };
        for (const f of fields) if (f === 'onlineSharePercent' || f === 'liveHours') out[f] = d[f];
        out.creditEdits = (m.creditEdits || []).filter((f: string) => !fields.includes(f));
        return out;
      });
      workflow.markModified('step4');
      await workflow.save();
      res.json({ success: true, data: await view(workflow) });
    } catch (error) {
      loggingService.error('Error replacing edited values', { error });
      fail(res, 500, 'Failed to apply the new defaults');
    }
  }
);

router.post('/:id/step4/credit-fix', validateJWT, loadUser, async (req: Request, res: Response) => {
  try {
    const workflow: any = await load(req.params.id);
    if (!workflow?.step4?.modules) return fail(res, 404, 'Step 4 not found');
    const alert = complianceOf(workflow).find((a) => a.key === req.body?.key);
    if (!alert) return fail(res, 409, 'That alert no longer applies; the page will refresh');
    const fix = alert.fixes[Number(req.body?.fix) || 0];
    if (!fix) return fail(res, 400, 'That alert offers no fix');

    const standard = standardOf(workflow.step1);
    await snapshotStep(req.params.id, 4);
    // What the fix replaces, so "Undo" stays available after a fix (Logan Pacey, 1 December 2026).
    const before: Record<string, Record<string, unknown>> = {};
    const FIELDS = [
      'credits',
      'totalHours',
      'contactHours',
      'selfStudyHours',
      'independentHours',
      'onlineSharePercent',
      'liveHours',
    ];
    const remember = (m: any) => {
      before[m.id] = Object.fromEntries(FIELDS.map((f) => [f, m[f]]));
    };
    workflow.step4.modules = workflow.step4.modules.map((m: any) => {
      if (fix.credits && fix.credits[m.id] !== undefined) {
        remember(m);
        const credits = fix.credits[m.id];
        const d = moduleDefaults(credits, standard);
        const edited = new Set(m.creditEdits || []);
        const keepHours = edited.has('totalHours') || edited.has('contactHours');
        return {
          ...m,
          credits,
          totalHours: edited.has('totalHours') ? m.totalHours : d.totalHours,
          contactHours: edited.has('contactHours') ? m.contactHours : d.contactHours,
          selfStudyHours: keepHours ? m.selfStudyHours : d.selfStudyHours,
          independentHours: keepHours ? m.independentHours : d.selfStudyHours,
        };
      }
      const patch = fix.modules?.[m.id] || (fix.moduleId === m.id ? fix.patch : undefined);
      if (!patch) return m;
      remember(m);
      // A credit fix keeps the module's hours (the hours are what faculty changed); an hours or
      // contact fix moves self-study with it; a new online share moves the live hours.
      const out: any = { ...m, ...patch };
      if (patch.totalHours !== undefined || patch.contactHours !== undefined) {
        out.selfStudyHours = Math.max(0, (out.totalHours || 0) - (out.contactHours || 0));
      }
      out.independentHours = out.selfStudyHours ?? out.independentHours;
      if (patch.onlineSharePercent !== undefined && !(m.creditEdits || []).includes('liveHours')) {
        out.liveHours = defaultLiveHours(
          Number(out.credits) || 0,
          Number(out.contactHours) || 0,
          (Number(out.onlineSharePercent) || 0) / 100,
          standard
        );
      }
      return out;
    });
    // A selection fix (switch to in-person delivery): the selection changes, and each module gets
    // the new mode's online share and live hours unless faculty set them (deliveryChangePlan).
    let previousSelection: unknown = undefined;
    if (fix.selection) {
      previousSelection = selectionOf(workflow.step1);
      const selection = normaliseSelection({ ...(previousSelection as object), ...fix.selection });
      const confirmedAt = creditConfirmedAt(workflow.step1);
      const next = creditFrameworkFor(
        workflow.step1.creditFramework,
        selection,
        programmeCreditsOf(workflow.step1)
      );
      (next.creditFramework as any).confirmedAt = confirmedAt;
      workflow.step1.creditFramework = next.creditFramework;
      workflow.step1.delivery = {
        ...(workflow.step1.delivery || {}),
        mode: step1DeliveryMode(selection.deliveryMode, workflow.step1.delivery?.mode),
      };
      workflow.markModified('step1');
      workflow.step4.modules.forEach((m: any) => remember(m));
      workflow.step4.modules = deliveryChangePlan(workflow.step4.modules, next.standard).modules;
    }
    workflow.step4.lastCreditFix = {
      label: fix.label,
      at: new Date().toISOString(),
      before,
      ...(previousSelection ? { selection: previousSelection } : {}),
    };
    recomputeStep4Totals(workflow);
    workflow.markModified('step4');
    await workflow.save();
    res.json({ success: true, data: await view(workflow) });
  } catch (error) {
    loggingService.error('Error applying a credit fix', { error });
    fail(res, 500, 'Failed to apply the fix');
  }
});

router.post(
  '/:id/step4/credit-fix/undo',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const workflow: any = await load(req.params.id);
      const last = workflow?.step4?.lastCreditFix;
      if (!last?.before) return fail(res, 400, 'There is no fix to undo');
      workflow.step4.modules = workflow.step4.modules.map((m: any) =>
        last.before[m.id] ? { ...m, ...last.before[m.id] } : m
      );
      // A selection fix is undone too (the delivery mode it switched).
      if (last.selection) {
        const confirmedAt = creditConfirmedAt(workflow.step1);
        const prev = creditFrameworkFor(
          workflow.step1.creditFramework,
          normaliseSelection(last.selection),
          programmeCreditsOf(workflow.step1)
        );
        (prev.creditFramework as any).confirmedAt = confirmedAt;
        workflow.step1.creditFramework = prev.creditFramework;
        workflow.step1.delivery = {
          ...(workflow.step1.delivery || {}),
          mode: step1DeliveryMode(last.selection.deliveryMode, workflow.step1.delivery?.mode),
        };
        workflow.markModified('step1');
      }
      workflow.step4.lastCreditFix = undefined;
      recomputeStep4Totals(workflow);
      workflow.markModified('step4');
      await workflow.save();
      res.json({ success: true, data: await view(workflow) });
    } catch (error) {
      loggingService.error('Error undoing a credit fix', { error });
      fail(res, 500, 'Failed to undo the fix');
    }
  }
);

router.post(
  '/:id/step4/credit-override',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const workflow: any = await load(req.params.id);
      if (!workflow?.step4?.modules) return fail(res, 404, 'Step 4 not found');
      const key = String(req.body?.key || '');
      const reason = String(req.body?.reason || '').trim();
      const alert = complianceOf(workflow).find((a) => a.key === key);
      if (!alert) return fail(res, 409, 'That alert no longer applies; the page will refresh');
      if (alert.blocking) {
        return fail(
          res,
          400,
          'Whole credits and the programme total must be fixed; they cannot be kept with a reason'
        );
      }
      if (reason.length < MIN_REASON) return fail(res, 400, 'Give a reason for keeping this value');
      const user = (req as any).user;
      const others = (workflow.step4.creditOverrides || []).filter((o: any) => o.key !== key);
      workflow.step4.creditOverrides = [
        ...others,
        {
          key,
          reason: reason.slice(0, 1000),
          by: user?.email || user?.name || user?.id,
          at: new Date().toISOString(),
          message: alert.message,
        },
      ];
      workflow.markModified('step4');
      await workflow.save();
      res.json({ success: true, data: await view(workflow) });
    } catch (error) {
      loggingService.error('Error saving a credit override', { error });
      fail(res, 500, 'Failed to save the reason');
    }
  }
);

router.delete(
  '/:id/step4/credit-override',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const workflow: any = await load(req.params.id);
      if (!workflow?.step4) return fail(res, 404, 'Step 4 not found');
      const key = String(req.body?.key || req.query.key || '');
      workflow.step4.creditOverrides = (workflow.step4.creditOverrides || []).filter(
        (o: any) => o.key !== key
      );
      workflow.markModified('step4');
      await workflow.save();
      res.json({ success: true, data: await view(workflow) });
    } catch (error) {
      loggingService.error('Error removing a credit override', { error });
      fail(res, 500, 'Failed to remove the reason');
    }
  }
);

router.post(
  '/:id/step4/module/:moduleId/credit-undo',
  validateJWT,
  loadUser,
  async (req: Request, res: Response) => {
    try {
      const workflow: any = await load(req.params.id);
      const module = workflow?.step4?.modules?.find((m: any) => m.id === req.params.moduleId);
      if (!module) return fail(res, 404, 'Module not found');
      const last = module.lastCreditEdit;
      if (!last?.before) return fail(res, 400, 'There is no hours or credits change to undo');
      Object.assign(module, last.before);
      module.lastCreditEdit = undefined;
      recomputeStep4Totals(workflow);
      workflow.markModified('step4');
      await workflow.save();
      res.json({ success: true, data: await view(workflow) });
    } catch (error) {
      loggingService.error('Error undoing a credit edit', { error });
      fail(res, 500, 'Failed to undo');
    }
  }
);

export default router;

/** Step 4 generation waits for a confirmed credit system (spec section 1). */
export async function requireCreditSystem(req: Request, res: Response, next: () => void) {
  try {
    const workflow: any = isValidObjectId(req.params.id)
      ? await CurriculumWorkflow.findById(req.params.id)
          .select({ 'step1.creditFramework': 1 })
          .lean()
      : null;
    if (!workflow || creditConfirmedAt(workflow.step1)) return next();
    return res.status(409).json({
      success: false,
      code: 'CREDIT_SYSTEM_REQUIRED',
      error:
        "Confirm the credit system in Step 1 before generating modules. It sets each module's credits and hours.",
    });
  } catch (error) {
    loggingService.warn('Credit-system gate could not check the workflow', { error });
    return next();
  }
}

export { selectionOf, resolveStandard };
