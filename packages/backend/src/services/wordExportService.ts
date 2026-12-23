import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  AlignmentType,
  PageBreak,
  HeadingLevel,
  Bookmark,
  InternalHyperlink,
} from 'docx';
import { loggingService } from './loggingService';
import { moduleLabelOf } from '../utils/moduleIdentity';
import { bloomIndex, statedBloom } from './assessmentGeneratorService';
import { modulesInDocument, outlinesStep10, validationFromPlans } from './step10Completion';
import {
  examCountLabel,
  countExamItems,
  refreshExamCounts,
  step13Validation,
} from './step13Validation';
import { unresolvedIssues } from './unresolvedIssues';
import { creditConfirmedAt, standardOf } from './credit/programme';
import { displayHours } from './credit/standard';
import { ASSESSMENT_RULES, AssessmentRules } from './assessmentRules';
import { evidenceLabel } from './competencyEvidence';
import { PER_MODULE_ARRAYS } from '../utils/perModuleExport';
import { entryRequirementsLabel } from '../utils/entryRequirements';
import { step12SummaryFromPacks, step12ValidationFromPacks } from './deliverableValidation';
import { normaliseTopic } from '../utils/topicShape';
import { cleanModelOutput, xmlSafeDeep } from '../utils/xmlSafe';
import { layoutProse, LaidOut, paragraphsOf } from '../utils/proseLayout';
import { deriveModuleLevels } from './moduleLevels';
import { programmeSyllabusBody } from './syllabusDocx';

interface WorkflowData {
  projectName: string;
  /** Set when the export is one pathway: core modules plus this specialisation (services/specialisations). */
  specialisation?: { name: string; group: string; credits: number; coreCredits: number };
  step1?: any;
  step2?: any;
  step3?: any;
  step4?: any;
  step5?: any;
  step6?: any;
  step7?: any;
  step8?: any;
  step9?: any;
  step10?: any;
  step11?: any;
  step12?: any;
  step13?: any;
  step14?: any;
  assessmentRules?: AssessmentRules;
  occupationEvidence?: any;
  kbEvidence?: any;
  knowledgeLibrary?: any;
  /** What an uploaded course document holds that belongs to no step (services/courseContent). */
  documentNotes?: Array<{ heading: string; text: string }>;
  createdAt?: string;
  updatedAt?: string;
}

// Progress callback for real-time updates
export interface DocumentGenerationProgress {
  stage: string;
  currentSection: string;
  sectionsCompleted: number;
  totalSections: number;
  message: string;
}

export type ProgressCallback = (progress: DocumentGenerationProgress) => void;

// Font specifications - Arial throughout
const FONT_FAMILY = 'Arial';
const FONT_SIZES = {
  H1: 32, // 16pt in half-points
  H2: 28, // 14pt
  H3: 24, // 12pt
  BODY: 22, // 11pt
  TABLE: 21, // 10.5pt
};

// Line spacing: 1.15
const LINE_SPACING = 276; // 240 * 1.15

/**
 * The top-level heading of each step's section, shared by the section and the contents page
 * so a contents entry always names, and links to, a heading that exists.
 */
const SECTION_HEADINGS: Record<number, string> = {
  1: '1. Program Foundation',
  2: '2. Competency Framework (KSC)',
  3: '3. Program Learning Outcomes (PLOs)',
  4: '4. Course Structure & Module Learning Outcomes',
  5: '5. Academic Sources',
  6: '6. Reading Lists',
  7: '7. Comprehensive Assessment Package',
  8: '8. Case Studies',
  9: '9. Glossary',
  10: '10. Lesson Plans & PPT Generation',
  11: '11. PowerPoint Decks',
  12: '12. Assignment Packs',
  13: '13. Summative Exam',
  14: '14. Programme Syllabus',
};
const UNRESOLVED_HEADING = 'Unresolved Issues';
const DOCUMENT_NOTES_HEADING = 'Other Content from the Course Document';

/** A Word bookmark name for a heading: a letter first, no spaces, at most 40 characters. */
export const headingBookmark = (text: string): string =>
  `h_${text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')}`.slice(0, 40);

// Paragraph spacing: 6pt before and after
const PARA_SPACING = {
  before: 120, // 6pt in twentieths of a point
  after: 120,
};

/**
 * Text this long or shorter is kept as one paragraph. Longer text is split where its author split
 * it, or between sentences (utils/proseLayout); its words are never changed.
 */
const SINGLE_PARAGRAPH_CHARS = 500;

export class WordExportService {
  /**
   * A passage laid out as paragraphs, or as a list when it is written as one. Approved text is
   * printed exactly as approved: this used to ask GPT-4o-mini to reflow long passages, which
   * could reword them (Rejin's audit, 16 October 2026).
   */
  private async layoutText(text: string, _context: string): Promise<LaidOut> {
    if (!text || text.trim().length === 0) {
      return { paragraphs: [], bullets: [] };
    }
    if (text.trim().length <= SINGLE_PARAGRAPH_CHARS && !text.includes('\n')) {
      return { paragraphs: [text.trim()], bullets: [] };
    }
    return layoutProse(text);
  }

  /** Prose as paragraphs: its own blank-line breaks, or groups of about four sentences. */
  private splitIntoParagraphs(text: string): string[] {
    return paragraphsOf(text);
  }

  /**
   * Create formatted paragraphs with Times New Roman font and proper spacing
   */
  /**
   * For a section that renders only paragraphs: the formatted text, with anything the model
   * returned as a list kept as "• " lines. Seven sections rendered `paragraphs` alone, so text the
   * model chose to list was left out of the document; a whole case study scenario could vanish.
   */
  private async formatAsParagraphs(
    text: string,
    context: string
  ): Promise<{ paragraphs: string[]; bullets: string[] }> {
    const formatted = await this.layoutText(text, context);
    return {
      paragraphs: [...formatted.paragraphs, ...formatted.bullets.map((b) => `• ${b}`)],
      bullets: [],
    };
  }

  private createFormattedParagraphs(
    texts: string[],
    options: { isBullet?: boolean; size?: number; isNumbered?: boolean } = {}
  ): Paragraph[] {
    const size = options.size || FONT_SIZES.BODY;
    return texts.map(
      (text, index) =>
        new Paragraph({
          children: [
            new TextRun({
              text: options.isBullet
                ? `• ${text}`
                : options.isNumbered
                  ? `${index + 1}. ${text}`
                  : text,
              font: FONT_FAMILY,
              size,
            }),
          ],
          spacing: {
            line: LINE_SPACING,
            ...PARA_SPACING,
          },
        })
    );
  }

  /**
   * Create table cell with Arial font
   */
  private createTableCell(
    text: string,
    options: { bold?: boolean; shading?: string; width?: number } = {}
  ): TableCell {
    return new TableCell({
      children: [
        new Paragraph({
          children: [
            new TextRun({
              text,
              bold: options.bold ?? false,
              size: FONT_SIZES.TABLE,
              font: FONT_FAMILY,
            }),
          ],
          spacing: {
            line: LINE_SPACING,
          },
        }),
      ],
      shading: options.shading ? { fill: options.shading } : undefined,
      width: options.width ? { size: options.width, type: WidthType.PERCENTAGE } : undefined,
    });
  }

