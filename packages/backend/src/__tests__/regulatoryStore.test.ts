import {
  fingerprintOf,
  formatOf,
  htmlText,
  nextDue,
  validRules,
} from '../services/regulatory/regulatoryStore';
import { urlKey } from '../services/regulatory/sourceLinks';

describe('regulatory knowledge base helpers', () => {
  it("compares an HTML page by its text, so menus and scripts don't count as a change", () => {
    const a =
      '<html><head><script>var t=1</script></head><body><nav>Menu A</nav><main><h1>Act</h1><p>60 credits = 1,680  hours.</p></main></body></html>';
    const b =
      '<html><head><script>var t=2</script></head><body><nav>Menu B</nav><main><h1>Act</h1><p>60 credits = 1,680 hours.</p></main></body></html>';
    expect(htmlText(a)).toBe('Act60 credits = 1,680 hours.');
    expect(fingerprintOf(Buffer.from(a), 'html')).toBe(fingerprintOf(Buffer.from(b), 'html'));
    const changed = b.replace('1,680', '1,600');
    expect(fingerprintOf(Buffer.from(changed), 'html')).not.toBe(
      fingerprintOf(Buffer.from(b), 'html')
    );
  });

  it('compares a PDF by its bytes', () => {
    expect(fingerprintOf(Buffer.from('%PDF-1 a'), 'pdf')).not.toBe(
      fingerprintOf(Buffer.from('%PDF-1 b'), 'pdf')
    );
  });

  it('reads the format from the content type or the URL', () => {
    expect(formatOf('application/pdf', 'https://x/y')).toBe('pdf');
    expect(formatOf('', 'https://x/act.pdf?v=2')).toBe('pdf');
    expect(formatOf('text/html; charset=utf-8', 'https://x/y')).toBe('html');
  });

  it('is due again six months after a check', () => {
    expect(nextDue(new Date('2026-11-30T00:00:00Z')).toISOString().slice(0, 10)).toBe('2027-05-30');
  });

  it('keeps only the rule names the spec lists', () => {
    expect(validRules(['hoursPerCredit', 'visa', 'madeUp'])).toEqual(['hoursPerCredit', 'visa']);
  });

  it('matches a source to its stored document whatever the scheme, www or trailing slash', () => {
    expect(urlKey('https://www.QAA.ac.uk/docs/x.pdf/')).toBe(urlKey('http://qaa.ac.uk/docs/x.pdf'));
    expect(urlKey('https://ecfr.gov/a?b=1')).not.toBe(urlKey('https://ecfr.gov/a?b=2'));
  });
});

import { manifestProblems } from '../services/regulatory/manifest';

describe('manifest checks', () => {
  const base = {
    code: 'NL',
    name: 'Netherlands',
    system: 'ects',
    authorities: [{ name: 'OCW', type: 'ministry' }],
  };
  it('accepts an official document tied to a listed authority', () => {
    expect(
      manifestProblems([
        {
          ...base,
          documents: [
            {
              authority: 'OCW',
              title: 'WHW',
              url: 'https://wetten.overheid.nl/x',
              rules: ['hoursPerCredit'],
            },
          ],
        },
      ])
    ).toEqual([]);
  });
  it('refuses Wikipedia, unknown authorities and unknown rules', () => {
    const problems = manifestProblems([
      {
        ...base,
        documents: [
          {
            authority: 'Someone',
            title: 'ECTS',
            url: 'https://en.wikipedia.org/wiki/ECTS',
            rules: ['madeUp'],
          },
        ],
      },
    ]).map((p) => p.problem);
    expect(problems).toEqual(
      expect.arrayContaining([
        'not an official source',
        'authority "Someone" is not in the jurisdiction\'s list',
        'unknown rules: madeUp',
      ])
    );
  });
});

import { currentUrl } from '../services/regulatory/regulatoryStore';

describe('eCFR dated URLs', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });
  it("swaps the pinned date for the title's latest, so a refresh sees amendments", async () => {
    global.fetch = jest.fn(async () => ({
      json: async () => ({ titles: [{ number: 34, up_to_date_as_of: '2027-05-28' }] }),
    })) as any;
    expect(
      await currentUrl(
        'https://www.ecfr.gov/api/versioner/v1/full/2026-11-20/title-34.xml?part=600&section=600.2'
      )
    ).toBe(
      'https://www.ecfr.gov/api/versioner/v1/full/2027-05-28/title-34.xml?part=600&section=600.2'
    );
    expect(await currentUrl('https://example.gov/x.pdf')).toBe('https://example.gov/x.pdf');
  });
});