  /**
   * What the automated checks could not pass, at the front of the document (services/
   * unresolvedIssues). The 21 September review found the export "concealed unresolved
   * defects behind a polished structure": failures were scattered across step tables or
   * absent, and a missing step left only a gap in the numbering.
   */
  private generateUnresolvedIssuesSection(workflow: WorkflowData, out: any[]): void {
    const issues = unresolvedIssues(workflow, new Date().getFullYear());
    const KIND_LABELS: Record<string, string> = {
      fail: 'Fails',
      not_checked: 'Not checked',
      missing: 'Missing',
      proposal: 'Needs approval',
      review: 'Needs review',
    };
    out.push(this.createH1(UNRESOLVED_HEADING));
    out.push(
      ...this.createFormattedParagraphs([
        'This list is produced automatically when the document is generated. It shows every check that failed or could not be run, every step with no content, every AI proposal that still needs institutional approval, and topics that look repeated across modules.',
        'A passing check is not academic approval. Every section of this document still needs review by a subject expert.',
      ])
    );
    if (!issues.length) {
      out.push(
        ...this.createFormattedParagraphs([
          'No automated check failed, and no step is missing, as of this document.',
        ])
      );
      return;
    }
    const counts = Object.entries(KIND_LABELS)
      .map(([kind, label]) => [label, issues.filter((i) => i.kind === kind).length] as const)
      .filter(([, n]) => n > 0)
      .map(([label, n]) => `${label}: ${n}`)
      .join(' · ');
    out.push(...this.createFormattedParagraphs([counts]));
    out.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            tableHeader: true,
            children: [
              this.createTableCell('Step', { bold: true, shading: 'E8EAF6', width: 22 }),
              this.createTableCell('Issue', { bold: true, shading: 'E8EAF6', width: 58 }),
              this.createTableCell('Status', { bold: true, shading: 'E8EAF6', width: 20 }),
            ],
          }),
          ...issues.map(
            (issue) =>
              new TableRow({
                children: [
                  this.createTableCell(`${issue.step}. ${issue.stepName}`),
                  this.createTableCell(issue.issue),
                  this.createTableCell(KIND_LABELS[issue.kind]),
                ],
              })
          ),
        ],
      })
    );
  }

  /**
   * The institution's assessment rules as it stated them, each rule not stated marked so (the
   * 21 September review, 5.7). The generator never writes these itself.
   */
  private createAssessmentRulesBlock(rules: AssessmentRules | undefined): any[] {
    return [
      this.createH2('Assessment Rules'),
      ...this.createFormattedParagraphs([
        'Stated by the institution, not written by the generator. A rule not stated is listed under Unresolved Issues.',
      ]),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            tableHeader: true,
            children: [
              this.createTableCell('Rule', { bold: true, shading: 'e2e8f0', width: 25 }),
              this.createTableCell("Institution's rule", {
                bold: true,
                shading: 'e2e8f0',
                width: 75,
              }),
            ],
          }),
          ...ASSESSMENT_RULES.map(
            ({ key, label }) =>
              new TableRow({
                children: [
                  this.createTableCell(label, { bold: true }),
                  this.createTableCell(rules?.[key]?.trim() || 'Not stated by the institution'),
                ],
              })
          ),
        ],
      }),
    ];
  }

  /**
   * Build a KSC lookup map from Step 2 data for Step 4 references
   */
  private buildKSCMap(step2: any): Map<string, string> {
    const kscMap = new Map<string, string>();

    if (step2.knowledgeItems) {
      step2.knowledgeItems.forEach((item: any) => {
        if (item.id) {
          kscMap.set(item.id, item.statement || item.description || item.title || '');
        }
      });
    }

    if (step2.skillItems) {
      step2.skillItems.forEach((item: any) => {
        if (item.id) {
          kscMap.set(item.id, item.statement || item.description || item.title || '');
        }
      });
    }

    // attitudeItems is a legacy mirror of competencyItems written for backward
    // compatibility. The two share ids (C1, C2, …), so reading both would let a
    // mirror that has drifted overwrite the competencies actually on file and
    // silently reinstate pre-edit wording. Take the canonical array only.
    const competencyItems = step2.competencyItems?.length
      ? step2.competencyItems
      : step2.attitudeItems || [];

    competencyItems.forEach((item: any) => {
      if (item.id) {
        kscMap.set(item.id, item.statement || item.description || item.title || '');
      }
    });

    return kscMap;
  }

  /**
   * Create H1 heading - Arial 16pt Bold
   */
  /**
   * The credit system faculty confirmed in Step 1 and the standard it sets, with the source of
   * each value (services/credit; Logan Pacey's spec, 25 November 2026: "Store the selection with
   * the programme and include it in the Word export").
   */
  private generateCreditSystemSection(workflow: WorkflowData, out: any[]): void {
    const step1 = workflow.step1;
    if (!step1) return;
    out.push(this.createH1('Credit System and Study Hours'));
    if (!creditConfirmedAt(step1)) {
      out.push(
        ...this.createFormattedParagraphs([
          'No credit system has been confirmed in Step 1, so module credits and hours have not been checked against a standard.',
        ])
      );
      return;
    }
    const std = standardOf(step1);
    const sel = std.selection;
    const pct = (n: number) => `${Math.round(n * 100)}%`;
    // Official sources with their address; a recommended default says no official rule sets it.
    const cite = (s: { title: string; url: string; recommended?: boolean } | null) =>
      !s
        ? ''
        : s.recommended || !s.url
          ? ' (recommended default; no official rule sets it)'
          : ` (${s.title}: ${s.url})`;
    const TYPE: Record<string, string> = {
      certificate: 'Certificate / diploma',
      associate: 'Associate / foundation / HNC-HND',
      bachelor: "Bachelor's",
      master: "Master's / postgraduate",
      executive: 'Executive / MBA',
      apprenticeship: 'Apprenticeship (UK)',
    };
    const MODE: Record<string, string> = {
      in_person: 'In person',
      blended: 'Blended / hybrid',
      online: 'Online',
    };
    const awards = Object.entries(std.awardTotals)
      .map(([k, v]) => `${k} ${Array.isArray(v) ? v.join('-') : v}`)
      .join('; ');
    out.push(
      ...this.createFormattedParagraphs(
        [
          `Credit system: ${std.systemLabel}${sel.usTerm ? ` (${sel.usTerm} credits)` : ''}`,
          `Country: ${std.countryName || 'none chosen (system default)'}`,
          `Programme type: ${TYPE[sel.programmeType] || sel.programmeType}`,
          `Delivery mode: ${MODE[sel.deliveryMode]}`,
          `International (visa) students: ${sel.internationalStudents ? 'yes' : 'no'}`,
          `Programme credits: ${step1.creditFramework?.credits ?? 'not credit-rated'}`,
          `Hours per credit: ${displayHours(std.hoursPerCredit)}${std.hoursPerCreditEditable ? ` (allowed ${std.hoursPerCreditRange.join('-')})` : ''}${cite(std.hoursSource)}`,
          `Default contact share: ${pct(std.contactShare)} (usual range ${pct(std.contactShareRange[0])}-${pct(std.contactShareRange[1])})${cite(std.contactSource)}`,
          `Online share for the delivery mode: ${pct(std.onlineShareRange[0])}-${pct(std.onlineShareRange[1])}${cite(std.deliverySource)}`,
          ...(awards ? [`Award credit totals: ${awards}${cite(std.awardSource)}`] : []),
          `Confirmed: ${String(creditConfirmedAt(step1)).slice(0, 10)}`,
        ],
        { isBullet: true }
      )
    );
    if (std.gaps.length) {
      out.push(
        ...this.createFormattedParagraphs([
          `No official source was found for: ${std.gaps.join('; ')}.`,
        ])
      );
    }
  }

  private createH1(text: string): Paragraph {
    return new Paragraph({
      // A real Word heading, so the document has a navigable outline and a screen reader can
      // move by section; it was bold text only. The run keeps the look, and black overrides
      // the heading style's default blue.
      heading: HeadingLevel.HEADING_1,
      // Bookmarked, so the contents page can link to it.
      children: [
        new Bookmark({
          id: headingBookmark(text),
          children: [
            new TextRun({
              text,
              bold: true,
              size: FONT_SIZES.H1,
              font: FONT_FAMILY,
              color: '000000',
            }),
          ],
        }),
      ],
      spacing: {
        before: 400,
        after: 200,
        line: LINE_SPACING,
      },
    });
  }

  /**
   * A contents page linking to each section's heading. Written out rather than as a Word
   * contents field: a field is empty until Word updates it, and Word for the web and Google
   * Docs do not, so the page would arrive blank there.
   */
  private createContentsPage(headings: string[]): Paragraph[] {
    return [
      new Paragraph({
        children: [
          new TextRun({ text: 'Contents', bold: true, size: FONT_SIZES.H1, font: FONT_FAMILY }),
        ],
        spacing: { after: 200, line: LINE_SPACING },
      }),
      ...headings.map(
        (text) =>
          new Paragraph({
            children: [
              new InternalHyperlink({
                anchor: headingBookmark(text),
                children: [
                  new TextRun({
                    text,
                    font: FONT_FAMILY,
                    size: FONT_SIZES.BODY,
                    color: '1a365d',
                    underline: {},
                  }),
                ],
              }),
            ],
            spacing: { after: 120, line: LINE_SPACING },
          })
      ),
    ];
  }

  /**
   * Create H2 heading - Arial 14pt Bold
   */
  private createH2(text: string): Paragraph {
    return new Paragraph({
      // A real Word heading, so the document has a navigable outline and a screen reader can
      // move by section; it was bold text only. The run keeps the look, and black overrides
      // the heading style's default blue.
      heading: HeadingLevel.HEADING_2,
      children: [
        new TextRun({
          text,
          bold: true,
          size: FONT_SIZES.H2,
          font: FONT_FAMILY,
          color: '000000',
        }),
      ],
      spacing: {
        before: 200,
        after: 100,
        line: LINE_SPACING,
      },
    });
  }

  /**
   * Create H3 heading - Arial 12pt Bold
   */
  private createH3(text: string): Paragraph {
    return new Paragraph({
      // A real Word heading, so the document has a navigable outline and a screen reader can
      // move by section; it was bold text only. The run keeps the look, and black overrides
      // the heading style's default blue.
      heading: HeadingLevel.HEADING_3,
      children: [
        new TextRun({
          text,
          bold: true,
          size: FONT_SIZES.H3,
          font: FONT_FAMILY,
          color: '000000',
        }),
      ],
      spacing: {
        before: 150,
        after: 80,
        line: LINE_SPACING,
      },
    });
  }

  /**
   * Generate Step 1 (Program Foundation) section
   */
  private async generateStep1Section(step1: any, contentChildren: any[]): Promise<void> {
    if (!step1) return;

    contentChildren.push(this.createH1(SECTION_HEADINGS[1]));

    // Program Description with intelligent formatting
    if (step1.programDescription) {
      contentChildren.push(this.createH2('Program Description'));
      const formatted = await this.layoutText(step1.programDescription, 'Program Description');
      if (formatted.paragraphs.length > 0) {
        contentChildren.push(...this.createFormattedParagraphs(formatted.paragraphs));
      }
      if (formatted.bullets.length > 0) {
        contentChildren.push(
          ...this.createFormattedParagraphs(formatted.bullets, { isBullet: true })
        );
      }
    }

    // Executive Summary with intelligent formatting
    if (step1.executiveSummary) {
      contentChildren.push(this.createH2('Executive Summary'));
      const formatted = await this.layoutText(step1.executiveSummary, 'Executive Summary');
      if (formatted.paragraphs.length > 0) {
        contentChildren.push(...this.createFormattedParagraphs(formatted.paragraphs));
      }
      if (formatted.bullets.length > 0) {
        contentChildren.push(
          ...this.createFormattedParagraphs(formatted.bullets, { isBullet: true })
        );
      }
    }

    // Credit Framework Table
    if (step1.creditFramework) {
      contentChildren.push(
        this.createH2('Credit Framework'),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                this.createTableCell('Credit System', { bold: true, shading: 'e2e8f0' }),
                this.createTableCell('Credits', { bold: true, shading: 'e2e8f0' }),
                this.createTableCell('Total Hours', { bold: true, shading: 'e2e8f0' }),
                this.createTableCell('Contact Hours', { bold: true, shading: 'e2e8f0' }),
                this.createTableCell('Independent Hours', { bold: true, shading: 'e2e8f0' }),
              ],
            }),
            new TableRow({
              children: [
                this.createTableCell(
                  String(step1.creditFramework.system || step1.creditFramework.creditSystem || '-')
                ),
                this.createTableCell(String(step1.creditFramework.credits || '-')),
                this.createTableCell(String(step1.creditFramework.totalHours || '-')),
                this.createTableCell(String(step1.creditFramework.contactHours || '-')),
                this.createTableCell(
                  String(
                    step1.creditFramework.independentHours ||
                      step1.creditFramework.selfStudyHours ||
                      '-'
                  )
                ),
              ],
            }),
          ],
        }),
        new Paragraph({ children: [], spacing: { after: 300 } })
      );
    }

    // Program Aims - intelligent formatting for list
    if (step1.programAims?.length) {
      contentChildren.push(this.createH2('Program Aims'));
      const aimsText = step1.programAims.join('; ');
      const formatted = await this.layoutText(aimsText, 'Program Aims List');
      if (formatted.bullets.length > 0) {
        contentChildren.push(
          ...this.createFormattedParagraphs(formatted.bullets, { isBullet: true })
        );
      } else {
        // Fallback: use numbered list
        contentChildren.push(
          ...this.createFormattedParagraphs(step1.programAims, { isNumbered: true })
        );
      }
    }

    // Entry Requirements. The model writes these; no institution has supplied or approved
    // them. Printed as settled fact, they read as the institution's admission, language and
    // RPL rules, which is what the 21 Sep 2026 review flagged as unauthorised claims.
    if (step1.entryRequirements) {
      const entryLabel = entryRequirementsLabel(step1);
      contentChildren.push(this.createH2(entryLabel.heading));
      if (entryLabel.note) {
        contentChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: entryLabel.note,
                italics: true,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
            ],
            spacing: { after: 120, line: LINE_SPACING },
          })
        );
      }
      const formatted = await this.layoutText(step1.entryRequirements, 'Entry Requirements');
      if (formatted.paragraphs.length > 0) {
        contentChildren.push(...this.createFormattedParagraphs(formatted.paragraphs));
      }
      if (formatted.bullets.length > 0) {
        contentChildren.push(
          ...this.createFormattedParagraphs(formatted.bullets, { isBullet: true })
        );
      }
    }

    // Career Pathways
    if (step1.careerPathways?.length) {
      contentChildren.push(this.createH2('Career Pathways'));
      contentChildren.push(
        ...this.createFormattedParagraphs(step1.careerPathways, { isBullet: true })
      );
    }

    // Job Roles
    if (step1.jobRoles?.length) {
      contentChildren.push(this.createH2('Target Job Roles'));
      const roleTexts = step1.jobRoles.map((role: string | { title: string }) =>
        typeof role === 'string' ? role : role.title
      );
      contentChildren.push(...this.createFormattedParagraphs(roleTexts, { isBullet: true }));
    }
  }

  /**
   * Generate Step 2 (Competency Framework) section
   */
  private async generateStep2Section(step2: any, contentChildren: any[]): Promise<void> {
    if (!step2) return;

    contentChildren.push(
      new Paragraph({ children: [new PageBreak()] }),
      this.createH1(SECTION_HEADINGS[2])
    );

    // Helper to generate KSC item section (knowledge, skills, competencies)
    const generateKSCItems = (items: any[], title: string, detailedLabel: string) => {
      if (!items?.length) return;

      contentChildren.push(this.createH2(title));

      const rows = [
        new TableRow({
          children: [
            this.createTableCell('ID', { bold: true, shading: 'e2e8f0', width: 10 }),
            this.createTableCell('Statement', { bold: true, shading: 'e2e8f0', width: 55 }),
            // The knowledge-base passages that support it (the 21 September review, 5.2).
            this.createTableCell('Evidence', { bold: true, shading: 'e2e8f0', width: 35 }),
          ],
        }),
      ];

      items.forEach((item: any) => {
        rows.push(
          new TableRow({
            children: [
              this.createTableCell(item.id || '-'),
              this.createTableCell(item.statement || item.description || item.title || '-'),
              this.createTableCell(evidenceLabel(item)),
            ],
          })
        );
      });

      contentChildren.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows,
        })
      );

      // Add detailed descriptions below table
      contentChildren.push(
        new Paragraph({
          children: [
            new TextRun({
              text: `${detailedLabel}:`,
              bold: true,
              size: FONT_SIZES.BODY,
              font: FONT_FAMILY,
            }),
          ],
          spacing: { before: 200, after: 100, line: LINE_SPACING },
        })
      );

      items.forEach((item: any) => {
        const statement = item.statement || item.description || item.title || '';
        const detailedDesc =
          item.description && item.statement !== item.description ? item.description : statement;

        contentChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `${item.id || ''}: `,
                bold: true,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
              new TextRun({
                text: detailedDesc,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
            ],
            spacing: { after: 100, line: LINE_SPACING },
          })
        );
      });
    };

    generateKSCItems(step2.knowledgeItems, 'Knowledge', 'Detailed Knowledge Requirements');
    generateKSCItems(step2.skillItems, 'Skills', 'Detailed Skill Requirements');
    generateKSCItems(step2.competencyItems, 'Competencies', 'Detailed Competency Requirements');
  }

  /**
   * Generate Step 3 (Program Learning Outcomes) section
   */
  private async generateStep3Section(
    step3: any,
    contentChildren: any[],
    kscMap: Map<string, string>
  ): Promise<void> {
    if (!step3?.outcomes?.length) return;

    contentChildren.push(
      new Paragraph({ children: [new PageBreak()] }),
      this.createH1(SECTION_HEADINGS[3])
    );

    step3.outcomes.forEach((plo: any, index: number) => {
      contentChildren.push(
        // Manually added outcomes carry a generated id (plo-user-…); their
        // display code is the readable label, so prefer it.
        this.createH3(`${plo.code || plo.id || `PLO${index + 1}`}: ${plo.statement || ''}`),
        new Paragraph({
          children: [
            new TextRun({
              text: `Bloom Level: ${plo.bloomLevel || 'N/A'}`,
              size: FONT_SIZES.BODY,
              font: FONT_FAMILY,
              italics: true,
              color: '4a5568',
            }),
          ],
          spacing: { after: 100, line: LINE_SPACING },
        })
      );

      // Add detailed explanation/description if available
      const explanation = plo.explanation || plo.description || plo.rationale;
      if (explanation && explanation !== plo.statement) {
        contentChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: 'Explanation: ',
                bold: true,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
              new TextRun({
                text: explanation,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
            ],
            spacing: { after: 100, line: LINE_SPACING },
          })
        );
      }

      // Add competency links with full statements if available
      const competencyLinks = plo.competencyLinks || plo.linkedKSCs;
      if (competencyLinks && competencyLinks.length > 0) {
        const kscDetails = competencyLinks
          .map((kscId: string) => {
            const statement = kscMap.get(kscId);
            return statement ? `${kscId}: ${statement}` : kscId;
          })
          .join('; ');

        contentChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `Linked Competencies: ${kscDetails}`,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
                italics: true,
              }),
            ],
            spacing: { after: 200, line: LINE_SPACING },
          })
        );
      } else {
        contentChildren.push(
          new Paragraph({
            children: [],
            spacing: { after: 100 },
          })
        );
      }
    });
  }

  /**
   * Generate Step 4 (Course Structure & MLOs) section
   */
  private async generateStep4Section(
    step4: any,
    contentChildren: any[],
    kscMap: Map<string, string>,
    step1?: any
  ): Promise<void> {
    if (!step4?.modules?.length) return;
    // Each module's year and level (services/moduleLevels): stored, or derived where Step 4
    // predates levels and Step 1 is to hand.
    const moduleLevels = step1 ? deriveModuleLevels(step4.modules, step1) : null;

    contentChildren.push(
      new Paragraph({ children: [new PageBreak()] }),
      this.createH1(SECTION_HEADINGS[4])
    );

    // Summary
    contentChildren.push(
      new Paragraph({
        children: [
          new TextRun({
            text: `Total Program Hours: ${step4.totalProgramHours || '-'} | Contact: ${step4.totalContactHours || '-'} | Independent: ${step4.totalIndependentHours || '-'}`,
            size: FONT_SIZES.BODY,
            font: FONT_FAMILY,
            color: '4a5568',
          }),
        ],
        spacing: { after: 200, line: LINE_SPACING },
      })
    );

    for (const [moduleIndex, module] of step4.modules.entries()) {
      // Real generated modules store the code under `code` (frontend shape);
      // the typed model calls it `moduleCode`. Accept either so the heading
      // always carries a code — the re-import parser keys modules on it.
      const moduleCode = module.moduleCode || module.code;
      const independentHours =
        module.independentHours !== undefined && module.independentHours !== null
          ? module.independentHours
          : module.selfStudyHours !== undefined && module.selfStudyHours !== null
            ? module.selfStudyHours
            : module.totalHours && module.contactHours
              ? module.totalHours - module.contactHours
              : '-';

      contentChildren.push(
        this.createH3(
          moduleCode ? `${moduleCode}: ${module.title || 'Untitled'}` : module.title || 'Untitled'
        ),
        new Paragraph({
          children: [
            new TextRun({
              text: `Hours: ${module.totalHours || '-'} (Contact: ${module.contactHours || '-'}, Independent: ${independentHours})`,
              size: FONT_SIZES.BODY,
              font: FONT_FAMILY,
            }),
          ],
          spacing: { after: 100, line: LINE_SPACING },
        })
      );

      const levelLabel = moduleLevels?.[moduleIndex]?.levelLabel || module.levelLabel;
      if (levelLabel) {
        contentChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `Level: ${levelLabel}`,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
            ],
            spacing: { after: 100, line: LINE_SPACING },
          })
        );
      }

      // Module description — needed so SMEs can edit it in Word and have
      // the change round-trip back via the curriculum re-upload feature.
      if (module.description && String(module.description).trim()) {
        contentChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: 'Description: ',
                bold: true,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
              new TextRun({
                text: String(module.description),
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
            ],
            spacing: { before: 80, after: 100, line: LINE_SPACING },
          })
        );
      }

      // Module Learning Outcomes - in tabular format with KSC mappings
      if (module.mlos?.length) {
        contentChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: 'Module Learning Outcomes:',
                bold: true,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
            ],
            spacing: { before: 100, after: 80, line: LINE_SPACING },
          })
        );

        // The "Code" column carries the SME-visible MLO code (M1-LO1 etc.)
        // The re-upload parser uses this code as the match key, so the SME
        // can edit the statement freely without breaking the mapping.
        const mloRows = [
          new TableRow({
            children: [
              this.createTableCell('Code', { bold: true, shading: 'e2e8f0', width: 10 }),
              this.createTableCell('Learning Outcome', {
                bold: true,
                shading: 'e2e8f0',
                width: 42,
              }),
              this.createTableCell('Bloom Level', { bold: true, shading: 'e2e8f0', width: 12 }),
              this.createTableCell('Verb', { bold: true, shading: 'e2e8f0', width: 10 }),
              this.createTableCell('Linked PLOs', { bold: true, shading: 'e2e8f0', width: 12 }),
              this.createTableCell('Linked KSCs', { bold: true, shading: 'e2e8f0', width: 14 }),
            ],
          }),
        ];

        module.mlos.forEach((mlo: any) => {
          const linkedKSCs =
            mlo.competencyLinks || mlo.linkedKSCs || mlo.linkedKSC || mlo.kscLinks || [];

          let kscStatements = '';
          if (Array.isArray(linkedKSCs) && linkedKSCs.length > 0) {
            kscStatements = linkedKSCs
              .map((kscId: string) => {
                const statement = kscMap.get(kscId);
                if (statement) {
                  const truncatedStatement =
                    statement.length > 80 ? statement.substring(0, 80) + '...' : statement;
                  return `${kscId}: ${truncatedStatement}`;
                }
                return kscId;
              })
              .join('\n\n');
          } else {
            kscStatements = '-';
          }

          const linkedPLOs = Array.isArray(mlo.linkedPLOs) ? mlo.linkedPLOs.join(', ') : '-';

          mloRows.push(
            new TableRow({
              children: [
                this.createTableCell(mlo.code || mlo.id || '-'),
                this.createTableCell(mlo.statement || '-'),
                this.createTableCell(mlo.bloomLevel || '-'),
                this.createTableCell(mlo.verb || '-'),
                this.createTableCell(linkedPLOs || '-'),
                this.createTableCell(kscStatements),
              ],
            })
          );
        });

        contentChildren.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: mloRows,
          })
        );
      }

      // Topics — included so SMEs can edit/reorder/add/remove them in Word.
      // Bullet format keeps it lightweight and easy for the re-upload parser
      // to pick up: "• [n] Title (Xh)".
      if (Array.isArray(module.topics) && module.topics.length > 0) {
        contentChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: 'Topics:',
                bold: true,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
            ],
            spacing: { before: 100, after: 50, line: LINE_SPACING },
          })
        );
        module.topics.forEach((raw: any, idx: number) => {
          // Topics are stored as strings; reading `.title` off a string printed every named
          // topic as "Untitled topic". See topicShape.
          const topic = normaliseTopic(raw, idx);
          const seq = topic.sequence;
          const hoursPart =
            typeof topic.hours === 'number' && topic.hours > 0 ? ` (${topic.hours}h)` : '';
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: `• [${seq}] ${topic.title || 'Untitled topic'}${hoursPart}`,
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                }),
              ],
              spacing: { after: 30, line: LINE_SPACING },
              indent: { left: 360 },
            })
          );
        });
      }

      // Contact Activities
      if (
        module.contactActivities &&
        Array.isArray(module.contactActivities) &&
        module.contactActivities.length > 0
      ) {
        contentChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: 'Contact Activities:',
                bold: true,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
            ],
            spacing: { before: 100, after: 50, line: LINE_SPACING },
          })
        );

        module.contactActivities.forEach((activity: any) => {
          if (activity) {
            let activityText = '';
            if (typeof activity === 'object' && activity.type && activity.title) {
              const hours = activity.hours ? ` (${activity.hours}h)` : '';
              const type = activity.type.charAt(0).toUpperCase() + activity.type.slice(1);
              activityText = `${type}: ${activity.title}${hours}`;
            } else if (typeof activity === 'string') {
              activityText = activity;
            }

            if (activityText) {
              contentChildren.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `• ${activityText}`,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                    }),
                  ],
                  spacing: { after: 30, line: LINE_SPACING },
                  indent: { left: 360 },
                })
              );
            }
          }
        });
      }

      // Independent Activities
      if (
        module.independentActivities &&
        Array.isArray(module.independentActivities) &&
        module.independentActivities.length > 0
      ) {
        contentChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: 'Independent Activities:',
                bold: true,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
            ],
            spacing: { before: 100, after: 50, line: LINE_SPACING },
          })
        );

        module.independentActivities.forEach((activity: any) => {
          if (activity) {
            let activityText = '';
            if (typeof activity === 'object' && activity.type && activity.title) {
              const hours = activity.hours ? ` (${activity.hours}h)` : '';
              const type = activity.type.charAt(0).toUpperCase() + activity.type.slice(1);
              activityText = `${type}: ${activity.title}${hours}`;
            } else if (typeof activity === 'string') {
              activityText = activity;
            }

            if (activityText) {
              contentChildren.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `• ${activityText}`,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                    }),
                  ],
                  spacing: { after: 30, line: LINE_SPACING },
                  indent: { left: 360 },
                })
              );
            }
          }
        });
      }

      // Add spacing between modules
      contentChildren.push(
        new Paragraph({
          children: [],
          spacing: { after: 300 },
        })
      );
    }
  }

  /**
   * Generate Step 5 (Academic Sources) section
   */
  /**
   * Resolve a module id to something a reader recognises.
   *
   * The reading-list and source sections headed each group with the raw document id
   * ("Module mod-m35 Readings"), which tells a curriculum author nothing and makes a gap
   * hard to spot - a reviewer noticing that "mod-m35" was absent had to go and look up
   * which module that was. Renders "M35: Strategic Human Resource Management" where both
   * parts exist, degrading to whichever is present, because imported modules carry an
   * empty code and an id like "mod-imported-d330ccc03102".
   */
  private buildModuleLabels(step4: any): Map<string, string> {
    const labels = new Map<string, string>();
    for (const module of step4?.modules || []) {
      if (!module?.id) continue;
      const code = String(module.code || '').trim();
      const title = String(module.title || '').trim();
      const label = [code, title].filter(Boolean).join(': ');
      labels.set(module.id, label || module.id);
    }
    return labels;
  }

  private async generateStep5Section(
    step5: any,
    contentChildren: any[],
    step4?: any
  ): Promise<void> {
    const moduleLabels = this.buildModuleLabels(step4);
    if (!step5?.sources?.length) return;

    contentChildren.push(
      new Paragraph({ children: [new PageBreak()] }),
      this.createH1(SECTION_HEADINGS[5])
    );

    // Group by module if moduleId exists, otherwise list all
    const sourcesByModule: { [key: string]: any[] } = {};
    const sourcesWithoutModule: any[] = [];

    step5.sources.forEach((source: any) => {
      if (source.moduleId) {
        if (!sourcesByModule[source.moduleId]) {
          sourcesByModule[source.moduleId] = [];
        }
        sourcesByModule[source.moduleId].push(source);
      } else {
        sourcesWithoutModule.push(source);
      }
    });

    // General sources first
    if (sourcesWithoutModule.length > 0) {
      contentChildren.push(this.createH2('General Sources'));
      sourcesWithoutModule.forEach((source: any) => {
        contentChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `• ${source.citation || source.title || 'Untitled'}`,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
            ],
            spacing: { after: 80, line: LINE_SPACING },
          })
        );
      });
    }

    // Module-specific sources
    Object.entries(sourcesByModule).forEach(([moduleId, sources]) => {
      contentChildren.push(this.createH2(`${moduleLabels.get(moduleId) || moduleId} — Sources`));
      sources.forEach((source: any) => {
        contentChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `• ${source.citation || source.title || 'Untitled'}`,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
            ],
            spacing: { after: 80, line: LINE_SPACING },
          })
        );
      });
    });
  }

  /**
   * Generate Step 6 (Reading Lists) section
   */
  private async generateStep6Section(
    step6: any,
    contentChildren: any[],
    step4?: any
  ): Promise<void> {
    if (!step6) return;
    const moduleLabels = this.buildModuleLabels(step4);

    contentChildren.push(
      new Paragraph({ children: [new PageBreak()] }),
      this.createH1(SECTION_HEADINGS[6])
    );

    // Helper function to get reading text
    const getReadingText = (reading: any): string => {
      return typeof reading === 'string'
        ? reading
        : reading.citation || reading.title || 'Untitled';
    };

    // Collect all readings with de-duplication
    const allReadings = new Set<string>();

    // Core Readings - with de-duplication
    if (step6.coreReadings?.length) {
      contentChildren.push(this.createH2('Core Readings'));
      step6.coreReadings.forEach((reading: any) => {
        const readingText = getReadingText(reading);
        if (!allReadings.has(readingText)) {
          allReadings.add(readingText);
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: `• ${readingText}`,
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                }),
              ],
              spacing: { after: 80, line: LINE_SPACING },
            })
          );
        }
      });
    }

    // Supplementary Readings - with de-duplication
    if (step6.supplementaryReadings?.length) {
      contentChildren.push(this.createH2('Supplementary Readings'));
      const suppReadingsSet = new Set<string>();
      step6.supplementaryReadings.forEach((reading: any) => {
        const readingText = getReadingText(reading);
        if (!allReadings.has(readingText) && !suppReadingsSet.has(readingText)) {
          allReadings.add(readingText);
          suppReadingsSet.add(readingText);
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: `• ${readingText}`,
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                }),
              ],
              spacing: { after: 80, line: LINE_SPACING },
            })
          );
        }
      });
    }

    // Module-specific readings - with de-duplication
    if (step6.moduleReadings && typeof step6.moduleReadings === 'object') {
      Object.entries(step6.moduleReadings).forEach(([moduleId, readings]: [string, any]) => {
        if (Array.isArray(readings) && readings.length > 0) {
          const moduleReadingsSet = new Set<string>();
          const uniqueModuleReadings: string[] = [];

          readings.forEach((reading: any) => {
            const readingText = getReadingText(reading);
            if (!allReadings.has(readingText) && !moduleReadingsSet.has(readingText)) {
              allReadings.add(readingText);
              moduleReadingsSet.add(readingText);
              uniqueModuleReadings.push(readingText);
            }
          });

          if (uniqueModuleReadings.length > 0) {
            contentChildren.push(
              this.createH2(`${moduleLabels.get(moduleId) || moduleId} — Readings`)
            );
            uniqueModuleReadings.forEach((readingText) => {
              contentChildren.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `• ${readingText}`,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                    }),
                  ],
                  spacing: { after: 80, line: LINE_SPACING },
                })
              );
            });
          }
        }
      });
    }
  }

  /**
   * Generate Step 7 (Assessment Package) section
   */
  /**
   * Render an assessment's student brief, marking guide and rubric as three separate
   * artefacts.
   *
   * They are deliberately distinct documents rather than one blended description: the
   * brief is what a learner reads and carries no answers, the marking guide is what a
   * marker reads and carries the indicative content, and the rubric is the banded criteria
   * a mark is justified against. Anything absent is skipped rather than rendered as an
   * empty heading.
   */
  private renderAssessmentArtefacts(assessment: any, contentChildren: any[]): void {
    const para = (text: string, opts: { bold?: boolean; indent?: boolean } = {}) =>
      new Paragraph({
        children: [
          new TextRun({
            text,
            size: FONT_SIZES.BODY,
            font: FONT_FAMILY,
            bold: opts.bold,
          }),
        ],
        spacing: { after: 60, line: LINE_SPACING },
        ...(opts.indent ? { indent: { left: 360 } } : {}),
      });

    // What a formative activity produces instead of a mark: the tutor's feedback, what the
    // group discusses, and what the learner checks their own work against. These are the
    // whole substance of an ungraded activity — generated but never rendered, the formative
    // section would have been a title and a heading saying it carries no marks.
    if (assessment.feedbackGuidance) {
      contentChildren.push(para('Feedback guidance (for the tutor)', { bold: true }));
      contentChildren.push(para(String(assessment.feedbackGuidance), { indent: true }));
    }
    if (Array.isArray(assessment.discussionPrompts) && assessment.discussionPrompts.length) {
      contentChildren.push(para('Discussion prompts', { bold: true }));
      for (const prompt of assessment.discussionPrompts) {
        contentChildren.push(para(`• ${prompt}`, { indent: true }));
      }
    }
    if (Array.isArray(assessment.selfCheckCriteria) && assessment.selfCheckCriteria.length) {
      contentChildren.push(para('Learner self-check', { bold: true }));
      for (const check of assessment.selfCheckCriteria) {
        contentChildren.push(para(`• ${check}`, { indent: true }));
      }
    }

    const brief = assessment.studentBrief;
    if (brief && typeof brief === 'object') {
      contentChildren.push(para('Student brief', { bold: true }));
      if (brief.context) contentChildren.push(para(`Context: ${brief.context}`, { indent: true }));
      if (brief.task) contentChildren.push(para(`Task: ${brief.task}`, { indent: true }));
      if (Array.isArray(brief.deliverables) && brief.deliverables.length) {
        contentChildren.push(
          para(`Deliverables: ${brief.deliverables.join('; ')}`, { indent: true })
        );
      }
      if (brief.conditions)
        contentChildren.push(para(`Conditions: ${brief.conditions}`, { indent: true }));
      if (brief.submissionFormat) {
        contentChildren.push(para(`Submission: ${brief.submissionFormat}`, { indent: true }));
      }
    }

    const guide = assessment.markingGuide;
    if (guide && typeof guide === 'object') {
      contentChildren.push(para('Marking guide', { bold: true }));
      for (const row of guide.markAllocation || []) {
        contentChildren.push(
          para(`${row.component || 'Component'} — ${row.marks ?? '?'} marks`, { indent: true })
        );
        if (row.indicativeContent) {
          contentChildren.push(
            para(`Indicative content: ${row.indicativeContent}`, { indent: true })
          );
        }
      }
      if (guide.markerNotes)
        contentChildren.push(para(`Marker notes: ${guide.markerNotes}`, { indent: true }));
    }

    const rubric = assessment.rubric;
    if (Array.isArray(rubric) && rubric.length) {
      contentChildren.push(para('Rubric', { bold: true }));
      for (const criterion of rubric) {
        contentChildren.push(
          para(`${criterion.criterion || 'Criterion'} (${criterion.maxMarks ?? '?'} marks)`, {
            bold: true,
            indent: true,
          })
        );
        for (const level of criterion.levels || []) {
          contentChildren.push(
            para(`${level.band || ''} (${level.markRange || ''}): ${level.descriptor || ''}`, {
              indent: true,
            })
          );
        }
      }
    }
  }

  private async generateStep7Section(
    step7: any,
    contentChildren: any[],
    step4?: any,
    step1Credits?: any,
    assessmentRules?: AssessmentRules
  ): Promise<void> {
    const moduleLabels = this.buildModuleLabels(step4);
    // The Bloom level of every outcome in the programme, so an assessment can be printed
    // against the level its outcomes actually demand rather than the level the model said it
    // had hit. Derived here as well as at generation so an already-generated document shows
    // the truth on its next export instead of needing a re-run.
    const mloBloom = new Map<string, string>();
    for (const module of (step4?.modules || []) as any[]) {
      for (const mlo of (module?.mlos || []) as any[]) {
        if (!mlo?.id) continue;
        mloBloom.set(String(mlo.id), statedBloom(mlo?.bloomLevel));
      }
    }
    const requiredLevels = (assessment: any): string[] => {
      const levels = (assessment?.alignedMLOs || assessment?.linkedMLOs || [])
        .map((id: any) => mloBloom.get(String(id)))
        .filter(Boolean) as string[];
      return [...new Set(levels)].sort((x, y) => bloomIndex(x) - bloomIndex(y));
    };

    // Formative activity and module summative live in the same stored array; they are told
    // apart by `purpose`. Records written before the distinction existed carry marks and a
    // rubric, which is what they are — module summatives filed under the wrong name.
    const allModuleAssessments = (step7?.formativeAssessments || []) as any[];
    const isFormativeActivity = (a: any): boolean =>
      a?.purpose === 'formative' || a?.graded === false;
    const formativeActivities = allModuleAssessments.filter(isFormativeActivity);
    const moduleSummatives = allModuleAssessments.filter((a) => !isFormativeActivity(a));

    // The stored value is an enum key ('mixed_format'), which is not what a validator should
    // be reading in a submitted document.
    const humaniseFormat = (v: unknown): string =>
      String(v ?? '')
        .replace(/[_-]+/g, ' ')
        .trim() || 'format not stated';

    // The programme's credit total is the STUDENT LOAD, taken from step1 — not the sum of
    // every module in step4. On a programme with elective tracks those differ and the sum is
    // the larger, wrong number: this one carries 46 modules totalling 276 credits, of which
    // any student takes 180. Printing 276 would misstate the award.
    const step4Modules: any[] = step4?.modules || [];
    const programmeCredits = Number(step1Credits?.credits) || 0;
    // "180 credits, delivered across 46 modules" reads as though a student takes all 46. They
    // do not: 46 modules totalling 276 credits are on offer and a student's pathway is 180 of
    // them. The reviewer asked for wording that does not imply the whole catalogue is taken.
    const creditSummary = programmeCredits
      ? `${programmeCredits}-credit student pathway selected from ${step4Modules.length} available programme modules`
      : step4Modules.length
        ? `selected from ${step4Modules.length} available programme modules`
        : '';

    // One renderer for both purposes. The graded apparatus — marks, weighting, the
    // marking guide and the rubric — is printed only where it exists, so an ungraded
    // activity no longer reports "Max Marks: N/A | Weighting: not set" as though
    // something had failed to generate.
    const renderModuleAssessments = async (list: any[], graded: boolean) => {
      for (const assessment of list) {
        contentChildren.push(
          this.createH3(`${assessment.title || 'Untitled Assessment'}`),
          new Paragraph({
            children: [
              new TextRun({
                text: [
                  `Module: ${moduleLabels.get(assessment.moduleId) || assessment.moduleId || 'N/A'}`,
                  `Type: ${assessment.assessmentType || 'N/A'}`,
                  ...(graded
                    ? [
                        `Max Marks: ${assessment.maxMarks ?? 'N/A'}`,
                        `Weighting: ${assessment.weighting != null ? `${assessment.weighting}% of the module mark` : 'not set'}`,
                      ]
                    : ['Ungraded — feedback only']),
                  `MLOs: ${(assessment.alignedMLOs || assessment.linkedMLOs || []).join(', ') || 'not mapped'}`,
                  `Outcome level required: ${requiredLevels(assessment).join(', ') || 'not mapped'}`,
                  // `statedBloom`, not the generation-time normaliser: that folds anything
                  // unrecognised to 'understand', so a question recording no level was being
                  // printed as reaching one. An absence must read as an absence.
                  `Tasks reach: ${
                    [
                      ...new Set<string>(
                        (assessment.questions || [])
                          .map((q: any) => statedBloom(q.bloomLevel))
                          .filter(Boolean) as string[]
                      ),
                    ]
                      .sort((x, y) => bloomIndex(x) - bloomIndex(y))
                      .join(', ') || 'not stated'
                  }`,
                ].join(' | '),
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
                italics: true,
                color: '4a5568',
              }),
            ],
            spacing: { after: 100, line: LINE_SPACING },
          })
        );

        if (assessment.description) {
          const formatted = await this.formatAsParagraphs(
            assessment.description,
            'Assessment Description'
          );
          if (formatted.paragraphs.length > 0) {
            contentChildren.push(...this.createFormattedParagraphs(formatted.paragraphs));
          }
        }

        if (assessment.instructions) {
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'Instructions:',
                  bold: true,
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                }),
              ],
              spacing: { before: 100, after: 50, line: LINE_SPACING },
            })
          );

          const formatted = await this.layoutText(
            assessment.instructions,
            'Assessment Instructions'
          );
          if (formatted.paragraphs.length > 0) {
            contentChildren.push(...this.createFormattedParagraphs(formatted.paragraphs));
          }
          if (formatted.bullets.length > 0) {
            contentChildren.push(
              ...this.createFormattedParagraphs(formatted.bullets, { isBullet: true })
            );
          }
        }

        this.renderAssessmentArtefacts(assessment, contentChildren);

        if (assessment.questions?.length) {
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'Questions:',
                  bold: true,
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                }),
              ],
              spacing: { before: 100, after: 50, line: LINE_SPACING },
            })
          );

          assessment.questions.forEach((q: any, idx: number) => {
            contentChildren.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: `${idx + 1}. ${q.questionText || q.text || ''}`,
                    size: FONT_SIZES.BODY,
                    font: FONT_FAMILY,
                    bold: true,
                  }),
                  ...(q.bloomLevel || q.points != null
                    ? [
                        new TextRun({
                          text: `  [${[
                            statedBloom(q.bloomLevel)
                              ? `Bloom: ${statedBloom(q.bloomLevel)}`
                              : null,
                            q.alignedMLO
                              ? `for ${q.alignedMLO}${
                                  mloBloom.get(String(q.alignedMLO))
                                    ? ` (${mloBloom.get(String(q.alignedMLO))})`
                                    : ''
                                }`
                              : null,
                            q.points != null
                              ? `${q.points} mark${q.points === 1 ? '' : 's'}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}]`,
                          size: FONT_SIZES.BODY,
                          font: FONT_FAMILY,
                          italics: true,
                          color: '4a5568',
                        }),
                      ]
                    : []),
                ],
                spacing: { before: 80, after: 40, line: LINE_SPACING },
              })
            );

            if (q.questionType === 'mcq' && q.options?.length) {
              q.options.forEach((option: string, optIdx: number) => {
                const letter = String.fromCharCode(65 + optIdx);
                const isCorrect =
                  q.correctOptionIndex === optIdx ||
                  q.correctAnswer === optIdx ||
                  (typeof q.correctAnswer === 'string' && q.correctAnswer === option);
                contentChildren.push(
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: `    ${letter}. ${option}${isCorrect ? ' ✓' : ''}`,
                        size: FONT_SIZES.BODY,
                        font: FONT_FAMILY,
                        bold: isCorrect,
                      }),
                    ],
                    spacing: { after: 30, line: LINE_SPACING },
                  })
                );
              });
            }

            if (q.rationale) {
              contentChildren.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `Rationale: ${q.rationale}`,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                      italics: true,
                      color: '4a5568',
                    }),
                  ],
                  spacing: { after: 60, line: LINE_SPACING },
                })
              );
            }
          });
        }

        contentChildren.push(
          new Paragraph({
            children: [],
            spacing: { after: 300 },
          })
        );
      }
    };

    if (
      !step7?.formativeAssessments?.length &&
      !step7?.summativeAssessments?.length &&
      !step7?.sampleQuestions
    ) {
      return;
    }

    contentChildren.push(
      new Paragraph({ children: [new PageBreak()] }),
      this.createH1(SECTION_HEADINGS[7])
    );

    contentChildren.push(...this.createAssessmentRulesBlock(assessmentRules));

    // Assessment Strategy Summary
    const userPrefs = step7.userPreferences || {};
    contentChildren.push(
      this.createH2('7.1 Assessment Strategy'),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              this.createTableCell('Parameter', { bold: true, shading: 'e2e8f0' }),
              this.createTableCell('Value', { bold: true, shading: 'e2e8f0' }),
            ],
          }),
          new TableRow({
            children: [
              this.createTableCell('Assessment Structure'),
              this.createTableCell(
                String(userPrefs.assessmentStructure || 'Both formative and summative')
              ),
            ],
          }),
          new TableRow({
            children: [
              this.createTableCell('Assessment Balance'),
              this.createTableCell(String(userPrefs.assessmentBalance || 'Blended mix')),
            ],
          }),
          // The grading model, in the reviewer's own terms. A previous version presented
          // the configured 30/70 as "module assessments carry 30% of the programme mark,
          // the final carries 70%", and she rejected that reading outright: each
          // credit-bearing module has its own grade, and the programme result is built from
          // the module results — not from a pool a single final assessment mostly owns.
          new TableRow({
            children: [
              this.createTableCell('Grading model'),
              this.createTableCell(
                moduleSummatives.length === 0
                  ? 'All activity in this programme is ungraded formative: no module grade is produced.'
                  : 'Each module is graded independently. Formative activities are ungraded; the module summative assessment carries the module grade.'
              ),
            ],
          }),
          new TableRow({
            children: [
              this.createTableCell('Programme result'),
              this.createTableCell(
                moduleSummatives.length === 0
                  ? step7.summativeAssessments?.length
                    ? 'Carried entirely by the programme-level assessment below.'
                    : 'No graded assessment is defined for this programme.'
                  : `Built from the module results, weighted by credit${creditSummary ? ` — ${creditSummary}` : ''}.`
              ),
            ],
          }),
          new TableRow({
            children: [
              this.createTableCell('Formative activities'),
              this.createTableCell(
                `${formativeActivities.length} — ungraded, used during learning to give feedback (no marks, no weighting)`
              ),
            ],
          }),
          new TableRow({
            children: [
              this.createTableCell('Module summative assessments'),
              this.createTableCell(String(moduleSummatives.length)),
            ],
          }),
          new TableRow({
            children: [
              this.createTableCell('Programme-level assessment'),
              this.createTableCell(
                step7.summativeAssessments?.length
                  ? `${step7.summativeAssessments.length} (${humaniseFormat(step7.summativeAssessments[0]?.format)}) — applies only where the university requires an overall assessment in addition to the module grades`
                  : 'None'
              ),
            ],
          }),
        ],
      }),
      new Paragraph({ children: [], spacing: { after: 200 } })
    );

    // Formative activity: ungraded, dialogue-based, used during learning.
    // The heading is printed even when there are none, so the section numbering means the
    // same thing in every document and a reader is told why the section is empty rather
    // than left to wonder what happened to 7.2.
    if (!formativeActivities.length && moduleSummatives.length) {
      contentChildren.push(this.createH2('7.2 Formative Activities (ungraded)'));
      contentChildren.push(
        new Paragraph({
          children: [
            new TextRun({
              text: 'None yet. This programme\u2019s assessments were generated before formative activity was separated from graded assessment, so every item below is graded and appears under 7.3. Regenerate Step 7 to produce the ungraded, dialogue-based activities that accompany each module.',
              size: FONT_SIZES.BODY,
              font: FONT_FAMILY,
              italics: true,
            }),
          ],
          spacing: { after: 200 },
        })
      );
    }

    if (formativeActivities.length) {
      contentChildren.push(this.createH2('7.2 Formative Activities (ungraded)'));
      contentChildren.push(
        new Paragraph({
          children: [
            new TextRun({
              text: 'Used during the learning process to give feedback on learning-in-process. Dialogue-based and ungraded: these carry no marks and no weighting, and are not part of the final grade.',
              size: FONT_SIZES.BODY,
              font: FONT_FAMILY,
              italics: true,
            }),
          ],
          spacing: { after: 160 },
        })
      );

      await renderModuleAssessments(formativeActivities, false);
    }

    // Module summatives: graded, at the end of the module, evidencing its outcomes.
    if (moduleSummatives.length) {
      contentChildren.push(this.createH2('7.3 Module Summative Assessments (graded)'));
      contentChildren.push(
        new Paragraph({
          children: [
            new TextRun({
              text: 'Used at the end of each module to evaluate achievement against its learning outcomes and assessment criteria. Graded: each carries a mark total, a marking guide and a banded rubric. Weightings below are each assessment\u2019s share of its own module\u2019s mark.',
              size: FONT_SIZES.BODY,
              font: FONT_FAMILY,
              italics: true,
            }),
          ],
          spacing: { after: 160 },
        })
      );
      await renderModuleAssessments(moduleSummatives, true);
    }

    // Course-level summative.
    if (step7.summativeAssessments?.length) {
      contentChildren.push(this.createH2('7.4 Final Summative Assessment (graded)'));
      contentChildren.push(
        new Paragraph({
          children: [
            new TextRun({
              text: 'Used at the end of the programme to evaluate achievement against the programme learning outcomes, where the university requires an overall assessment in addition to the module grades. Each module retains its own grade.',
              size: FONT_SIZES.BODY,
              font: FONT_FAMILY,
              italics: true,
            }),
          ],
          spacing: { after: 160 },
        })
      );

      for (const assessment of step7.summativeAssessments) {
        contentChildren.push(
          this.createH3(`${assessment.title || 'Untitled Assessment'}`),
          new Paragraph({
            children: [
              new TextRun({
                text: `Scope: ${assessment.scope || 'N/A'} | Format: ${assessment.format || 'N/A'}`,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
                italics: true,
                color: '4a5568',
              }),
            ],
            spacing: { after: 100, line: LINE_SPACING },
          })
        );

        // Description
        if (assessment.description) {
          const formatted = await this.formatAsParagraphs(
            assessment.description,
            'Summative Assessment Description'
          );
          if (formatted.paragraphs.length > 0) {
            contentChildren.push(...this.createFormattedParagraphs(formatted.paragraphs));
          }
        }

        // Components (if any)
        if (assessment.components?.length) {
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'Components:',
                  bold: true,
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                }),
              ],
              spacing: { before: 100, after: 50, line: LINE_SPACING },
            })
          );

          assessment.components.forEach((comp: any) => {
            contentChildren.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: `• ${comp.name || comp.componentType || 'Component'} - ${comp.weight || 0}% (${comp.description || ''})`,
                    size: FONT_SIZES.BODY,
                    font: FONT_FAMILY,
                  }),
                ],
                spacing: { after: 40, line: LINE_SPACING },
              })
            );
          });
        }

        // Spacing between assessments
        contentChildren.push(
          new Paragraph({
            children: [],
            spacing: { after: 300 },
          })
        );
      }
    }
  }

  /**
   * Generate Step 8 (Case Studies) section
   */
  private async generateStep8Section(
    step8: any,
    contentChildren: any[],
    step4?: any
  ): Promise<void> {
    if (!step8?.caseStudies?.length) return;

    contentChildren.push(
      new Paragraph({ children: [new PageBreak()] }),
      this.createH1(SECTION_HEADINGS[8])
    );

    // Grouped under a module heading, the way Step 7 already does it.
    //
    // The section ran straight from one company's cases into the next with nothing naming
    // the module, so the reviewer could only infer where a module's pair ended — which is how
    // she noticed one module had a single case: the document simply moved on. Step 7 prints
    // "Module: M38: Employee Experience & Performance Management" and is auditable; this was
    // not.
    const moduleLabels = this.buildModuleLabels(step4);
    const order: string[] = [];
    const grouped = new Map<string, any[]>();
    for (const cs of step8.caseStudies) {
      const key = String(cs.moduleId || 'unassigned');
      if (!grouped.has(key)) {
        grouped.set(key, []);
        order.push(key);
      }
      grouped.get(key)!.push(cs);
    }

    for (const moduleId of order) {
      const cases = grouped.get(moduleId) || [];
      contentChildren.push(
        this.createH2(`Module: ${moduleLabels.get(moduleId) || moduleId}`),
        new Paragraph({
          children: [
            new TextRun({
              text:
                cases.length === 1
                  ? '1 case study — this module is short of the usual pair.'
                  : `${cases.length} case studies: ${cases.map((c: any) => c.caseType || 'case').join(', ')}`,
              size: FONT_SIZES.BODY,
              font: FONT_FAMILY,
              italics: true,
              color: cases.length === 1 ? 'b45309' : '4a5568',
            }),
          ],
          spacing: { after: 120 },
        })
      );

      for (const caseStudy of cases) {
        contentChildren.push(this.createH3(caseStudy.title || 'Untitled Case Study'));

        if (caseStudy.scenario || caseStudy.description) {
          const formatted = await this.formatAsParagraphs(
            caseStudy.scenario || caseStudy.description,
            'Case Study Scenario'
          );
          if (formatted.paragraphs.length > 0) {
            contentChildren.push(...this.createFormattedParagraphs(formatted.paragraphs));
          }
        }

        // Learning objectives
        if (caseStudy.learningObjectives?.length) {
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'Learning Objectives:',
                  bold: true,
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                }),
              ],
              spacing: { before: 100, after: 50, line: LINE_SPACING },
            })
          );
          contentChildren.push(
            ...this.createFormattedParagraphs(caseStudy.learningObjectives, { isBullet: true })
          );
        }

        // Questions/prompts
        if (caseStudy.questions?.length || caseStudy.prompts?.length) {
          const questions = caseStudy.questions || caseStudy.prompts;
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'Discussion Questions:',
                  bold: true,
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                }),
              ],
              spacing: { before: 100, after: 50, line: LINE_SPACING },
            })
          );
          contentChildren.push(...this.createFormattedParagraphs(questions, { isNumbered: true }));
        }

        contentChildren.push(
          new Paragraph({
            children: [],
            spacing: { after: 300 },
          })
        );
      }
    }
  }

  /**
   * Generate Step 9 (Glossary) section
   */
  private async generateStep9Section(step9: any, contentChildren: any[]): Promise<void> {
    const terms = step9?.terms || step9?.glossaryTerms || [];
    if (!terms.length) return;

    contentChildren.push(
      new Paragraph({ children: [new PageBreak()] }),
      this.createH1(SECTION_HEADINGS[9])
    );

    // Sort alphabetically
    const sortedTerms = [...terms].sort((a: any, b: any) => {
      const termA = (a.term || a.title || '').toLowerCase();
      const termB = (b.term || b.title || '').toLowerCase();
      return termA.localeCompare(termB);
    });

    for (const term of sortedTerms) {
      contentChildren.push(
        new Paragraph({
          children: [
            new TextRun({
              text: term.term || term.title || 'Term',
              bold: true,
              size: FONT_SIZES.BODY,
              font: FONT_FAMILY,
            }),
          ],
          spacing: { before: 100, after: 40, line: LINE_SPACING },
        })
      );

      if (term.definition || term.description) {
        const formatted = await this.formatAsParagraphs(
          term.definition || term.description,
          'Glossary Term Definition'
        );
        if (formatted.paragraphs.length > 0) {
          contentChildren.push(...this.createFormattedParagraphs(formatted.paragraphs));
        }
      }
    }
  }

  /**
   * Generate Step 11 (PowerPoint Decks) section
   */
  private async generateStep11Section(step11: any, contentChildren: any[]): Promise<void> {
    if (!step11) return;

    // Counted from the decks stored. This used to state that decks had been generated for
    // every lesson whatever existed, and to fall back to the lesson count when a module had
    // none; the inventory also read `step11.modules`, which is not where decks are stored.
    const deckModules: any[] = step11.modulePPTDecks || step11.modules || [];
    const totalDecks = deckModules.reduce(
      (n: number, m: any) => n + (Array.isArray(m?.pptDecks) ? m.pptDecks.length : 0),
      0
    );
    contentChildren.push(
      new Paragraph({ children: [new PageBreak()] }),
      this.createH1(SECTION_HEADINGS[11]),
      new Paragraph({
        children: [
          new TextRun({
            text:
              totalDecks > 0
                ? `${totalDecks} PowerPoint deck(s) have been generated across ${deckModules.length} module(s). They are a separate download in ZIP format from the Final Review page.`
                : 'No PowerPoint decks have been generated.',
            font: FONT_FAMILY,
            size: FONT_SIZES.BODY,
            italics: true,
          }),
        ],
        spacing: { line: LINE_SPACING, ...PARA_SPACING },
      })
    );

    if (deckModules.length) {
      for (const mod of deckModules) {
        contentChildren.push(
          this.createH3(`${mod.moduleCode || ''} — ${mod.moduleTitle || mod.moduleName || ''}`),
          new Paragraph({
            children: [
              new TextRun({
                text: `${Array.isArray(mod.pptDecks) ? mod.pptDecks.length : 0} PowerPoint deck(s) generated`,
                font: FONT_FAMILY,
                size: FONT_SIZES.BODY,
              }),
            ],
            spacing: { line: LINE_SPACING, ...PARA_SPACING },
          })
        );
      }
    }
  }

  /**
   * Order module-keyed entries (lesson plans / assignment packs) by their
   * position in Step 4. These arrays are stored in GENERATION order, so a module
   * generated later (e.g. a re-generated MOD103) would otherwise render after
   * MOD108. Matches by moduleId first, then module code; unmatched entries keep
   * their relative order at the end. Returns a new array (does not mutate input).
   */
  private orderModulesByStep4(items: any[], step4?: any): any[] {
    if (!Array.isArray(items) || items.length < 2 || !step4?.modules?.length) {
      return Array.isArray(items) ? items : [];
    }
    const orderOf = new Map<string, number>();
    step4.modules.forEach((m: any, i: number) => {
      if (m?.id) orderOf.set(`id:${m.id}`, i);
      const c = m?.code || m?.moduleCode;
      if (c) orderOf.set(`code:${c}`, i);
    });
    const rank = (p: any): number => {
      const byId = p?.moduleId != null ? orderOf.get(`id:${p.moduleId}`) : undefined;
      if (byId !== undefined) return byId;
      const byCode = p?.moduleCode != null ? orderOf.get(`code:${p.moduleCode}`) : undefined;
      return byCode !== undefined ? byCode : Number.MAX_SAFE_INTEGER;
    };
    return items
      .map((p, i) => ({ p, r: rank(p), i }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .map((x) => x.p);
  }

  /**
   * Generate Step 10 (Lesson Plans) section
   */
  private async generateStep10Section(
    step10: any,
    contentChildren: any[],
    step4?: any,
    // Step 3 carries the programme outcome wording and Step 2 the knowledge, skills and
    // competencies. Without them the document can only print codes, which is what made it
    // unusable on its own.
    step3?: any,
    step2?: any,
    // Step 8 carries the case study titles the lesson materials reference by id.
    step8?: any,
    // Step 11 holds the decks that were actually generated. Every lesson carries a
    // pptDeckRef from the moment it is planned, so the reference alone proves nothing.
    step11?: any,
    // A per-module document (the archive's files and `?module=N`) holds one module's plan
    // beside the programme's whole module list, so its checks are the module's own.
    // `outline` lists each module's lessons instead of writing them out: the whole-programme
    // document does this when the lessons are too many to build (FULL_DOCUMENT_LESSON_LIMIT).
    options?: { moduleScoped?: boolean; outline?: boolean }
  ): Promise<void> {
    if (!step10) return;
    const moduleScoped = !!options?.moduleScoped;
    const generatedDeckIds = new Set<string>();
    for (const mod of (step11 as any)?.modulePPTDecks || []) {
      for (const deck of mod?.pptDecks || []) {
        if (deck?.deckId) generatedDeckIds.add(String(deck.deckId));
        if (deck?.lessonId) generatedDeckIds.add(String(deck.lessonId));
      }
    }

    // Index step4 modules by id and normalised title so each lesson-plan
    // module can pull its independent activities / independent hours / MLOs.
    const step4ById = new Map<string, any>();
    const step4ByTitle = new Map<string, any>();
    (step4?.modules || []).forEach((m: any) => {
      if (m.id) step4ById.set(String(m.id), m);
      if (m.title) step4ByTitle.set(String(m.title).toLowerCase().replace(/\s+/g, ' ').trim(), m);
    });
    const findStep4Module = (mp: any): any =>
      (mp.moduleId && step4ById.get(String(mp.moduleId))) ||
      step4ByTitle.get(
        String(mp.moduleTitle || mp.title || '')
          .toLowerCase()
          .replace(/\s+/g, ' ')
          .trim()
      );

    /**
     * Full wording for every outcome code the lesson plans cite.
     *
     * The reviewer read this document on its own and could not use it: "the M06 lesson plan
     * refers to codes such as M06-LO1, PLO5 and KSCs, but it does not provide the full wording
     * or clearly explain these abbreviations. I must refer to Step 4 separately to understand
     * what each module learning outcome means." A lesson plan is what a lecturer teaches from,
     * so it has to stand on its own.
     *
     * Every statement already exists: module outcomes in Step 4, programme outcomes in Step 3,
     * and the knowledge, skills and competencies in Step 2. None of them was ever rendered.
     */
    const ploText = new Map<string, string>();
    for (const plo of (step3 as any)?.outcomes || []) {
      const key = String(plo.code || plo.id || '').trim();
      if (key && plo.statement) ploText.set(key, String(plo.statement));
    }

    const kscText = new Map<string, string>();
    // Knowledge, skills and competencies, in that order. `attitudeItems` is deliberately not
    // read: it is a mirror of competencyItems and overwrites edited entries.
    for (const group of ['knowledgeItems', 'skillItems', 'competencyItems'] as const) {
      for (const item of ((step2 as any)?.[group] || []) as any[]) {
        const key = String(item.id || item.code || '').trim();
        if (key && item.statement) kscText.set(key, String(item.statement));
      }
    }

    /** Case study titles, so a lesson can name its case instead of citing a slug. */
    const caseStudyTitles = new Map<string, string>();
    for (const cs of (step8 as any)?.caseStudies || []) {
      const key = String(cs.id || '').trim();
      if (key && cs.title) caseStudyTitles.set(key, String(cs.title));
    }

    /** "PLO5 — Evaluate…", or just the code when no wording is on file. */
    const describe = (code: string, table: Map<string, string>): string => {
      const key = String(code || '').trim();
      const full = table.get(key);
      return full ? `${key} — ${full}` : key;
    };

    contentChildren.push(
      new Paragraph({ children: [new PageBreak()] }),
      this.createH1(SECTION_HEADINGS[10])
    );

    // Counts computed LIVE from the lesson plans actually present (the array
    // is filtered to one module for per-module exports). step10.summary is
    // written once at generation time and goes stale after modules are
    // regenerated — that caused the screen/doc lesson-count mismatch and made
    // per-module files repeat whole-programme totals.
    const plans: any[] = this.orderModulesByStep4(
      Array.isArray(step10.moduleLessonPlans) ? step10.moduleLessonPlans : [],
      step4
    );
    const allLessons: any[] = plans.flatMap((p: any) =>
      Array.isArray(p.lessons) ? p.lessons : []
    );
    const liveLessonCount =
      allLessons.length || plans.reduce((s: number, p: any) => s + (p.totalLessons || 0), 0);
    const liveContactHours =
      Math.round(plans.reduce((s: number, p: any) => s + (p.totalContactHours || 0), 0) * 100) /
      100;
    const liveIndependentHours = plans.reduce((s: number, p: any) => {
      const m = findStep4Module(p);
      return s + (m?.selfStudyHours ?? m?.independentHours ?? 0);
    }, 0);
    const liveCaseStudies = allLessons.filter((l: any) => l.caseStudyActivity).length;
    const liveFormative = allLessons.reduce(
      (s: number, l: any) => s + (Array.isArray(l.formativeChecks) ? l.formativeChecks.length : 0),
      0
    );
    const liveAvgDuration =
      liveLessonCount > 0 ? Math.round((liveContactHours * 60) / liveLessonCount) : 0;

    // Validation Summary, computed from the lessons in this document rather than read from
    // step10.validation. Workflows approved before 2026-09-30 carry six constant `true` flags
    // written by the approve route, and printing those is how the Logistics export reported
    // case studies as integrated above a count of zero.
    const liveValidation = validationFromPlans(
      moduleScoped ? modulesInDocument(step4?.modules || [], plans) : step4?.modules || [],
      plans,
      step10.plannedLessonCounts
    );
    const passFail = (ok: boolean) => (ok ? '✓ Pass' : '✗ Fail');
    if (plans.length) {
      contentChildren.push(
        this.createH2(
          moduleScoped ? '10.1 Validation Summary (this module)' : '10.1 Validation Summary'
        )
      );

      const validationRows = [
        new TableRow({
          children: [
            this.createTableCell('Validation Check', { bold: true, shading: 'e2e8f0' }),
            this.createTableCell('Status', { bold: true, shading: 'e2e8f0' }),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell(
              moduleScoped
                ? 'Module Has Its Full Set of Lesson Plans'
                : 'All Modules Have Lesson Plans'
            ),
            this.createTableCell(passFail(liveValidation.allModulesHaveLessonPlans)),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('All Lesson Durations Valid (60-180 min)'),
            this.createTableCell(passFail(liveValidation.allLessonDurationsValid)),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('Total Hours Match Module Contact Hours'),
            this.createTableCell(passFail(liveValidation.totalHoursMatch)),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('All Module Learning Outcomes Covered'),
            this.createTableCell(passFail(liveValidation.allMLOsCovered)),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('Case Studies Integrated'),
            // Recorded at Step 8 approval when the programme needs no case studies.
            this.createTableCell(
              (step8 as any)?.notRequired
                ? '— Not required'
                : passFail(liveValidation.caseStudiesIntegrated)
            ),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('Assessments Integrated'),
            this.createTableCell(passFail(liveValidation.assessmentsIntegrated)),
          ],
        }),
      ];

      contentChildren.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: validationRows,
        }),
        new Paragraph({ children: [], spacing: { after: 300 } })
      );
    }

    // Summary Statistics — computed live (see note above) so the figures
    // always match the lessons actually in this document.
    if (plans.length) {
      contentChildren.push(this.createH2('10.2 Summary Statistics'));

      const summaryRows = [
        new TableRow({
          children: [
            this.createTableCell('Metric', { bold: true, shading: 'e2e8f0' }),
            this.createTableCell('Value', { bold: true, shading: 'e2e8f0' }),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('Total Lessons'),
            this.createTableCell(String(liveLessonCount)),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('Total Contact Hours'),
            this.createTableCell(String(liveContactHours)),
          ],
        }),
        ...(liveIndependentHours > 0
          ? [
              new TableRow({
                children: [
                  this.createTableCell('Total Independent Hours'),
                  this.createTableCell(String(liveIndependentHours)),
                ],
              }),
            ]
          : []),
        new TableRow({
          children: [
            this.createTableCell('Average Lesson Duration (minutes)'),
            this.createTableCell(String(liveAvgDuration)),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('Case Studies Included'),
            this.createTableCell(String(liveCaseStudies)),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('Formative Checks Included'),
            this.createTableCell(String(liveFormative)),
          ],
        }),
      ];

      contentChildren.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: summaryRows,
        }),
        new Paragraph({ children: [], spacing: { after: 300 } })
      );
    }

    // Module Lesson Plans — rendered in Step 4 module order (see `plans` above).
    if (plans.length) {
      contentChildren.push(this.createH2('10.3 Module Lesson Plans'));
      if (options?.outline) {
        contentChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text:
                  `This programme has ${liveLessonCount} lessons across ${plans.length} modules, ` +
                  'too many for the server to build into one document. The full lesson plans ' +
                  'are the Step 10 (Lesson Plans) download: one Word document per module. ' +
                  "Each module's lessons are listed below.",
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
                italics: true,
              }),
            ],
            spacing: { after: 150, line: LINE_SPACING },
          })
        );
      }

      for (let modIdx = 0; modIdx < plans.length; modIdx++) {
        const modulePlan = plans[modIdx];
        const modCode = modulePlan.moduleCode || modulePlan.code || `M${modIdx + 1}`;
        const s4mod = findStep4Module(modulePlan);
        const independentHours = s4mod?.selfStudyHours ?? s4mod?.independentHours;
        const lessonCount = modulePlan.lessons?.length ?? modulePlan.totalLessons ?? 0;
        // Module header — now also surfaces independent hours.
        contentChildren.push(
          this.createH3(
            `${modCode}: ${modulePlan.moduleTitle || modulePlan.title || 'Untitled Module'}`
          ),
          new Paragraph({
            children: [
              new TextRun({
                text:
                  `Total Contact Hours: ${modulePlan.totalContactHours || 0}` +
                  (independentHours !== undefined
                    ? ` | Total Independent Hours: ${independentHours}`
                    : '') +
                  ` | Total Lessons: ${lessonCount}`,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
                italics: true,
                color: '4a5568',
              }),
            ],
            spacing: { after: 150, line: LINE_SPACING },
          })
        );

        // Module description — carried from Step 4 (modulePlan.moduleDescription
        // is populated at generation; fall back to the live step4 module).
        const moduleDescription = modulePlan.moduleDescription || s4mod?.description;
        if (moduleDescription) {
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'Module Description: ',
                  bold: true,
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                }),
                new TextRun({
                  text: String(moduleDescription),
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                }),
              ],
              spacing: { after: 150, line: LINE_SPACING },
            })
          );
        }

        /**
         * A faculty delivery note: a module-level instruction from the reviewer that is not part
         * of the syllabus itself — typically how to contextualise a framework for the country of
         * delivery, where the formal curriculum is anchored elsewhere.
         *
         * Read live from Step 4 so it can be added or amended without regenerating any lesson,
         * and labelled separately from the Module Description so a lecturer does not read it as
         * part of the module's scope.
         */
        const deliveryNote =
          (modulePlan as { deliveryNote?: string }).deliveryNote ||
          (s4mod as { deliveryNote?: string } | undefined)?.deliveryNote;
        if (deliveryNote) {
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'Delivery Note (for faculty): ',
                  bold: true,
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                }),
                new TextRun({
                  text: String(deliveryNote),
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                  italics: true,
                }),
              ],
              spacing: { after: 150, line: LINE_SPACING },
            })
          );
        }

        /**
         * The module's approved learning outcomes, in full, before any lesson.
         *
         * This is the table the rest of the module refers back to, so a lecturer never has to
         * open Step 4 to find out what "M06-LO1" means. It is titled as the APPROVED module
         * outcomes to separate it from the per-lesson objectives further down, which are a
         * different thing and were previously easy to confuse.
         */
        if (s4mod?.mlos?.length) {
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'Approved Module Learning Outcomes',
                  bold: true,
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                }),
              ],
              spacing: { before: 120, after: 40, line: LINE_SPACING },
            }),
            new Paragraph({
              children: [
                new TextRun({
                  text:
                    'On completion of this module a learner will be able to do the following. ' +
                    'Every lesson in this module is mapped to one or more of these outcomes.',
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                  italics: true,
                  color: '4a5568',
                }),
              ],
              spacing: { after: 60, line: LINE_SPACING },
            })
          );
          const mloRows = [
            new TableRow({
              children: [
                this.createTableCell('Reference', { bold: true, shading: 'e2e8f0', width: 14 }),
                this.createTableCell('Module Learning Outcome', {
                  bold: true,
                  shading: 'e2e8f0',
                  width: 72,
                }),
                this.createTableCell('Cognitive level', {
                  bold: true,
                  shading: 'e2e8f0',
                  width: 14,
                }),
              ],
            }),
          ];
          s4mod.mlos.forEach((mlo: any) => {
            mloRows.push(
              new TableRow({
                children: [
                  this.createTableCell(String(mlo.code || mlo.id || '-')),
                  this.createTableCell(String(mlo.statement || '-')),
                  this.createTableCell(String(mlo.bloomLevel || '-')),
                ],
              })
            );
          });
          contentChildren.push(
            new Table({ rows: mloRows, width: { size: 100, type: WidthType.PERCENTAGE } }),
            new Paragraph({ children: [], spacing: { after: 120 } })
          );
        }

        // Module Alignment Map (MLO → Linked PLOs → Linked KSCs), from step4.
        if (s4mod?.mlos?.length) {
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'Module Alignment Map:',
                  bold: true,
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                }),
              ],
              spacing: { before: 60, after: 50, line: LINE_SPACING },
            })
          );
          const alignRows = [
            new TableRow({
              children: [
                this.createTableCell('Module Learning Outcome', {
                  bold: true,
                  shading: 'e2e8f0',
                  width: 14,
                }),
                this.createTableCell('Programme Learning Outcomes it serves', {
                  bold: true,
                  shading: 'e2e8f0',
                  width: 43,
                }),
                this.createTableCell('Knowledge, Skills and Competencies it develops', {
                  bold: true,
                  shading: 'e2e8f0',
                  width: 43,
                }),
              ],
            }),
          ];
          s4mod.mlos.forEach((mlo: any) => {
            // Each code is printed with its own statement. A bare "PLO8 | S8, K5" told a
            // lecturer nothing without two other documents open.
            const plos = (Array.isArray(mlo.linkedPLOs) ? mlo.linkedPLOs : [])
              .map((code: string) => describe(code, ploText))
              .join('\n');
            const kscSource = Array.isArray(mlo.competencyLinks)
              ? mlo.competencyLinks
              : Array.isArray(mlo.linkedKSCs)
                ? mlo.linkedKSCs
                : [];
            const kscs = kscSource.map((code: string) => describe(code, kscText)).join('\n');
            alignRows.push(
              new TableRow({
                children: [
                  this.createTableCell(mlo.code || mlo.id || '-'),
                  this.createTableCell(plos || '-'),
                  this.createTableCell(kscs || '-'),
                ],
              })
            );
          });
          contentChildren.push(
            new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: alignRows }),
            new Paragraph({ children: [], spacing: { after: 150 } })
          );
        }

        // Lessons for this module: listed, when the document is an outline, else written out.
        if (options?.outline && modulePlan.lessons?.length) {
          for (const lesson of modulePlan.lessons) {
            contentChildren.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text:
                      `Lesson ${lesson.lessonNumber}: ${lesson.lessonTitle || 'Untitled Lesson'}` +
                      (lesson.duration ? ` (${lesson.duration} minutes)` : ''),
                    size: FONT_SIZES.BODY,
                    font: FONT_FAMILY,
                  }),
                ],
                spacing: { after: 60, line: LINE_SPACING },
              })
            );
          }
        } else if (modulePlan.lessons?.length) {
          for (const lesson of modulePlan.lessons) {
            // Lesson title and metadata
            contentChildren.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: `Lesson ${lesson.lessonNumber}: ${lesson.lessonTitle || 'Untitled Lesson'}`,
                    bold: true,
                    size: FONT_SIZES.BODY,
                    font: FONT_FAMILY,
                  }),
                ],
                spacing: { before: 150, after: 80, line: LINE_SPACING },
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: `Duration: ${lesson.duration} minutes | Bloom Level: ${lesson.bloomLevel || 'N/A'}`,
                    size: FONT_SIZES.BODY,
                    font: FONT_FAMILY,
                    italics: true,
                    color: '4a5568',
                  }),
                ],
                spacing: { after: 80, line: LINE_SPACING },
              })
            );

            // Linked MLOs, PLOs and KSCs
            if (
              lesson.linkedMLOs?.length ||
              lesson.linkedPLOs?.length ||
              lesson.linkedKSCs?.length
            ) {
              // Spelled out, and the module outcome carries its full statement. The reviewer
              // could not tell from "MLOs: M06-LO1 | PLOs: PLO5" what the lesson was for.
              const mloLine = lesson.linkedMLOs?.length
                ? 'Module Learning Outcome(s) addressed: ' +
                  lesson.linkedMLOs
                    .map((code: string) => {
                      const mlo = (s4mod?.mlos || []).find(
                        (m: any) => String(m.code || m.id) === String(code)
                      );
                      return mlo?.statement ? `${code} — ${mlo.statement}` : String(code);
                    })
                    .join('\n')
                : '';
              const ploLine = lesson.linkedPLOs?.length
                ? 'Programme Learning Outcome(s): ' +
                  lesson.linkedPLOs.map((code: string) => describe(code, ploText)).join('\n')
                : '';
              const kscLine = lesson.linkedKSCs?.length
                ? 'Knowledge, Skills and Competencies: ' +
                  lesson.linkedKSCs.map((code: string) => describe(code, kscText)).join('\n')
                : '';
              const alignmentText = [mloLine, ploLine, kscLine].filter(Boolean).join('\n');

              contentChildren.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      text: alignmentText,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                      italics: true,
                    }),
                  ],
                  spacing: { after: 100, line: LINE_SPACING },
                })
              );
            }

            // Learning Objectives
            if (lesson.objectives?.length) {
              contentChildren.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      // Named in full so it cannot be mistaken for the approved module
                      // outcomes tabled at the head of the module.
                      text: 'Lesson Learning Objectives (for this lesson only):',
                      bold: true,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                    }),
                  ],
                  spacing: { before: 80, after: 50, line: LINE_SPACING },
                })
              );
              contentChildren.push(
                ...this.createFormattedParagraphs(lesson.objectives, { isBullet: true })
              );
            }

            // Topic Coverage / Practical Skill Coverage — what to teach.
            const tc = lesson.topicCoverage;
            if (tc && (tc.exactTopic || tc.subtopics?.length || tc.practicalActivity)) {
              contentChildren.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      text: 'Topic Coverage / Practical Skill Coverage:',
                      bold: true,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                    }),
                  ],
                  spacing: { before: 100, after: 50, line: LINE_SPACING },
                })
              );
              const labelled = (label: string, value: string) =>
                new Paragraph({
                  spacing: { after: 30, line: LINE_SPACING },
                  children: [
                    new TextRun({
                      text: `${label} `,
                      bold: true,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                    }),
                    new TextRun({ text: value, size: FONT_SIZES.BODY, font: FONT_FAMILY }),
                  ],
                });
              if (tc.exactTopic)
                contentChildren.push(labelled('Exact Topic to Teach:', tc.exactTopic));
              if (tc.subtopics?.length)
                contentChildren.push(
                  labelled('Specific Subtopics / Skill List:', tc.subtopics.join('; '))
                );
              if (tc.practicalActivity)
                contentChildren.push(
                  labelled('Practical / AI / Case Activity:', tc.practicalActivity)
                );
              if (tc.studentEvidence)
                contentChildren.push(labelled('Student Evidence:', tc.studentEvidence));
            }

            // Activity Sequence
            if (lesson.activities?.length) {
              contentChildren.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      text: 'Activity Sequence:',
                      bold: true,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                    }),
                  ],
                  spacing: { before: 100, after: 50, line: LINE_SPACING },
                })
              );

              const activityRows = [
                new TableRow({
                  children: [
                    this.createTableCell('#', { bold: true, shading: 'e2e8f0', width: 5 }),
                    this.createTableCell('Activity', { bold: true, shading: 'e2e8f0', width: 30 }),
                    this.createTableCell('Type', { bold: true, shading: 'e2e8f0', width: 15 }),
                    this.createTableCell('Duration', {
                      bold: true,
                      shading: 'e2e8f0',
                      width: 10,
                    }),
                    this.createTableCell('Description', {
                      bold: true,
                      shading: 'e2e8f0',
                      width: 40,
                    }),
                  ],
                }),
              ];

              lesson.activities.forEach((activity: any) => {
                activityRows.push(
                  new TableRow({
                    children: [
                      this.createTableCell(String(activity.sequenceOrder || '')),
                      this.createTableCell(activity.title || '-'),
                      this.createTableCell(activity.type || '-'),
                      this.createTableCell(`${activity.duration || 0} min`),
                      this.createTableCell(activity.description || '-'),
                    ],
                  })
                );
              });

              contentChildren.push(
                new Table({
                  width: { size: 100, type: WidthType.PERCENTAGE },
                  rows: activityRows,
                }),
                new Paragraph({ children: [], spacing: { after: 100 } })
              );
            }

            // Materials List
            if (lesson.materials) {
              contentChildren.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      text: 'Required Materials:',
                      bold: true,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                    }),
                  ],
                  spacing: { before: 100, after: 50, line: LINE_SPACING },
                })
              );

              const materials: string[] = [];
              // Listed only when the deck exists. The review found decks "named but not
              // actually provided": the reference is written at planning time, before Step 11.
              const deckExists =
                generatedDeckIds.has(String(lesson.materials.pptDeckRef)) ||
                generatedDeckIds.has(String(lesson.lessonId)) ||
                (modulePlan.pptDecks || []).some(
                  (d: any) =>
                    d?.lessonId === lesson.lessonId || d?.deckId === lesson.materials.pptDeckRef
                );
              if (lesson.materials.pptDeckRef && deckExists) {
                const deckRef = String(lesson.materials.pptDeckRef).replace(
                  /^undefined-/,
                  `${modCode}-`
                );
                // An asset identifier is not a material a lecturer can act on; say what it is
                // and keep the reference in brackets for whoever has to find the file.
                materials.push(`Slide deck for this lesson (reference ${deckRef})`);
              }
              if (lesson.materials.caseFiles?.length) {
                // Named, not referenced by slug. "Case Files: case-mod-m06-1" told a lecturer
                // reading this document on its own precisely nothing, and the titles were
                // sitting in Step 8 unused.
                const named = lesson.materials.caseFiles.map((ref: any) => {
                  const id = String(ref);
                  return caseStudyTitles.get(id) || id;
                });
                materials.push(`Case study: ${named.join('; ')}`);
              }
              if (lesson.materials.readingReferences?.length) {
                lesson.materials.readingReferences.forEach((ref: any) => {
                  materials.push(`Reading: ${ref.citation} (${ref.estimatedMinutes || 0} min)`);
                });
              }

              if (materials.length > 0) {
                contentChildren.push(
                  ...this.createFormattedParagraphs(materials, { isBullet: true })
                );
              }
            }

            // Instructor Notes
            if (lesson.instructorNotes) {
              contentChildren.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      text: 'Instructor Notes:',
                      bold: true,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                    }),
                  ],
                  spacing: { before: 100, after: 50, line: LINE_SPACING },
                })
              );

              if (lesson.instructorNotes.pedagogicalGuidance) {
                // Plain split — no OpenAI call per lesson. With many lessons
                // the per-lesson round-trip was the dominant cost and made the
                // full Step 10 export time out (~5 min); the guidance text is
                // already well-formed prose.
                const paras = this.splitIntoParagraphs(lesson.instructorNotes.pedagogicalGuidance);
                if (paras.length > 0) {
                  contentChildren.push(...this.createFormattedParagraphs(paras));
                }
              }

              if (lesson.instructorNotes.adaptationOptions?.length) {
                contentChildren.push(
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: 'Adaptation Options:',
                        bold: true,
                        size: FONT_SIZES.BODY,
                        font: FONT_FAMILY,
                      }),
                    ],
                    spacing: { before: 80, after: 40, line: LINE_SPACING },
                  }),
                  ...this.createFormattedParagraphs(lesson.instructorNotes.adaptationOptions, {
                    isBullet: true,
                  })
                );
              }
            }

            // Case Study Activity (if present)
            if (lesson.caseStudyActivity) {
              const caseStudy = lesson.caseStudyActivity;
              contentChildren.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `Case Study: ${caseStudy.caseTitle}`,
                      bold: true,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                    }),
                  ],
                  spacing: { before: 100, after: 50, line: LINE_SPACING },
                }),
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `Type: ${caseStudy.activityType} | Duration: ${caseStudy.duration} min`,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                      italics: true,
                    }),
                  ],
                  spacing: { after: 80, line: LINE_SPACING },
                })
              );

              if (caseStudy.learningPurpose) {
                contentChildren.push(
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: `Purpose: ${caseStudy.learningPurpose}`,
                        size: FONT_SIZES.BODY,
                        font: FONT_FAMILY,
                      }),
                    ],
                    spacing: { after: 80, line: LINE_SPACING },
                  })
                );
              }
            }

            // Independent Study
            if (lesson.independentStudy) {
              contentChildren.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `Independent Study (${lesson.independentStudy.estimatedEffort || 0} minutes):`,
                      bold: true,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                    }),
                  ],
                  spacing: { before: 100, after: 50, line: LINE_SPACING },
                })
              );

              if (lesson.independentStudy.coreReadings?.length) {
                contentChildren.push(
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: 'Core Readings:',
                        bold: true,
                        size: FONT_SIZES.BODY,
                        font: FONT_FAMILY,
                      }),
                    ],
                    spacing: { before: 60, after: 40, line: LINE_SPACING },
                  })
                );

                const coreReadings = lesson.independentStudy.coreReadings.map(
                  (reading: any) =>
                    `${reading.citation} (${reading.estimatedMinutes || 0} min, ${reading.complexityLevel || 'N/A'})`
                );
                contentChildren.push(
                  ...this.createFormattedParagraphs(coreReadings, { isBullet: true })
                );
              }

              if (lesson.independentStudy.supplementaryReadings?.length) {
                contentChildren.push(
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: 'Supplementary Readings:',
                        bold: true,
                        size: FONT_SIZES.BODY,
                        font: FONT_FAMILY,
                      }),
                    ],
                    spacing: { before: 60, after: 40, line: LINE_SPACING },
                  })
                );

                const suppReadings = lesson.independentStudy.supplementaryReadings.map(
                  (reading: any) =>
                    `${reading.citation} (${reading.estimatedMinutes || 0} min, ${reading.complexityLevel || 'N/A'})`
                );
                contentChildren.push(
                  ...this.createFormattedParagraphs(suppReadings, { isBullet: true })
                );
              }
            }

            // Independent Activity Block — per-lesson self-study (the format the
            // SME asked for). Hours are split evenly from the module's
            // independent hours so they sum to the module total; the qualitative
            // columns come from the lesson generator.
            const ia = lesson.independentActivity;
            if (ia && (ia.independentTask || ia.sourceMaterialMapping || ia.studentEvidence)) {
              const perLessonIndep =
                independentHours !== undefined && lessonCount > 0
                  ? Math.round((Number(independentHours) / lessonCount) * 10) / 10
                  : undefined;
              contentChildren.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      text: 'Independent Activity Block:',
                      bold: true,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                    }),
                  ],
                  spacing: { before: 100, after: 50, line: LINE_SPACING },
                }),
                new Table({
                  width: { size: 100, type: WidthType.PERCENTAGE },
                  rows: [
                    new TableRow({
                      children: [
                        this.createTableCell('Independent Hours', {
                          bold: true,
                          shading: 'e2e8f0',
                          width: 12,
                        }),
                        this.createTableCell('Source-Material Mapping', {
                          bold: true,
                          shading: 'e2e8f0',
                          width: 22,
                        }),
                        this.createTableCell('Independent Task', {
                          bold: true,
                          shading: 'e2e8f0',
                          width: 26,
                        }),
                        this.createTableCell('AI / Platform Support and Human Validation', {
                          bold: true,
                          shading: 'e2e8f0',
                          width: 24,
                        }),
                        this.createTableCell('Student Evidence', {
                          bold: true,
                          shading: 'e2e8f0',
                          width: 16,
                        }),
                      ],
                    }),
                    new TableRow({
                      children: [
                        this.createTableCell(
                          perLessonIndep !== undefined ? `${perLessonIndep}h` : '-'
                        ),
                        this.createTableCell(ia.sourceMaterialMapping || '-'),
                        this.createTableCell(ia.independentTask || '-'),
                        this.createTableCell(ia.aiPlatformSupport || '-'),
                        this.createTableCell(ia.studentEvidence || '-'),
                      ],
                    }),
                  ],
                }),
                new Paragraph({ children: [], spacing: { after: 100 } })
              );
            }

            // Spacing between lessons
            contentChildren.push(
              new Paragraph({
                children: [],
                spacing: { after: 300 },
              })
            );
          }
        }

        // Independent Activities (module-level, from step4). The lesson loop
        // above only covers contact sessions; the SME flagged that independent
        // activities were missing from the export.
        const indepActs: string[] = Array.isArray(s4mod?.independentActivities)
          ? s4mod.independentActivities.filter((a: any) => typeof a === 'string' && a.trim())
          : [];
        if (indepActs.length) {
          contentChildren.push(
            this.createH3('Independent Activities'),
            new Paragraph({
              children: [
                new TextRun({
                  text:
                    independentHours !== undefined
                      ? `Total Independent Hours: ${independentHours}`
                      : 'Self-directed learning to complete outside contact sessions:',
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                  italics: true,
                  color: '4a5568',
                }),
              ],
              spacing: { after: 80, line: LINE_SPACING },
            }),
            ...this.createFormattedParagraphs(indepActs, { isBullet: true }),
            new Paragraph({ children: [], spacing: { after: 200 } })
          );
        }

        // Contact Activities (module-level summary, from step4) — complements
        // the per-lesson Activity Sequence tables above.
        const contactActs: string[] = Array.isArray(s4mod?.contactActivities)
          ? s4mod.contactActivities.filter((a: any) => typeof a === 'string' && a.trim())
          : [];
        if (contactActs.length) {
          contentChildren.push(
            this.createH3('Contact Activities (Module Summary)'),
            ...this.createFormattedParagraphs(contactActs, { isBullet: true }),
            new Paragraph({ children: [], spacing: { after: 200 } })
          );
        }

        // PPT Deck References
        if (modulePlan.pptDecks?.length) {
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'PowerPoint Decks:',
                  bold: true,
                  size: FONT_SIZES.BODY,
                  font: FONT_FAMILY,
                }),
              ],
              spacing: { before: 150, after: 80, line: LINE_SPACING },
            })
          );

          const pptRows = [
            new TableRow({
              children: [
                this.createTableCell('Lesson', { bold: true, shading: 'e2e8f0', width: 10 }),
                this.createTableCell('Deck ID', { bold: true, shading: 'e2e8f0', width: 30 }),
                this.createTableCell('Slides', { bold: true, shading: 'e2e8f0', width: 10 }),
                this.createTableCell('Formats', { bold: true, shading: 'e2e8f0', width: 50 }),
              ],
            }),
          ];

          modulePlan.pptDecks.forEach((deck: any) => {
            const formats: string[] = [];
            if (deck.pptxPath) formats.push('PPTX');
            if (deck.pdfPath) formats.push('PDF');
            if (deck.imagesPath) formats.push('Images');

            pptRows.push(
              new TableRow({
                children: [
                  this.createTableCell(String(deck.lessonNumber || '-')),
                  this.createTableCell((deck.deckId || '-').replace(/^undefined-/, `${modCode}-`)),
                  this.createTableCell(String(deck.slideCount || 0)),
                  this.createTableCell(formats.join(', ') || 'Not exported'),
                ],
              })
            );
          });

          contentChildren.push(
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              rows: pptRows,
            }),
            new Paragraph({ children: [], spacing: { after: 300 } })
          );
        }

        // Spacing between modules
        contentChildren.push(
          new Paragraph({
            children: [],
            spacing: { after: 400 },
          })
        );
      }
    }
  }

  /**
   * Generate Step 12 (Assignment Packs) section
   */
  private async generateStep12Section(
    step12: any,
    contentChildren: any[],
    step4?: any,
    options?: { moduleScoped?: boolean }
  ): Promise<void> {
    if (!step12) return;
    const moduleScoped = !!options?.moduleScoped;

    contentChildren.push(
      new Paragraph({ children: [new PageBreak()] }),
      this.createH1(SECTION_HEADINGS[12])
    );

    // Validation summary, computed from the packs in this document. Workflows generated
    // before 2026-09-30 store a constant `true` for outcome coverage and, on the per-module
    // path, rubric completeness.
    const packs: any[] = step12.moduleAssignmentPacks || [];
    const heldModuleIds = new Set(packs.map((p: any) => p?.moduleId));
    const step12Validation = step12ValidationFromPacks(
      packs,
      // A per-module document is checked against its own module, not the whole programme.
      moduleScoped
        ? (step4?.modules || []).filter((m: any) => heldModuleIds.has(m?.id))
        : step4?.modules || []
    );
    if (step12.validation || packs.length) {
      contentChildren.push(
        this.createH2(
          moduleScoped ? '12.1 Validation Summary (this module)' : '12.1 Validation Summary'
        )
      );

      const validationRows = [
        new TableRow({
          children: [
            this.createTableCell('Validation Check', { bold: true, shading: 'E8F5E9' }),
            this.createTableCell('Result', { bold: true, shading: 'E8F5E9' }),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell(
              moduleScoped ? 'Module Has Its Assignment Pack' : 'All Modules Have Assignments'
            ),
            this.createTableCell(step12Validation.allModulesHaveAssignments ? '✓ Pass' : '✗ Fail'),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('All Variants Generated'),
            this.createTableCell(step12Validation.allVariantsGenerated ? '✓ Pass' : '✗ Fail'),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('All Module Learning Outcomes Covered'),
            this.createTableCell(step12Validation.allMLOsCovered ? '✓ Pass' : '✗ Fail'),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('All Rubrics Complete'),
            this.createTableCell(step12Validation.allRubricsComplete ? '✓ Pass' : '✗ Fail'),
          ],
        }),
      ];

      contentChildren.push(
        new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: validationRows }),
        new Paragraph({ children: [], spacing: { after: 200 } })
      );
    }

    // Summary stats
    // Counted live from the packs in this document: stored summaries written before 2026-10-01
    // say three packs per module and 0 criteria per rubric whatever was generated.
    const step12Summary = step12SummaryFromPacks(step12.moduleAssignmentPacks || []);
    if (step12.summary || (step12.moduleAssignmentPacks || []).length) {
      contentChildren.push(this.createH2('12.2 Summary'));
      const summaryRows = [
        new TableRow({
          children: [
            this.createTableCell('Metric', { bold: true, shading: 'E8F5E9' }),
            this.createTableCell('Value', { bold: true, shading: 'E8F5E9' }),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('Total Modules'),
            this.createTableCell(String(step12Summary.totalModules)),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('Total Assignment Packs'),
            this.createTableCell(String(step12Summary.totalAssignmentPacks)),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('Avg. Criteria per Rubric'),
            this.createTableCell(String(step12Summary.averageCriteriaPerRubric)),
          ],
        }),
      ];

      contentChildren.push(
        new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: summaryRows }),
        new Paragraph({ children: [], spacing: { after: 200 } })
      );
    }

    // Module assignment packs — rendered in Step 4 module order.
    if (step12.moduleAssignmentPacks?.length) {
      contentChildren.push(this.createH2('12.3 Module Assignment Packs'));

      const orderedPacks = this.orderModulesByStep4(step12.moduleAssignmentPacks, step4);
      for (const modulePack of orderedPacks) {
        contentChildren.push(this.createH3(moduleLabelOf(modulePack)));

        const variants: [string, any][] = [
          ['In-Person', modulePack.variants?.in_person],
          ['Self-Study', modulePack.variants?.self_study],
          ['Hybrid', modulePack.variants?.hybrid],
        ];

        for (const [variantLabel, variant] of variants) {
          if (!variant) continue;

          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: `Delivery Variant: ${variantLabel}`,
                  bold: true,
                  size: FONT_SIZES.H3,
                  font: FONT_FAMILY,
                }),
              ],
              spacing: { before: 200, after: 100, line: LINE_SPACING },
            })
          );

          // Overview table
          if (variant.overview) {
            const overviewRows = [
              new TableRow({
                children: [
                  this.createTableCell('Field', { bold: true, shading: 'FFF3E0' }),
                  this.createTableCell('Details', { bold: true, shading: 'FFF3E0' }),
                ],
              }),
              new TableRow({
                children: [
                  this.createTableCell('Title'),
                  this.createTableCell(variant.overview.title || ''),
                ],
              }),
              new TableRow({
                children: [
                  this.createTableCell('Assignment Type'),
                  this.createTableCell(variant.overview.assignmentType || ''),
                ],
              }),
              new TableRow({
                children: [
                  this.createTableCell('Weighting'),
                  this.createTableCell(`${variant.overview.weighting || 0}%`),
                ],
              }),
              new TableRow({
                children: [
                  this.createTableCell('Group/Individual'),
                  this.createTableCell(variant.overview.groupOrIndividual || ''),
                ],
              }),
              new TableRow({
                children: [
                  this.createTableCell('Submission Format'),
                  this.createTableCell(variant.overview.submissionFormat || ''),
                ],
              }),
            ];

            contentChildren.push(
              new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: overviewRows }),
              new Paragraph({ children: [], spacing: { after: 100 } })
            );
          }

          // How this delivery mode is taken (outcomes, marks and criteria are the same in all modes)
          if (variant.form?.label) {
            contentChildren.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: 'Form of this delivery mode: ',
                    bold: true,
                    size: FONT_SIZES.BODY,
                    font: FONT_FAMILY,
                  }),
                  new TextRun({
                    text: `${variant.form.label}. ${variant.form.description || ''}`,
                    size: FONT_SIZES.BODY,
                    font: FONT_FAMILY,
                  }),
                ],
                spacing: { before: 100, after: 100, line: LINE_SPACING },
              })
            );
          }

          // Brief
          if (variant.brief) {
            if (variant.brief.studentFacingIntro) {
              const formatted = await this.formatAsParagraphs(
                variant.brief.studentFacingIntro,
                'Assignment Brief Introduction'
              );
              if (formatted.paragraphs.length > 0) {
                contentChildren.push(
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: 'Brief:',
                        bold: true,
                        size: FONT_SIZES.BODY,
                        font: FONT_FAMILY,
                      }),
                    ],
                    spacing: { before: 100, after: 50, line: LINE_SPACING },
                  }),
                  ...this.createFormattedParagraphs(formatted.paragraphs)
                );
              }
            }

            if (variant.brief.deliverables?.length) {
              contentChildren.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      text: 'Deliverables:',
                      bold: true,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                    }),
                  ],
                  spacing: { before: 100, after: 50, line: LINE_SPACING },
                }),
                ...this.createFormattedParagraphs(variant.brief.deliverables, { isBullet: true })
              );
            }
          }

          // Rubric table
          if (variant.rubric?.length) {
            contentChildren.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: 'Rubric:',
                    bold: true,
                    size: FONT_SIZES.BODY,
                    font: FONT_FAMILY,
                  }),
                ],
                spacing: { before: 100, after: 50, line: LINE_SPACING },
              })
            );

            const rubricHeaderRow = new TableRow({
              children: [
                this.createTableCell('Criterion', { bold: true, shading: 'E3F2FD' }),
                this.createTableCell('Weight', { bold: true, shading: 'E3F2FD' }),
                // The band names the pack was built with; packs generated before they were
                // recorded keep the grade names they were written under.
                this.createTableCell(variant.bandLabels?.[0] ?? 'Fail', {
                  bold: true,
                  shading: 'FFEBEE',
                }),
                this.createTableCell(variant.bandLabels?.[1] ?? 'Pass', {
                  bold: true,
                  shading: 'E8F5E9',
                }),
                this.createTableCell(variant.bandLabels?.[2] ?? 'Merit', {
                  bold: true,
                  shading: 'FFF3E0',
                }),
                this.createTableCell(variant.bandLabels?.[3] ?? 'Distinction', {
                  bold: true,
                  shading: 'E8EAF6',
                }),
              ],
            });

            const rubricDataRows = variant.rubric.map(
              (criterion: any) =>
                new TableRow({
                  children: [
                    this.createTableCell(criterion.criterionName || ''),
                    this.createTableCell(`${criterion.weight || 0}%`),
                    this.createTableCell(criterion.fail || ''),
                    this.createTableCell(criterion.pass || ''),
                    this.createTableCell(criterion.merit || ''),
                    this.createTableCell(criterion.distinction || ''),
                  ],
                })
            );

            contentChildren.push(
              new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                rows: [rubricHeaderRow, ...rubricDataRows],
              }),
              new Paragraph({ children: [], spacing: { after: 100 } })
            );
          }

          // Answer key and mark scheme: an auto-marked pack is marked against these, not a rubric
          if (variant.markingMode === 'auto_marked' && variant.answerKey?.length) {
            const passMark = variant.markScheme?.passMark;
            contentChildren.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: `Answer Key and Mark Scheme (${variant.markScheme?.maxMarks ?? variant.maxMarks ?? '?'} marks, ${
                      passMark != null
                        ? `pass mark ${passMark}`
                        : "pass mark per the institution's rules"
                    }):`,
                    bold: true,
                    size: FONT_SIZES.BODY,
                    font: FONT_FAMILY,
                  }),
                ],
                spacing: { before: 100, after: 50, line: LINE_SPACING },
              }),
              new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                rows: [
                  new TableRow({
                    children: [
                      this.createTableCell('No.', { bold: true, shading: 'E3F2FD', width: 8 }),
                      this.createTableCell('Question', { bold: true, shading: 'E3F2FD' }),
                      this.createTableCell('Correct answer', { bold: true, shading: 'E3F2FD' }),
                      this.createTableCell('Marks', { bold: true, shading: 'E3F2FD', width: 10 }),
                    ],
                  }),
                  ...variant.answerKey.map(
                    (k: any) =>
                      new TableRow({
                        children: [
                          this.createTableCell(String(k.questionNumber ?? '')),
                          this.createTableCell(k.question || ''),
                          this.createTableCell(k.correctAnswer || ''),
                          this.createTableCell(String(k.marks ?? '')),
                        ],
                      })
                  ),
                ],
              }),
              new Paragraph({ children: [], spacing: { after: 100 } })
            );
          }

          // Evidence requirements
          if (variant.evidenceRequirements?.length) {
            contentChildren.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: 'Evidence Requirements:',
                    bold: true,
                    size: FONT_SIZES.BODY,
                    font: FONT_FAMILY,
                  }),
                ],
                spacing: { before: 100, after: 50, line: LINE_SPACING },
              }),
              ...variant.evidenceRequirements.map(
                (ev: any) =>
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: `• ${ev.artefactType || ''} — ${ev.wordCountOrDuration || ''} (${ev.fileType || ''})${ev.additionalNotes ? ': ' + ev.additionalNotes : ''}`,
                        font: FONT_FAMILY,
                        size: FONT_SIZES.BODY,
                      }),
                    ],
                    spacing: { line: LINE_SPACING, ...PARA_SPACING },
                  })
              )
            );
          }

          // Academic integrity
          if (variant.academicIntegrity) {
            const formatted = await this.formatAsParagraphs(
              variant.academicIntegrity,
              'Academic Integrity Statement'
            );
            if (formatted.paragraphs.length > 0) {
              contentChildren.push(
                new Paragraph({
                  children: [
                    new TextRun({
                      text: 'Academic Integrity:',
                      bold: true,
                      size: FONT_SIZES.BODY,
                      font: FONT_FAMILY,
                    }),
                  ],
                  spacing: { before: 100, after: 50, line: LINE_SPACING },
                }),
                ...this.createFormattedParagraphs(formatted.paragraphs)
              );
            }
          }

          contentChildren.push(new Paragraph({ children: [], spacing: { after: 200 } }));
        }

        // Spacing between modules
        contentChildren.push(new Paragraph({ children: [], spacing: { after: 400 } }));
      }
    }
  }

  /**
   * Generate Step 13 (Summative Exam) section
   */
  /**
   * The programme overview and one course syllabus per module, from the same body as the stand-alone syllabus download
   * (syllabusDocx), so the whole-programme document no longer stops at Step 13.
   */
  private async generateStep14Section(workflow: any, contentChildren: any[]): Promise<void> {
    const step14 = workflow.step14;
    if (!step14?.generatedSections) return;
    contentChildren.push(
      new Paragraph({ children: [new PageBreak()] }),
      this.createH1(SECTION_HEADINGS[14])
    );
    if (!step14.approvedAt) {
      contentChildren.push(
        ...this.createFormattedParagraphs([
          'This syllabus has been generated but not yet approved in Step 14.',
        ])
      );
    }
    contentChildren.push(...programmeSyllabusBody(workflow, step14, true));
  }

  private async generateStep13Section(
    step13: any,
    contentChildren: any[],
    outcomes: { id?: string; code?: string }[] = []
  ): Promise<void> {
    if (!step13) return;
    // Counts are taken from the exam's own items, so an exam stored with a mixed-unit summary prints right.
    step13 = refreshExamCounts(step13);

    contentChildren.push(
      new Paragraph({ children: [new PageBreak()] }),
      this.createH1(SECTION_HEADINGS[13])
    );

    // Exam overview
    if (step13.overview) {
      contentChildren.push(this.createH2('13.1 Exam Overview'));

      const overviewRows = [
        new TableRow({
          children: [
            this.createTableCell('Field', { bold: true, shading: 'E8EAF6' }),
            this.createTableCell('Details', { bold: true, shading: 'E8EAF6' }),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('Exam Title'),
            this.createTableCell(step13.overview.examTitle || ''),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('Total Marks'),
            this.createTableCell(String(step13.overview.totalMarks || 0)),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('Duration'),
            this.createTableCell(step13.overview.totalDuration || step13.overview.duration || ''),
          ],
        }),
        new TableRow({
          children: [
            this.createTableCell('Items'),
            this.createTableCell(examCountLabel(countExamItems(step13))),
          ],
        }),
        ...(step13.overview.fromDocument
          ? [
              new TableRow({
                children: [
                  this.createTableCell('Instructions'),
                  this.createTableCell(step13.overview.examPurpose || ''),
                ],
              }),
            ]
          : []),
        new TableRow({
          children: [
            this.createTableCell('Permitted Materials'),
            this.createTableCell(step13.overview.permittedMaterials || ''),
          ],
        }),
      ];

      contentChildren.push(
        new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: overviewRows }),
        new Paragraph({ children: [], spacing: { after: 200 } })
      );

      // Section breakdown table
      if (step13.overview.sectionBreakdown?.length) {
        contentChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: 'Section Breakdown:',
                bold: true,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
            ],
            spacing: { before: 100, after: 50, line: LINE_SPACING },
          })
        );

        const breakdownHeaderRow = new TableRow({
          children: [
            this.createTableCell('Section', { bold: true, shading: 'E8EAF6' }),
            this.createTableCell('Marks', { bold: true, shading: 'E8EAF6' }),
            this.createTableCell('Items', { bold: true, shading: 'E8EAF6' }),
            this.createTableCell('Time Allocation', { bold: true, shading: 'E8EAF6' }),
          ],
        });

        const breakdownRows = step13.overview.sectionBreakdown.map(
          (s: any) =>
            new TableRow({
              children: [
                this.createTableCell(s.section || ''),
                this.createTableCell(String(s.marks || 0)),
                this.createTableCell(
                  s.countLabel || `${s.questionCount || 0} ${s.unit || ''}`.trim()
                ),
                this.createTableCell(s.timeAllocation || ''),
              ],
            })
        );

        contentChildren.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [breakdownHeaderRow, ...breakdownRows],
          }),
          new Paragraph({ children: [], spacing: { after: 200 } })
        );
      }
    }

    // Section A: MCQ / Short Answer
    if (step13.sectionA?.length) {
      contentChildren.push(this.createH2('13.2 Section A — Multiple Choice & Short Answer'));

      for (let i = 0; i < step13.sectionA.length; i++) {
        const q = step13.sectionA[i];
        contentChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `Q${i + 1}. ${q.questionText || ''}`,
                bold: true,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
              new TextRun({
                text: `  [${q.marks || 0} mark${(q.marks || 0) !== 1 ? 's' : ''} — ${q.type === 'mcq' ? 'MCQ' : 'Short Answer'}]`,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
                italics: true,
              }),
            ],
            spacing: { before: 150, after: 50, line: LINE_SPACING },
          })
        );

        // MCQ options
        if (q.type === 'mcq' && q.options?.length) {
          const optionLabels = ['A', 'B', 'C', 'D', 'E', 'F'];
          for (let j = 0; j < q.options.length; j++) {
            // Options are often stored already prefixed ("A) text", "A. text",
            // "(A) text"); strip that so we don't render a doubled label
            // ("A. A) text").
            const optionText = String(q.options[j] ?? '').replace(/^\s*\(?[A-Za-z]\)?[.)]\s*/, '');
            // Tick by text (canonical correctAnswer) OR index (correctOptionIndex
            // / legacy numeric correctAnswer).
            const isCorrect =
              q.options[j] === q.correctAnswer ||
              q.correctOptionIndex === j ||
              q.correctAnswer === j;
            contentChildren.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: `   ${optionLabels[j] || String(j + 1)}. ${optionText}${isCorrect ? ' ✓' : ''}`,
                    font: FONT_FAMILY,
                    size: FONT_SIZES.BODY,
                    bold: isCorrect,
                  }),
                ],
                spacing: { line: LINE_SPACING, before: 20, after: 20 },
              })
            );
          }
        }

        // Correct answer (for short answer)
        if (q.type === 'short_answer' && q.correctAnswer) {
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'Answer: ',
                  bold: true,
                  font: FONT_FAMILY,
                  size: FONT_SIZES.BODY,
                }),
                new TextRun({ text: q.correctAnswer, font: FONT_FAMILY, size: FONT_SIZES.BODY }),
              ],
              spacing: { line: LINE_SPACING, before: 50, after: 50 },
            })
          );
        }

        // Rationale
        if (q.rationale) {
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'Rationale: ',
                  bold: true,
                  font: FONT_FAMILY,
                  size: FONT_SIZES.BODY,
                  italics: true,
                }),
                new TextRun({
                  text: q.rationale,
                  font: FONT_FAMILY,
                  size: FONT_SIZES.BODY,
                  italics: true,
                }),
              ],
              spacing: { line: LINE_SPACING, before: 30, after: 100 },
            })
          );
        }
      }
    }

    // Section B: Scenario-Based (conditional)
    if (step13.sectionBIncluded && step13.sectionB?.length) {
      contentChildren.push(this.createH2('13.3 Section B — Scenario-Based Questions'));

      for (let i = 0; i < step13.sectionB.length; i++) {
        const scenario = step13.sectionB[i];
        contentChildren.push(
          this.createH3(`Scenario ${i + 1} (${scenario.totalMarks || 0} marks)`)
        );

        if (scenario.scenarioText) {
          const formatted = await this.formatAsParagraphs(scenario.scenarioText, 'Exam Scenario');
          if (formatted.paragraphs.length > 0) {
            contentChildren.push(...this.createFormattedParagraphs(formatted.paragraphs));
          }
        }

        if (scenario.workplaceContext) {
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'Workplace Context: ',
                  bold: true,
                  font: FONT_FAMILY,
                  size: FONT_SIZES.BODY,
                }),
                new TextRun({
                  text: scenario.workplaceContext,
                  font: FONT_FAMILY,
                  size: FONT_SIZES.BODY,
                }),
              ],
              spacing: { line: LINE_SPACING, ...PARA_SPACING },
            })
          );
        }

        if (scenario.questions?.length) {
          for (let j = 0; j < scenario.questions.length; j++) {
            const sq = scenario.questions[j];
            contentChildren.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: `  ${String.fromCharCode(97 + j)}) ${sq.questionText || ''} [${sq.marks || 0} marks]`,
                    font: FONT_FAMILY,
                    size: FONT_SIZES.BODY,
                  }),
                ],
                spacing: { line: LINE_SPACING, before: 50, after: 30 },
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: '     Model Answer: ',
                    bold: true,
                    font: FONT_FAMILY,
                    size: FONT_SIZES.BODY,
                    italics: true,
                  }),
                  new TextRun({
                    text: sq.modelAnswer || '',
                    font: FONT_FAMILY,
                    size: FONT_SIZES.BODY,
                    italics: true,
                  }),
                ],
                spacing: { line: LINE_SPACING, before: 20, after: 80 },
              })
            );
          }
        }
      }
    }

    // Section C: Extended Tasks
    if (step13.sectionC?.length) {
      contentChildren.push(
        this.createH2(
          step13.sectionBIncluded
            ? '13.4 Section C — Extended Response Tasks'
            : '13.3 Section C — Extended Response Tasks'
        )
      );

      for (let i = 0; i < step13.sectionC.length; i++) {
        const task = step13.sectionC[i];
        contentChildren.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `Task ${i + 1}: ${task.taskDescription || ''}`,
                bold: true,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
              }),
              new TextRun({
                text: `  [${task.marks || 0} marks]`,
                size: FONT_SIZES.BODY,
                font: FONT_FAMILY,
                italics: true,
              }),
            ],
            spacing: { before: 150, after: 50, line: LINE_SPACING },
          })
        );

        if (task.instructions?.length) {
          contentChildren.push(
            ...this.createFormattedParagraphs(task.instructions, { isNumbered: true })
          );
        }

        if (task.assessmentCriteria?.length) {
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'Assessment Criteria:',
                  bold: true,
                  font: FONT_FAMILY,
                  size: FONT_SIZES.BODY,
                }),
              ],
              spacing: { before: 80, after: 40, line: LINE_SPACING },
            }),
            ...this.createFormattedParagraphs(task.assessmentCriteria, { isBullet: true })
          );
        }

        if (task.modelAnswer) {
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'Model Answer: ',
                  bold: true,
                  font: FONT_FAMILY,
                  size: FONT_SIZES.BODY,
                  italics: true,
                }),
                new TextRun({
                  text: task.modelAnswer,
                  font: FONT_FAMILY,
                  size: FONT_SIZES.BODY,
                  italics: true,
                }),
              ],
              spacing: { line: LINE_SPACING, before: 50, after: 150 },
            })
          );
        }
      }
    }

    // Marking Scheme
    if (step13.markingScheme) {
      const sectionNum = step13.sectionBIncluded ? '13.5' : '13.4';
      contentChildren.push(this.createH2(`${sectionNum} Marking Scheme`));

      // Section A marking
      if (step13.markingScheme.sectionA?.length) {
        contentChildren.push(this.createH3('Section A Marking'));
        const markingHeaderRow = new TableRow({
          children: [
            this.createTableCell('Q#', { bold: true, shading: 'E8EAF6' }),
            this.createTableCell('Model Answer', { bold: true, shading: 'E8EAF6' }),
            this.createTableCell('Mark Allocation', { bold: true, shading: 'E8EAF6' }),
          ],
        });

        const markingRows = step13.markingScheme.sectionA.map(
          (m: any, idx: number) =>
            new TableRow({
              children: [
                this.createTableCell(`Q${idx + 1}`),
                this.createTableCell(m.modelAnswer || ''),
                this.createTableCell(m.markAllocation || ''),
              ],
            })
        );

        contentChildren.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [markingHeaderRow, ...markingRows],
          }),
          new Paragraph({ children: [], spacing: { after: 200 } })
        );
      }

      // Section B marking
      if (step13.markingScheme.sectionB?.length) {
        contentChildren.push(this.createH3('Section B Marking'));
        for (const scenarioMark of step13.markingScheme.sectionB) {
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: `Scenario ${scenarioMark.scenarioId || ''}: ${scenarioMark.markAllocation || ''}`,
                  font: FONT_FAMILY,
                  size: FONT_SIZES.BODY,
                }),
              ],
              spacing: { line: LINE_SPACING, ...PARA_SPACING },
            })
          );
        }
        contentChildren.push(new Paragraph({ children: [], spacing: { after: 200 } }));
      }

      // Section C marking
      if (step13.markingScheme.sectionC?.length) {
        contentChildren.push(this.createH3('Section C Marking'));
        for (const taskMark of step13.markingScheme.sectionC) {
          contentChildren.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: `Task ${taskMark.taskId || ''}: ${taskMark.markAllocation || ''}`,
                  font: FONT_FAMILY,
                  size: FONT_SIZES.BODY,
                }),
              ],
              spacing: { line: LINE_SPACING, ...PARA_SPACING },
            })
          );
          if (taskMark.modelAnswer) {
            contentChildren.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: 'Model Answer: ',
                    bold: true,
                    font: FONT_FAMILY,
                    size: FONT_SIZES.BODY,
                    italics: true,
                  }),
                  new TextRun({
                    text: taskMark.modelAnswer,
                    font: FONT_FAMILY,
                    size: FONT_SIZES.BODY,
                    italics: true,
                  }),
                ],
                spacing: { line: LINE_SPACING, before: 30, after: 80 },
              })
            );
          }
        }
        contentChildren.push(new Paragraph({ children: [], spacing: { after: 200 } }));
      }
    }

    // Integrity & Security
    if (step13.integrityAndSecurity) {
      const sectionNum = step13.sectionBIncluded ? '13.6' : '13.5';
      contentChildren.push(this.createH2(`${sectionNum} Integrity & Security`));
      const formatted = await this.layoutText(
        step13.integrityAndSecurity,
        'Exam Integrity and Security'
      );
      if (formatted.paragraphs.length > 0) {
        contentChildren.push(...this.createFormattedParagraphs(formatted.paragraphs));
      }
      // Text written as a list comes back as bullets; without this the section rendered blank.
      if (formatted.bullets.length > 0) {
        contentChildren.push(
          ...this.createFormattedParagraphs(formatted.bullets, { isBullet: true })
        );
      }
    }

    // Accessibility
    if (step13.accessibilityProvisions) {
      const sectionNum = step13.sectionBIncluded ? '13.7' : '13.6';
      contentChildren.push(this.createH2(`${sectionNum} Accessibility Provisions`));
      const formatted = await this.layoutText(
        step13.accessibilityProvisions,
        'Exam Accessibility Provisions'
      );
      if (formatted.paragraphs.length > 0) {
        contentChildren.push(...this.createFormattedParagraphs(formatted.paragraphs));
      }
      // Text written as a list comes back as bullets; without this the section rendered blank.
      if (formatted.bullets.length > 0) {
        contentChildren.push(
          ...this.createFormattedParagraphs(formatted.bullets, { isBullet: true })
        );
      }
    }

    // Validation summary, computed from the exam (services/step13Validation). The stored flags
    // were thin and named differently from the screen's; exams stored before 2026-10-01 printed
    // a pass for "total marks correct" whenever the total was above zero.
    const sectionNum = step13.sectionBIncluded ? '13.8' : '13.7';
    contentChildren.push(this.createH2(`${sectionNum} Validation`));
    const validation = step13Validation(step13, outcomes);
    const checks: [string, boolean | null][] = [
      ['Marks and section totals agree with the questions', validation.marksAddUp],
      ['All sections present', validation.allSectionsPresent],
      ['All PLOs covered', validation.allPLOsCovered],
      ['Marking scheme covers every question', validation.markingSchemeComplete],
      ['Every question has a model answer', validation.modelAnswersComplete],
      ['Question, scenario and task counts agree', validation.countsConsistent],
    ];
    const validationRows = [
      new TableRow({
        children: [
          this.createTableCell('Check', { bold: true, shading: 'E8EAF6' }),
          this.createTableCell('Result', { bold: true, shading: 'E8EAF6' }),
        ],
      }),
      ...checks.map(
        ([label, value]) =>
          new TableRow({
            children: [
              this.createTableCell(label),
              this.createTableCell(value === null ? '— Not checked' : value ? '✓ Pass' : '✗ Fail'),
            ],
          })
      ),
    ];
    contentChildren.push(
      new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: validationRows })
    );
  }

  /**
   * Generate the complete Word document with intelligent formatting and progress tracking
   */
  async generateDocument(
    workflow: WorkflowData,
    progressCallback?: ProgressCallback
  ): Promise<Buffer> {
    // Office files are XML: a control character in the data makes the file corrupt. See xmlSafe.
    workflow = xmlSafeDeep(workflow);
    const sections: any[] = [];
    const step1 = workflow.step1 || {};

    // Build KSC lookup map from Step 2 for later use in Step 4
    const kscMap = workflow.step2 ? this.buildKSCMap(workflow.step2) : new Map<string, string>();

    // Count total sections for progress tracking
    const totalSections = [
      workflow.step1,
      workflow.step2,
      workflow.step3,
      workflow.step4,
      workflow.step5,
      workflow.step6,
      workflow.step7,
      workflow.step8,
      workflow.step9,
      workflow.step10,
      workflow.step11,
      workflow.step12,
      workflow.step13,
      workflow.step14?.generatedSections,
    ].filter(Boolean).length;

    let sectionsCompleted = 0;

    const reportProgress = (currentSection: string, message: string) => {
      if (progressCallback) {
        progressCallback({
          stage: 'formatting',
          currentSection,
          sectionsCompleted,
          totalSections,
          message,
        });
      }
      loggingService.info('[Word Export] Progress', {
        currentSection,
        sectionsCompleted,
        totalSections,
        message,
      });
    };

    reportProgress('Title Page', 'Creating title page...');

    // =========================================================================
    // TITLE PAGE
    // =========================================================================
    sections.push({
      properties: {},
      children: [
        new Paragraph({
          children: [
            new TextRun({
              text: step1.programTitle || workflow.projectName || 'Curriculum Package',
              bold: true,
              size: 56,
              font: FONT_FAMILY,
              color: '1a365d',
            }),
          ],
          alignment: AlignmentType.CENTER,
          spacing: { before: 3000, after: 400 },
        }),
        new Paragraph({
          children: [
            new TextRun({
              text: 'Curriculum Design Document',
              size: 32,
              font: FONT_FAMILY,
              color: '4a5568',
            }),
          ],
          alignment: AlignmentType.CENTER,
          spacing: { after: 1000 },
        }),
        // One pathway of a programme with specialisations: say which, and what it contains.
        ...(workflow.specialisation
          ? [
              new Paragraph({
                children: [
                  new TextRun({
                    text: `Specialisation: ${workflow.specialisation.name}`,
                    bold: true,
                    size: 32,
                    font: FONT_FAMILY,
                    color: '1a365d',
                  }),
                ],
                alignment: AlignmentType.CENTER,
                spacing: { after: 200 },
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text:
                      `Core modules (${workflow.specialisation.coreCredits} credits) and the ` +
                      `${workflow.specialisation.name} modules (${workflow.specialisation.credits} credits). ` +
                      'The other specialisations are left out.',
                    size: 22,
                    font: FONT_FAMILY,
                    color: '4a5568',
                  }),
                ],
                alignment: AlignmentType.CENTER,
                spacing: { after: 600 },
              }),
            ]
          : []),
        new Paragraph({
          children: [
            new TextRun({
              text: `Level: ${step1.academicLevel || 'N/A'}`,
              size: 24,
              font: FONT_FAMILY,
            }),
          ],
          alignment: AlignmentType.CENTER,
          spacing: { after: 200 },
        }),
        new Paragraph({
          children: [
            new TextRun({
              text: `Credits: ${step1.creditFramework?.credits || 'N/A'} | Total Hours: ${step1.creditFramework?.totalHours || 'N/A'}`,
              size: 24,
              font: FONT_FAMILY,
            }),
          ],
          alignment: AlignmentType.CENTER,
          spacing: { after: 200 },
        }),
        new Paragraph({
          children: [
            new TextRun({
              text: `Generated: ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`,
              size: 20,
              font: FONT_FAMILY,
              color: '718096',
            }),
          ],
          alignment: AlignmentType.CENTER,
          spacing: { before: 2000 },
        }),
      ],
    });

    // Content sections
    const contentChildren: any[] = [];
    this.generateUnresolvedIssuesSection(workflow, contentChildren);
    this.generateCreditSystemSection(workflow, contentChildren);

    // Step names for progress reporting
    const stepNames: Record<number, string> = {
      1: 'Program Foundation',
      2: 'Competency Framework',
      3: 'Program Learning Outcomes',
      4: 'Course Structure & MLOs',
      5: 'Academic Sources',
      6: 'Reading Lists',
      7: 'Assessment Package',
      8: 'Case Studies',
      9: 'Glossary',
      10: 'Lesson Plans',
      11: 'PowerPoints',
      12: 'Assignment Packs',
      13: 'Summative Exam',
      14: 'Programme Syllabus',
    };

    // Each step section renders into its own children array; Promise.all preserves input order,
    // so the arrays are concatenated back in document order afterwards.
    const sectionBuilders: Array<{ step: number; build: (out: any[]) => Promise<void> }> = [];
    const addSection = (step: number, build: (out: any[]) => Promise<void>) => {
      sectionBuilders.push({ step, build });
    };

    if (workflow.step1) {
      addSection(1, (out) => this.generateStep1Section(workflow.step1, out));
    }
    if (workflow.step2) {
      addSection(2, (out) => this.generateStep2Section(workflow.step2, out));
    }
    if (workflow.step3?.outcomes?.length) {
      addSection(3, (out) => this.generateStep3Section(workflow.step3, out, kscMap));
    }
    if (workflow.step4?.modules?.length) {
      addSection(4, (out) =>
        this.generateStep4Section(workflow.step4, out, kscMap, workflow.step1)
      );
    }
    if (workflow.step5?.sources?.length) {
      addSection(5, (out) => this.generateStep5Section(workflow.step5, out, workflow.step4));
    }
    if (workflow.step6) {
      addSection(6, (out) => this.generateStep6Section(workflow.step6, out, workflow.step4));
    }
    if (
      workflow.step7?.formativeAssessments?.length ||
      workflow.step7?.summativeAssessments?.length ||
      workflow.step7?.sampleQuestions
    ) {
      addSection(7, (out) =>
        this.generateStep7Section(
          workflow.step7,
          out,
          workflow.step4,
          workflow.step1?.creditFramework,
          workflow.assessmentRules
        )
      );
    }
    if (workflow.step8?.caseStudies?.length) {
      addSection(8, (out) => this.generateStep8Section(workflow.step8, out, workflow.step4));
    }
    if (workflow.step9?.terms?.length || workflow.step9?.glossaryTerms?.length) {
      addSection(9, (out) => this.generateStep9Section(workflow.step9, out));
    }
    if (workflow.step10) {
      // Every lesson written out only while the document stays buildable: the BBA's 1,380
      // lessons restarted the API container (see FULL_DOCUMENT_LESSON_LIMIT).
      const outline = outlinesStep10(workflow.step10);
      addSection(10, (out) =>
        this.generateStep10Section(
          workflow.step10,
          out,
          workflow.step4,
          workflow.step3,
          workflow.step2,
          workflow.step8,
          workflow.step11,
          outline ? { outline: true } : undefined
        )
      );
    }
    if (workflow.step11) {
      addSection(11, (out) => this.generateStep11Section(workflow.step11, out));
    }
    if (workflow.step12) {
      addSection(12, (out) => this.generateStep12Section(workflow.step12, out, workflow.step4));
    }
    if (workflow.step13) {
      addSection(13, (out) =>
        this.generateStep13Section(workflow.step13, out, workflow.step3?.outcomes || [])
      );
    }
    // Step 14 is optional (it needs the cohort's instructor details), so it is printed only
    // once a syllabus has been generated; an unapproved one is labelled as such.
    if (workflow.step14?.generatedSections) {
      addSection(14, (out) => this.generateStep14Section(workflow, out));
    }

    // The contents page, on its own page after the title (the 21 September review, 6.7).
    sections.push({
      properties: {},
      children: this.createContentsPage([
        UNRESOLVED_HEADING,
        ...sectionBuilders.map(({ step }) => SECTION_HEADINGS[step]),
        ...(workflow.documentNotes?.length ? [DOCUMENT_NOTES_HEADING] : []),
      ]),
    });

    const sectionResults = await Promise.all(
      sectionBuilders.map(async ({ step, build }) => {
        reportProgress(
          `Step ${step}: ${stepNames[step]}`,
          `Formatting ${stepNames[step].toLowerCase()}...`
        );
        const children: any[] = [];
        await build(children);
        sectionsCompleted++;
        reportProgress(
          `Step ${step}: ${stepNames[step]}`,
          `✓ Step ${step} formatted (${sectionsCompleted}/${totalSections})`
        );
        return children;
      })
    );
    for (const children of sectionResults) {
      for (const child of children) contentChildren.push(child);
    }
    if (workflow.documentNotes?.length) {
      contentChildren.push(this.createH1(DOCUMENT_NOTES_HEADING));
      for (const { heading, text } of workflow.documentNotes) {
        if (heading) contentChildren.push(this.createH3(heading));
        contentChildren.push(...this.createFormattedParagraphs(text.split('\n')));
      }
    }

    // =========================================================================
    // FINALIZE DOCUMENT
    // =========================================================================
    reportProgress('Finalizing', 'Creating final document...');

    sections.push({
      properties: {},
      children: contentChildren,
    });

    const doc = new Document({
      sections,
    });

    reportProgress(
      'Complete',
      `✓ Document generation complete! (${sectionsCompleted}/${totalSections} sections)`
    );

    return await Packer.toBuffer(doc);
  }

  /**
   * Filter module-level step data to a single module by index
   */
  private filterStepForModule(stepData: any, moduleArrayKey: string, moduleIndex: number): any {
    const modules = stepData?.[moduleArrayKey];
    if (
      !Array.isArray(modules) ||
      !Number.isInteger(moduleIndex) ||
      moduleIndex < 0 ||
      moduleIndex >= modules.length
    ) {
      // Never fall back to the whole step: for a large programme that is a document too big
      // to build (the BBA's Step 10 needs about 1.9GB), requested as if it were one module.
      throw new RangeError(`No module at position ${moduleIndex} in ${moduleArrayKey}`);
    }
    return { ...stepData, [moduleArrayKey]: [modules[moduleIndex]] };
  }

  /**
   * Generate a standalone Word document for a single step
   */
  async generateStepDocument(
    workflow: WorkflowData,
    stepNumber: number,
    // `moduleScoped` marks a document built from one module's data by the caller (the Step 10
    // archive); `moduleIndex` filters to one module here. Either way its checks are the
    // module's own.
    options?: { moduleIndex?: number; moduleScoped?: boolean }
  ): Promise<Buffer> {
    // Office files are XML: a control character in the data makes the file corrupt. See xmlSafe.
    workflow = xmlSafeDeep(workflow);
    const STEP_TITLES: Record<number, string> = {
      1: 'Program Foundation',
      2: 'Competency Framework (KSC)',
      3: 'Program Learning Outcomes',
      4: 'Course Structure & MLOs',
      5: 'Academic Sources',
      6: 'Reading Lists',
      7: 'Assessment Package',
      8: 'Case Studies',
      9: 'Glossary',
      10: 'Lesson Plans',
      11: 'PowerPoint Decks',
      12: 'Assignment Packs',
      13: 'Summative Exam',
    };

    const stepTitle = STEP_TITLES[stepNumber] || `Step ${stepNumber}`;
    const step1 = workflow.step1 || {};
    const programTitle = step1.programTitle || workflow.projectName || 'Curriculum';

    // Build KSC map if needed for steps 3 and 4
    const kscMap =
      (stepNumber === 3 || stepNumber === 4) && workflow.step2
        ? this.buildKSCMap(workflow.step2)
        : new Map<string, string>();

    // For a per-module export (steps 10-12) label the cover with the ACTUAL
    // module's code/title, not its positional index — the module arrays can be
    // out of order, so "Module {index+1}" mislabelled files (a "Module 6" file
    // could contain Module 8's content).
    let moduleLabel = '';
    if (options?.moduleIndex !== undefined) {
      const arrKey = PER_MODULE_ARRAYS[stepNumber];
      const mod = arrKey
        ? ((workflow as any)[`step${stepNumber}`]?.[arrKey] || [])[options.moduleIndex]
        : undefined;
      const code = mod?.moduleCode || mod?.code || '';
      const title = mod?.moduleTitle || mod?.title || '';
      moduleLabel = [code, title].filter(Boolean).join(': ') || `Module ${options.moduleIndex + 1}`;
    }

    // Mini title page
    const titleSection = {
      properties: {},
      children: [
        new Paragraph({
          children: [
            new TextRun({
              text: programTitle,
              bold: true,
              size: 48,
              font: FONT_FAMILY,
              color: '1a365d',
            }),
          ],
          alignment: AlignmentType.CENTER,
          spacing: { before: 2000, after: 300 },
        }),
        new Paragraph({
          children: [
            new TextRun({
              text: stepTitle,
              size: 36,
              font: FONT_FAMILY,
              color: '4a5568',
            }),
          ],
          alignment: AlignmentType.CENTER,
          spacing: { after: 200 },
        }),
        ...(options?.moduleIndex !== undefined
          ? [
              new Paragraph({
                children: [
                  new TextRun({
                    text: moduleLabel,
                    size: 28,
                    font: FONT_FAMILY,
                    color: '718096',
                  }),
                ],
                alignment: AlignmentType.CENTER,
                spacing: { after: 200 },
              }),
            ]
          : []),
        new Paragraph({
          children: [
            new TextRun({
              text: `Generated: ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`,
              size: 20,
              font: FONT_FAMILY,
              color: '718096',
            }),
          ],
          alignment: AlignmentType.CENTER,
          spacing: { before: 1000 },
        }),
      ],
    };

    // Content section
    const stepKey = `step${stepNumber}` as keyof WorkflowData;
    let stepData = workflow[stepKey];

    if (!stepData) {
      // Return a document with just the title page if no data
      const doc = new Document({ sections: [titleSection] });
      return await Packer.toBuffer(doc);
    }

    const moduleScoped = options?.moduleIndex !== undefined || !!options?.moduleScoped;

    // Filter for module-level exports (steps 10-12)
    if (options?.moduleIndex !== undefined) {
      const arrayKey = PER_MODULE_ARRAYS[stepNumber];
      if (arrayKey) {
        stepData = this.filterStepForModule(stepData, arrayKey, options.moduleIndex);
      }
    }

    // Call the appropriate section generator.
    const renderStep = async (children: any[]) => {
      switch (stepNumber) {
        case 1:
          await this.generateStep1Section(stepData, children);
          break;
        case 2:
          await this.generateStep2Section(stepData, children);
          break;
        case 3:
          await this.generateStep3Section(stepData, children, kscMap);
          break;
        case 4:
          await this.generateStep4Section(stepData, children, kscMap, workflow.step1);
          break;
        case 5:
          await this.generateStep5Section(stepData, children, workflow.step4);
          break;
        case 6:
          await this.generateStep6Section(stepData, children, workflow.step4);
          break;
        case 7:
          await this.generateStep7Section(
            stepData,
            children,
            workflow.step4,
            (workflow as any).step1?.creditFramework,
            (workflow as any).assessmentRules
          );
          break;
        case 8:
          await this.generateStep8Section(stepData, children, workflow.step4);
          break;
        case 9:
          await this.generateStep9Section(stepData, children);
          break;
        case 10:
          await this.generateStep10Section(
            stepData,
            children,
            workflow.step4,
            workflow.step3,
            workflow.step2,
            workflow.step8,
            workflow.step11,
            { moduleScoped }
          );
          break;
        case 11:
          await this.generateStep11Section(stepData, children);
          break;
        case 12:
          await this.generateStep12Section(stepData, children, workflow.step4, {
            moduleScoped,
          });
          break;
        case 13:
          await this.generateStep13Section(stepData, children, workflow.step3?.outcomes || []);
          break;
      }
    };
    const contentChildren: any[] = [];
    await renderStep(contentChildren);

    const doc = new Document({
      sections: [titleSection, { properties: {}, children: contentChildren }],
    });

    return await Packer.toBuffer(doc);
  }
}

// Export singleton instance
export const wordExportService = new WordExportService();
