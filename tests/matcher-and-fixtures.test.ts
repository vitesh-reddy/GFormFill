import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { JSDOM } from 'jsdom';
import { formatPhone, resolveValueForMatch } from '../src/core/formatters';
import { matchAllQuestions } from '../src/core/matcher';
import { parseQuestions } from '../src/core/parser';
import { createRunner } from '../src/core/runner';
import { DEFAULT_SETTINGS, type Profile, type StoredConfig } from '../src/core/types';
import { buildBookmarkHtmlFile, buildBookmarkletUri, buildLiteBookmarkletUri } from '../src/mobile/build-bookmarklet';

// Strictly synthetic test profile (never copy real PII from assets/)
const TEST_PROFILE: Profile = {
  fullName: 'Aarav Kumar Test',
  shortName: 'Aarav Kumar',
  rollNo: 'S20990010001',
  gender: 'Male',
  phone: '+91 98765-43210',
  altPhone: '', // intentionally empty to verify primary phone NEVER leaks into Alternative Contact
  collegeEmail: 'aarav.test@iiits.in',
  personalEmail: 'aarav.test@gmail.com',
  yearOfStudy: '4',
  graduationYear: '2027',
  branch: 'CSE',
  collegeName: 'Test Institute of Information Technology',
  address: '123 Test Street, Sample City',
  currentLocation: 'Sample City',
  hostel: 'BH1',
  roomNo: '101',
  btechCgpa: '8.75',
  twelfthCgpa: '9.4',
  twelfthPercent: '94.2%',
  tenthCgpa: '9.8',
  tenthPercent: '97.0%',
  certifications: '',
  projects: 'Sample Compiler Project',
  interests: 'Systems and Web',
  publications: '',
};

function makeConfig(overrides?: Partial<StoredConfig>): StoredConfig {
  return {
    profile: { ...TEST_PROFILE, ...(overrides?.profile ?? {}) },
    settings: { ...DEFAULT_SETTINGS, ...(overrides?.settings ?? {}) },
    customAliases: overrides?.customAliases ? [...overrides.customAliases] : [],
  };
}

const HAS_ASSETS = ['gform1.html', 'gform2.html', 'gform3.html', 'gform4.html'].every((f) =>
  existsSync(resolve('assets', f))
);
const assetSkip = HAS_ASSETS ? false : 'local assets/gform1-4.html are gitignored';

function loadAssetDom(filename: string, options?: { stripDraft?: boolean }): JSDOM {
  const html = readFileSync(resolve('assets', filename), 'utf8');
  const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, {
    url: 'https://docs.google.com/forms/d/e/test/viewform',
  });
  if (options?.stripDraft) {
    const doc = dom.window.document;
    doc.querySelector('#mG61Hd')?.removeAttribute('data-draft-response');
    for (const h of doc.querySelectorAll<HTMLInputElement>('input[type="hidden"][name^="entry."]')) {
      h.value = '';
    }
    for (const el of doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) {
      el.removeAttribute('data-initial-value');
      if (el.type !== 'hidden') el.value = '';
    }
    for (const r of doc.querySelectorAll('[role="radio"][aria-checked="true"]')) {
      r.setAttribute('aria-checked', 'false');
    }
    for (const o of doc.querySelectorAll('[role="option"][aria-selected="true"]')) {
      o.setAttribute('aria-selected', 'false');
    }
  }
  return dom;
}

function matchMap(filename: string) {
  const dom = loadAssetDom(filename);
  const questions = parseQuestions(dom.window.document);
  const results = matchAllQuestions(questions);
  return {
    dom,
    questions,
    results,
    byTitle: (substr: string) =>
      results.find((r) => r.question.title.toLowerCase().includes(substr.toLowerCase())),
  };
}

async function flushTicks(): Promise<void> {
  await new Promise((r) => setTimeout(r, 30));
}

describe('Sample form fixture matching (disambiguation-first)', { skip: assetSkip }, () => {
  it('gform1.html matches identity, radio year (4th year), dropdown branch (CSE), and skips scholarship', () => {
    const { byTitle } = matchMap('gform1.html');
    assert.equal(byTitle('email checkbox')?.action, 'auto-fill');
    assert.equal(byTitle('full name')?.top?.matchKey, 'fullName');
    assert.equal(byTitle('full name')?.action, 'auto-fill');
    assert.equal(byTitle('roll no')?.top?.matchKey, 'rollNo');
    assert.equal(byTitle('gender')?.top?.matchKey, 'gender');
    assert.equal(byTitle('year')?.top?.matchKey, 'yearOfStudy');
    assert.equal(byTitle('branch')?.top?.matchKey, 'branch');
    assert.equal(byTitle('mobile no')?.top?.matchKey, 'phone');
    assert.equal(byTitle('scholarship')?.action, 'skip');
  });

  it('gform2.html matches identity, UG4 year, hostel/room, flags receipt upload, skips payment/arrival/consent', () => {
    const { byTitle } = matchMap('gform2.html');
    assert.equal(byTitle('email checkbox')?.action, 'auto-fill');
    assert.equal(byTitle('name')?.top?.matchKey, 'fullName');
    assert.equal(byTitle('phone no')?.top?.matchKey, 'phone');
    assert.equal(byTitle('roll no')?.top?.matchKey, 'rollNo');
    assert.equal(byTitle('year')?.top?.matchKey, 'yearOfStudy');
    assert.equal(byTitle('hostel and mess fee receipt')?.action, 'upload-reminder');
    assert.equal(byTitle('room no')?.top?.matchKey, 'roomNo');
    assert.equal(byTitle('transaction id')?.action, 'skip');
    assert.equal(byTitle('date of payment')?.action, 'skip');
    assert.equal(byTitle('arrival date')?.action, 'skip');
    assert.equal(byTitle('arrival time')?.action, 'skip');
    assert.equal(byTitle('consent')?.action, 'skip');
  });

  it('gform3.html distinguishes college vs personal email, primary vs alt phone, and academic scores', () => {
    const { byTitle } = matchMap('gform3.html');
    assert.equal(byTitle('roll number')?.top?.matchKey, 'rollNo');
    assert.equal(byTitle('name of the student')?.top?.matchKey, 'fullName');
    assert.equal(byTitle('gender')?.top?.matchKey, 'gender');
    assert.equal(byTitle('branch')?.top?.matchKey, 'branch');
    assert.equal(byTitle('personal email')?.top?.matchKey, 'personalEmail');
    assert.equal(byTitle('college email')?.top?.matchKey, 'collegeEmail');
    assert.equal(byTitle('contact number')?.top?.matchKey, 'phone');

    const alt = byTitle('alternative contact');
    assert.equal(alt?.top?.matchKey, 'altPhone');
    assert.notEqual(alt?.top?.matchKey, 'phone');

    assert.equal(byTitle('b.tech cgpa')?.top?.matchKey, 'btechCgpa');
    assert.equal(byTitle('12th')?.top?.matchKey, 'twelfthScore');
    assert.equal(byTitle('10th')?.top?.matchKey, 'tenthScore');
    assert.equal(byTitle('certifications')?.top?.matchKey, 'certifications');
    assert.equal(byTitle('certifications')?.question.asksNaIfNone, true);
    assert.equal(byTitle('major projects')?.top?.matchKey, 'projects');
    assert.equal(byTitle('areas of interest')?.top?.matchKey, 'interests');
    assert.equal(byTitle('publications')?.top?.matchKey, 'publications');
    assert.equal(byTitle('publications')?.question.asksNaIfNone, true);
    assert.equal(byTitle('upload resume')?.action, 'upload-reminder');
  });

  it('gform4.html handles built-in email, college name trap, text branch, passing year, and skips PG fields', () => {
    const { byTitle } = matchMap('gform4.html');
    assert.equal(byTitle('email')?.question.type, 'emailInput');
    assert.equal(byTitle('email')?.top?.matchKey, 'defaultEmail');
    assert.equal(byTitle('your full name')?.top?.matchKey, 'fullName');
    assert.equal(byTitle('contact mobile')?.top?.matchKey, 'phone');
    assert.equal(byTitle('residential address')?.top?.matchKey, 'address');
    assert.equal(byTitle('current location')?.top?.matchKey, 'currentLocation');

    // Critical traps
    assert.equal(byTitle('name of college')?.top?.matchKey, 'collegeName');
    assert.notEqual(byTitle('name of college')?.top?.matchKey, 'fullName');
    assert.equal(byTitle('branch of graduation')?.top?.matchKey, 'branch');
    assert.equal(byTitle('year of passing of graduation')?.top?.matchKey, 'graduationYear');
    assert.notEqual(byTitle('year of passing of graduation')?.top?.matchKey, 'yearOfStudy');
    assert.equal(byTitle('branch of post graduation')?.action, 'skip');
    assert.equal(byTitle('year of passing of post graduation')?.action, 'skip');
    assert.equal(byTitle('competitive programming')?.action, 'skip');
  });
});

describe('Formatting, validators, and @iiits.in checkbox gate', { skip: assetSkip }, () => {
  it('sanitizes phone numbers for 10-digit regex and numeric validators', () => {
    const { byTitle } = matchMap('gform3.html');
    const q = byTitle('contact number')!.question;
    assert.equal(formatPhone('+91 98765-43210', q), '9876543210');
  });

  it('resolves CGPA vs percent accurately and strips % for numeric validators', () => {
    const { byTitle } = matchMap('gform3.html');
    const q12 = byTitle('12th')!.question;
    const cgpaRes = resolveValueForMatch('twelfthScore', q12, TEST_PROFILE, {
      ...DEFAULT_SETTINGS,
      defaultScoreScale: 'cgpa',
    });
    assert.equal(cgpaRes?.value, '9.4');

    const pctRes = resolveValueForMatch('twelfthScore', q12, TEST_PROFILE, {
      ...DEFAULT_SETTINGS,
      defaultScoreScale: 'percent',
    });
    assert.equal(pctRes?.value, '94.2');

    // Range <= 10 must never accept a percentage > 10
    const qCgpaOnly = {
      ...q12,
      validation: { kind: 'range' as const, min: 0, max: 10 },
    };
    const onlyPctProfile: Profile = { twelfthPercent: '94.2%' };
    assert.equal(resolveValueForMatch('twelfthScore', qCgpaOnly, onlyPctProfile, DEFAULT_SETTINGS), null);
  });

  it('fills NA for empty optional "Write NA if none" fields when enabled', async () => {
    const dom = loadAssetDom('gform3.html');
    const runner = createRunner({ root: dom.window.document, config: makeConfig(), observe: false });
    await runner.run();

    const qs = parseQuestions(dom.window.document);
    const certInput = qs.find((q) => q.title === 'Certifications')!.control as HTMLTextAreaElement;
    const pubInput = qs.find((q) => q.title === 'Publications')!.control as HTMLTextAreaElement;
    const altInput = qs.find((q) => q.title === 'Alternative Contact number')!.control as HTMLInputElement;

    assert.equal(certInput.value, 'NA');
    assert.equal(pubInput.value, 'NA');
    assert.equal(altInput.value, ''); // empty altPhone stays blank, NEVER primary phone
  });

  it('checks email checkbox ONLY when active account is @iiits.in, never for @gmail.com', async () => {
    // 1. Institutional account
    const domCollege = loadAssetDom('gform1.html');
    const rCollege = createRunner({ root: domCollege.window.document, config: makeConfig(), observe: false });
    const reportCollege = await rCollege.run();
    assert.equal(reportCollege.isCollegeAccount, true);
    const cbCollege = domCollege.window.document.querySelector('[role="checkbox"][jsname="MPu53c"]')!;
    assert.equal(cbCollege.getAttribute('aria-checked'), 'true');

    // 2. Personal Gmail account: uncheck checkbox first and swap account metadata
    const domGmail = loadAssetDom('gform2.html');
    const doc = domGmail.window.document;
    for (const el of doc.querySelectorAll('[data-user-email-address]')) {
      el.setAttribute('data-user-email-address', 'personal.user@gmail.com');
    }
    const eb = doc.querySelector('span.EbMsme');
    if (eb) eb.textContent = 'personal.user@gmail.com';
    const cbGmail = doc.querySelector('[role="checkbox"][jsname="MPu53c"]')!;
    cbGmail.setAttribute('aria-checked', 'false');

    let clicked = false;
    cbGmail.addEventListener('click', () => {
      clicked = true;
    });

    const rGmail = createRunner({ root: doc, config: makeConfig(), observe: false });
    const reportGmail = await rGmail.run();
    assert.equal(reportGmail.isCollegeAccount, false);
    assert.equal(clicked, false);
    assert.equal(cbGmail.getAttribute('aria-checked'), 'false');
  });

  it('defaults generic Email input on gform4.html to college email', async () => {
    const dom = loadAssetDom('gform4.html');
    const runner = createRunner({ root: dom.window.document, config: makeConfig(), observe: false });
    await runner.run();

    const emailInput = dom.window.document.querySelector<HTMLInputElement>(
      'input[type="email"][autocomplete="email"]'
    )!;
    assert.equal(emailInput.value, TEST_PROFILE.collegeEmail);

    const collegeInput = parseQuestions(dom.window.document).find((q) =>
      q.title.includes('Name of college')
    )!.control as HTMLInputElement;
    assert.equal(collegeInput.value, TEST_PROFILE.collegeName);
  });
});

describe('Inline suggestions on user clear, uncertainty, and Always pin', () => {
  it('shows college + personal email chips when user clears built-in Email, and applies clicked chip', { skip: assetSkip }, async () => {
    const dom = loadAssetDom('gform4.html');
    const doc = dom.window.document;
    const runner = createRunner({ root: doc, config: makeConfig(), observe: false });
    await runner.run();

    const emailInput = doc.querySelector<HTMLInputElement>('input[type="email"][autocomplete="email"]')!;
    assert.equal(emailInput.value, TEST_PROFILE.collegeEmail);

    // User clears the auto-filled field
    emailInput.value = '';
    emailInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));

    const item = emailInput.closest('[role="listitem"]')!;
    const host = item.querySelector('[data-gf-ui]')!;
    assert.ok(host, 'expected inline suggestion host after clearing auto-filled field');
    const root = host.shadowRoot ?? host;
    const buttons = Array.from(root.querySelectorAll('button')).filter(
      (b) => !b.classList.contains('dismiss')
    );
    const texts = buttons.map((b) => b.textContent ?? '');
    assert.ok(texts.some((t) => t.includes(TEST_PROFILE.collegeEmail!)));
    assert.ok(texts.some((t) => t.includes(TEST_PROFILE.personalEmail!)));

    // Click personal email chip
    const personalBtn = buttons.find((b) => b.textContent?.includes(TEST_PROFILE.personalEmail!))!;
    personalBtn.click();
    await flushTicks();

    assert.equal(emailInput.value, TEST_PROFILE.personalEmail);
    const appliedHost = item.querySelector('[data-gf-ui]')!;
    assert.ok(appliedHost, 'expected Filled by GForm Autofill bar after picking chip');
    assert.ok(((appliedHost.shadowRoot ?? appliedHost).textContent ?? '').includes('Filled by GForm Autofill'));
  });

  it('shows Full Name + Short Name chips when user clears auto-filled Full Name', { skip: assetSkip }, async () => {
    const dom = loadAssetDom('gform1.html', { stripDraft: true });
    const doc = dom.window.document;
    const runner = createRunner({ root: doc, config: makeConfig(), observe: false });
    await runner.run();

    const fullNameQ = parseQuestions(doc).find((q) => q.title === 'Full Name')!;
    const input = fullNameQ.control as HTMLInputElement;
    assert.equal(input.value, TEST_PROFILE.fullName);

    input.value = '';
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));

    const host = fullNameQ.element.querySelector('[data-gf-ui]')!;
    assert.ok(host);
    const text = (host.shadowRoot ?? host).textContent ?? '';
    assert.ok(text.includes(TEST_PROFILE.fullName!));
    assert.ok(text.includes(TEST_PROFILE.shortName!));
  });

  it('shows suggestion chip when an auto-filled radio selection is cleared', { skip: assetSkip }, async () => {
    const dom = loadAssetDom('gform2.html', { stripDraft: true });
    const doc = dom.window.document;
    const yearRadio = doc.querySelector<HTMLElement>('[role="radio"][data-value="UG4"]')!;
    yearRadio.addEventListener('click', () => yearRadio.setAttribute('aria-checked', 'true'));
    const runner = createRunner({ root: doc, config: makeConfig(), observe: false });
    await runner.run();

    const yearQ = parseQuestions(doc).find((q) => q.title === 'Year')!;
    const checked = yearQ.element.querySelector('[role="radio"][aria-checked="true"]')!;
    checked.setAttribute('aria-checked', 'false');
    await flushTicks();

    assert.equal(yearQ.element.getAttribute('data-gf-state'), 'cleared-by-user');
    assert.ok(yearQ.element.querySelector('[data-gf-ui]'));
  });

  it('shows uncertain suggestion chips and persists custom alias via Always pin', async () => {
    const dom = new JSDOM(
      `<!doctype html><html><body>
        <form id="mG61Hd">
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[1,&quot;Candidate Contact Details Info&quot;,null,0,[[11,null,true,null,null,null,null,null,null,null,[]]],null,null,null,null,null,null,[null,&quot;Candidate Contact Details Info&quot;]]]'>
              <div class="geS5n"><input type="text" jsname="YPqjbf" value=""></div>
            </div>
          </div>
        </form>
      </body></html>`,
      { url: 'https://docs.google.com/forms/d/e/test/viewform' }
    );
    const doc = dom.window.document;
    const saved: Array<{ title: string; key: string }> = [];

    const runner = createRunner({
      root: doc,
      config: makeConfig(),
      observe: false,
      onSaveAlias: (normalizedTitle, fieldKey) => {
        saved.push({ title: normalizedTitle, key: fieldKey });
      },
    });
    const report = await runner.run();
    assert.equal(report.suggestions, 1);

    const input = doc.querySelector<HTMLInputElement>('input')!;
    assert.equal(input.value, ''); // must NOT blindly auto-fill uncertain question

    const host = doc.querySelector('[data-gf-ui]')!;
    assert.ok(host);
    const pinBtn = (host.shadowRoot ?? host).querySelector<HTMLButtonElement>('button.pin')!;
    assert.ok(pinBtn);
    pinBtn.click();
    await flushTicks();

    assert.equal(saved.length, 1);
    assert.equal(saved[0].title, 'candidate contact details info');
    assert.equal(saved[0].key, 'phone');
    assert.equal(input.value, TEST_PROFILE.phone);
  });

  it('enforces one-to-one conflict guard on duplicate exact questions', () => {
    const dom = new JSDOM(
      `<!doctype html><html><body>
        <form id="mG61Hd">
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[1,&quot;Roll No&quot;,null,0,[[11,null,true,null,null,null,null,null,null,null,[]]]]]'>
              <div class="geS5n"><input type="text" jsname="YPqjbf"></div>
            </div>
          </div>
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[2,&quot;Roll No&quot;,null,0,[[12,null,true,null,null,null,null,null,null,null,[]]]]]'>
              <div class="geS5n"><input type="text" jsname="YPqjbf"></div>
            </div>
          </div>
        </form>
      </body></html>`
    );
    const qs = parseQuestions(dom.window.document);
    const res = matchAllQuestions(qs);
    assert.equal(res[0].action, 'auto-fill');
    assert.equal(res[1].action, 'uncertain');
  });

  it('tolerates minor typos (edit distance <= 1 on tokens >= 5 chars)', () => {
    const dom = new JSDOM(
      `<!doctype html><html><body>
        <form id="mG61Hd">
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[1,&quot;Moblile Number&quot;,null,0,[[11,null,true,null,null,null,null,null,null,null,[]]]]]'>
              <div class="geS5n"><input type="text" jsname="YPqjbf"></div>
            </div>
          </div>
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[2,&quot;Residntial Adress&quot;,null,1,[[12,null,true,null,null,null,null,null,null,null,[]]]]]'>
              <div class="geS5n"><textarea jsname="YPqjbf"></textarea></div>
            </div>
          </div>
        </form>
      </body></html>`
    );
    const qs = parseQuestions(dom.window.document);
    const res = matchAllQuestions(qs);
    assert.equal(res[0].top?.matchKey, 'phone');
    assert.equal(res[1].top?.matchKey, 'address');
  });
});

describe('Comprehensive field coverage, derivations, and live-form bug fixes', () => {
  it('matches Course (B.Tech/M.Tech/MS) checkbox and Discipline/Stream radio without parenthetical traps', () => {
    const dom = new JSDOM(
      `<!doctype html><html><body>
        <form id="mG61Hd">
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[1,&quot;Course (B.Tech/M.Tech/MS)&quot;,null,4,[[11,[[&quot;B.Tech&quot;]],true,null,null,null,null,null,null,null,[]]],null,null,null,null,null,null,[null,&quot;Course (B.Tech/M.Tech/MS)&quot;]]]'>
              <div class="geS5n">
                <label><div role="checkbox" data-answer-value="B.Tech" aria-label="B.Tech" aria-checked="false"></div><span>B.Tech</span></label>
              </div>
            </div>
          </div>
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[2,&quot;Discipline/Stream&quot;,null,2,[[12,[[&quot;CSE&quot;],[&quot;ECE&quot;],[&quot;AI &amp; DS&quot;]],true,null,null,null,null,null,null,null,[]]],null,null,null,null,null,null,[null,&quot;Discipline/Stream&quot;]]]'>
              <div class="geS5n">
                <div role="radiogroup">
                  <label><div role="radio" data-value="CSE" aria-label="CSE" aria-checked="false"></div><span>CSE</span></label>
                  <label><div role="radio" data-value="ECE" aria-label="ECE" aria-checked="false"></div><span>ECE</span></label>
                  <label><div role="radio" data-value="AI & DS" aria-label="AI & DS" aria-checked="false"></div><span>AI &amp; DS</span></label>
                </div>
              </div>
            </div>
          </div>
        </form>
      </body></html>`,
      { url: 'https://docs.google.com/forms/d/e/test/viewform' }
    );
    const qs = parseQuestions(dom.window.document);
    const res = matchAllQuestions(qs);
    assert.equal(res[0].top?.matchKey, 'course');
    assert.equal(res[0].action, 'auto-fill');
    assert.equal(res[1].top?.matchKey, 'branch');
    assert.equal(res[1].action, 'auto-fill');
  });

  it('never paints green border when radio/checkbox refuses to flip aria-checked, and checks it when click succeeds', async () => {
    // Case A: Radio does NOT flip aria-checked -> must NOT be marked auto-filled
    const domFail = new JSDOM(
      `<!doctype html><html><body>
        <form id="mG61Hd">
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[2,&quot;Discipline/Stream&quot;,null,2,[[12,[[&quot;CSE&quot;],[&quot;ECE&quot;]],true]]]]'>
              <div class="geS5n"><div role="radiogroup">
                <div role="radio" data-value="CSE" aria-checked="false"></div>
                <div role="radio" data-value="ECE" aria-checked="false"></div>
              </div></div>
            </div>
          </div>
        </form>
      </body></html>`
    );
    const rFail = createRunner({
      root: domFail.window.document,
      config: makeConfig({ profile: { ...TEST_PROFILE, branch: 'CSE' } }),
      observe: false,
    });
    const repFail = await rFail.run();
    assert.equal(repFail.autoFilled, 0);
    assert.notEqual(
      domFail.window.document.querySelector('[role="listitem"]')!.getAttribute('data-gf-state'),
      'auto-filled'
    );

    // Case B: Radio flips on mousedown+mouseup+click (simulating real Google Forms Wiz) -> auto-filled!
    const domOk = new JSDOM(
      `<!doctype html><html><body>
        <form id="mG61Hd">
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[2,&quot;Discipline/Stream&quot;,null,2,[[12,[[&quot;CSE&quot;],[&quot;ECE&quot;]],true]]]]'>
              <div class="geS5n"><div role="radiogroup">
                <div role="radio" data-value="CSE" aria-checked="false"></div>
                <div role="radio" data-value="ECE" aria-checked="false"></div>
              </div></div>
            </div>
          </div>
        </form>
      </body></html>`
    );
    const cse = domOk.window.document.querySelector('[data-value="CSE"]')!;
    let sawMouseDown = false;
    cse.addEventListener('mousedown', () => { sawMouseDown = true; });
    cse.addEventListener('click', () => {
      if (sawMouseDown) cse.setAttribute('aria-checked', 'true');
    });

    const rOk = createRunner({
      root: domOk.window.document,
      config: makeConfig({ profile: { ...TEST_PROFILE, branch: 'CSE' } }),
      observe: false,
    });
    const repOk = await rOk.run();
    assert.equal(repOk.autoFilled, 1);
    assert.equal(cse.getAttribute('aria-checked'), 'true');
  });

  it('derives First/Middle/Last Name from Full Name, Full Name from split names, and uppercases BLOCK letters', async () => {
    const dom = new JSDOM(
      `<!doctype html><html><body>
        <form id="mG61Hd">
          <div class="Qr7Oae" role="listitem"><div jsmodel="CP1oW" data-params='%.@.[1,&quot;First Name / Given Name&quot;,null,0,[[11,null,true]]]]'><div class="geS5n"><input type="text" jsname="YPqjbf"></div></div></div>
          <div class="Qr7Oae" role="listitem"><div jsmodel="CP1oW" data-params='%.@.[2,&quot;Middle Name&quot;,null,0,[[12,null,false]]]]'><div class="geS5n"><input type="text" jsname="YPqjbf"></div></div></div>
          <div class="Qr7Oae" role="listitem"><div jsmodel="CP1oW" data-params='%.@.[3,&quot;Last Name / Surname&quot;,null,0,[[13,null,true]]]]'><div class="geS5n"><input type="text" jsname="YPqjbf"></div></div></div>
          <div class="Qr7Oae" role="listitem"><div jsmodel="CP1oW" data-params='%.@.[4,&quot;Full Name (in BLOCK letters)&quot;,null,0,[[14,null,true]]]]'><div class="geS5n"><input type="text" jsname="YPqjbf"></div></div></div>
          <div class="Qr7Oae" role="listitem"><div jsmodel="CP1oW" data-params='%.@.[5,&quot;First and Last Name&quot;,null,0,[[15,null,true]]]]'><div class="geS5n"><input type="text" jsname="YPqjbf"></div></div></div>
        </form>
      </body></html>`
    );
    const runner = createRunner({ root: dom.window.document, config: makeConfig(), observe: false });
    await runner.run();
    const qs = parseQuestions(dom.window.document);
    assert.equal((qs[0].control as HTMLInputElement).value, 'Aarav');
    assert.equal((qs[1].control as HTMLInputElement).value, 'Kumar');
    assert.equal((qs[2].control as HTMLInputElement).value, 'Test');
    assert.equal((qs[3].control as HTMLInputElement).value, 'AARAV KUMAR TEST');
    // Note: duplicate fullName downgrades the 2nd exact fullName to uncertain by one-to-one guard
    const matches = matchAllQuestions(qs);
    assert.equal(matches[4].top?.matchKey, 'fullName');

    // Reverse derivation: fullName assembled from firstName + lastName
    const qFull = { ...qs[3], asksUppercase: false };
    const rev = resolveValueForMatch(
      'fullName',
      qFull,
      { firstName: 'Riya', middleName: 'S', lastName: 'Verma' },
      DEFAULT_SETTINGS
    );
    assert.equal(rev?.value, 'Riya S Verma');
  });

  it('infers branch from option overlap even on a completely unknown label (uncertain suggestion)', () => {
    const dom = new JSDOM(
      `<!doctype html><html><body>
        <form id="mG61Hd">
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[1,&quot;Please pick one option&quot;,null,2,[[11,[[&quot;CSE&quot;],[&quot;ECE&quot;],[&quot;AI &amp; DS&quot;]],true]]]]'>
              <div class="geS5n"><div role="radiogroup">
                <div role="radio" data-value="CSE" aria-checked="false"></div>
                <div role="radio" data-value="ECE" aria-checked="false"></div>
                <div role="radio" data-value="AI & DS" aria-checked="false"></div>
              </div></div>
            </div>
          </div>
        </form>
      </body></html>`
    );
    const qs = parseQuestions(dom.window.document);
    const res = matchAllQuestions(qs);
    assert.equal(res[0].action, 'uncertain');
    assert.equal(res[0].top?.matchKey, 'branch');
  });

  it('prevents input blur on chip mousedown, keeps green band after chip click, and re-suggests on second clear', { skip: assetSkip }, async () => {
    const dom = loadAssetDom('gform2.html', { stripDraft: true });
    const doc = dom.window.document;
    const runner = createRunner({ root: doc, config: makeConfig(), observe: false });
    await runner.run();

    const phoneQ = parseQuestions(doc).find((q) => q.title === 'Phone No')!;
    const input = phoneQ.control as HTMLInputElement;
    assert.equal(phoneQ.element.getAttribute('data-gf-state'), 'auto-filled');

    // 1. User clears the value -> suggestion strip appears
    input.value = '';
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    assert.equal(phoneQ.element.getAttribute('data-gf-state'), 'cleared-by-user');

    const host = phoneQ.element.querySelector('[data-gf-ui]')!;
    const chipBtn = (host.shadowRoot ?? host).querySelector<HTMLButtonElement>('button:not(.dismiss)')!;
    assert.ok(chipBtn);

    // 2. mousedown on chip MUST call preventDefault() so the required input does not blur & shift layout!
    const md = new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true });
    chipBtn.dispatchEvent(md);
    assert.equal(md.defaultPrevented, true, 'mousedown on suggestion chip must prevent blur');

    // 3. Click chip -> value fills AND "Filled by GForm Autofill" bar + Reset button are restored (no left border band)!
    chipBtn.click();
    await flushTicks();
    assert.equal(input.value, TEST_PROFILE.phone);
    assert.equal(phoneQ.element.getAttribute('data-gf-state'), 'auto-filled');
    const filledHost = phoneQ.element.querySelector('[data-gf-ui]')!;
    assert.ok(filledHost, 'expected Filled by GForm Autofill bar after clicking chip');
    assert.ok(((filledHost.shadowRoot ?? filledHost).textContent ?? '').includes('Filled by GForm Autofill'));
    const card = phoneQ.element.querySelector<HTMLElement>('.geS5n') ?? phoneQ.element;
    assert.equal(card.style.borderLeft, '', 'left border band should be replaced by inline text badge');

    // 4. Clearing a second time brings suggestions right back!
    input.value = '';
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    assert.equal(phoneQ.element.getAttribute('data-gf-state'), 'cleared-by-user');
    assert.ok(phoneQ.element.querySelector('[data-gf-ui]'));
  });

  it('matches varied labels and widget types for core college fields only (no bloat)', () => {
    const dom = new JSDOM(
      `<!doctype html><html><body>
        <form id="mG61Hd">
          <div class="Qr7Oae" role="listitem"><div jsmodel="CP1oW" data-params='%.@.[1,&quot;Student ID / Reg. No.&quot;,null,0,[[11,null,true]]]]'><div class="geS5n"><input type="text" jsname="YPqjbf"></div></div></div>
          <div class="Qr7Oae" role="listitem"><div jsmodel="CP1oW" data-params='%.@.[2,&quot;Academic Program&quot;,null,3,[[12,[[&quot;B.Tech&quot;],[&quot;M.Tech&quot;]],true]]]]'><div class="geS5n"><div role="listbox"></div></div></div></div>
          <div class="Qr7Oae" role="listitem"><div jsmodel="CP1oW" data-params='%.@.[3,&quot;Department / Major&quot;,null,2,[[13,[[&quot;CSE&quot;],[&quot;ECE&quot;]],true]]]]'><div class="geS5n"><div role="radiogroup"></div></div></div></div>
          <div class="Qr7Oae" role="listitem"><div jsmodel="CP1oW" data-params='%.@.[4,&quot;Official Mail ID&quot;,null,0,[[14,null,true]]]]'><div class="geS5n"><input type="text" jsname="YPqjbf"></div></div></div>
          <div class="Qr7Oae" role="listitem"><div jsmodel="CP1oW" data-params='%.@.[5,&quot;Blood Group&quot;,null,0,[[15,null,false]]]]'><div class="geS5n"><input type="text" jsname="YPqjbf"></div></div></div>
          <div class="Qr7Oae" role="listitem"><div jsmodel="CP1oW" data-params='%.@.[6,&quot;Nationality&quot;,null,0,[[16,null,false]]]]'><div class="geS5n"><input type="text" jsname="YPqjbf"></div></div></div>
        </form>
      </body></html>`
    );
    const qs = parseQuestions(dom.window.document);
    const res = matchAllQuestions(qs);
    assert.equal(res[0].top?.matchKey, 'rollNo');
    assert.equal(res[1].top?.matchKey, 'course');
    assert.equal(res[2].top?.matchKey, 'branch');
    assert.equal(res[3].top?.matchKey, 'collegeEmail');
    assert.equal(res[4].action, 'skip'); // no bloated irrelevant fields
    assert.equal(res[5].action, 'skip');
  });

  it('selects Google Forms dropdown strictly from async V68bde popup (never clicks dead d9BH4c option)', async () => {
    const dom = new JSDOM(
      `<!doctype html><html><body>
        <form id="mG61Hd">
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[1,&quot;Year&quot;,null,3,[[11,[[&quot;UG3&quot;],[&quot;UG4&quot;]],true]]]]'>
              <div class="geS5n">
                <div role="listbox" aria-expanded="false" jsname="W85ice">
                  <div jsname="LgbsSe" role="presentation">
                    <div jsname="d9BH4c" role="presentation">
                      <div role="option" jsname="wQNmvb" data-value="" aria-selected="true">Choose</div>
                      <div role="option" jsname="wQNmvb" data-value="UG3" aria-selected="false">UG3</div>
                      <div role="option" jsname="wQNmvb" data-value="UG4" aria-selected="false">UG4</div>
                    </div>
                  </div>
                  <div jsname="V68bde" role="presentation" style="display:none;"></div>
                </div>
              </div>
            </div>
          </div>
        </form>
      </body></html>`
    );
    const doc = dom.window.document;
    const listbox = doc.querySelector<HTMLElement>('[role="listbox"]')!;
    const trigger = doc.querySelector<HTMLElement>('[jsname="LgbsSe"]')!;
    const display = doc.querySelector<HTMLElement>('[jsname="d9BH4c"]')!;
    const popup = doc.querySelector<HTMLElement>('[jsname="V68bde"]')!;

    let deadStaticOptionClicked = false;
    display.querySelector('[data-value="UG4"]')!.addEventListener('click', () => {
      deadStaticOptionClicked = true;
    });

    // Simulate real Google Forms async popup clone (populates V68bde after 60ms)
    trigger.addEventListener('click', () => {
      listbox.setAttribute('aria-expanded', 'true');
      setTimeout(() => {
        popup.style.display = 'block';
        popup.innerHTML =
          '<div role="option" jsname="wQNmvb" data-value="UG3">UG3</div>' +
          '<div role="option" jsname="wQNmvb" data-value="UG4">UG4</div>';
        popup.querySelector('[data-value="UG4"]')!.addEventListener('click', () => {
          display.querySelector('[data-value=""]')!.setAttribute('aria-selected', 'false');
          display.querySelector('[data-value="UG4"]')!.setAttribute('aria-selected', 'true');
          popup.style.display = 'none';
          popup.innerHTML = '';
          listbox.setAttribute('aria-expanded', 'false');
        });
      }, 60);
    });

    const runner = createRunner({
      root: doc,
      config: makeConfig({ profile: { ...TEST_PROFILE, yearOfStudy: '4' } }),
      observe: true,
    });
    const report = await runner.run();
    runner.destroy();

    assert.equal(deadStaticOptionClicked, false, 'must NEVER click inert static d9BH4c option');
    assert.equal(report.autoFilled, 1);
    assert.equal(display.querySelector('[data-value="UG4"]')!.getAttribute('aria-selected'), 'true');
    assert.equal(listbox.getAttribute('aria-expanded'), 'false');
  });

  it('never overrides saved cloud-draft values on reload (even if DOM appears empty before restore)', async () => {
    const dom = new JSDOM(
      `<!doctype html><html><body>
        <form id="mG61Hd" data-draft-response='%.@.&quot;&quot;,1,2,null,&quot;123&quot;,null,[[null,null,[&quot;AI&amp;DS&quot;],false,null,null,1340469808],[null,null,[&quot;9999999999&quot;],false,null,null,413331226]]]'>
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[1,&quot;Branch&quot;,null,3,[[1340469808,[[&quot;CSE&quot;],[&quot;ECE&quot;],[&quot;AI&amp;DS&quot;]],true]]]]'>
              <div class="geS5n">
                <div role="listbox" aria-expanded="false" jsname="W85ice">
                  <div jsname="LgbsSe"><div jsname="d9BH4c">
                    <div role="option" jsname="wQNmvb" data-value="" aria-selected="true">Choose</div>
                    <div role="option" jsname="wQNmvb" data-value="CSE" aria-selected="false">CSE</div>
                    <div role="option" jsname="wQNmvb" data-value="AI&DS" aria-selected="false">AI&amp;DS</div>
                  </div></div>
                  <div jsname="V68bde" style="display:none;"></div>
                </div>
              </div>
            </div>
          </div>
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[2,&quot;Phone No&quot;,null,0,[[413331226,null,true]]]]'>
              <div class="geS5n"><input type="text" jsname="YPqjbf" value=""></div>
            </div>
          </div>
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[3,&quot;Roll No&quot;,null,0,[[999999,null,true]]]]'>
              <div class="geS5n"><input type="text" jsname="YPqjbf" value=""></div>
            </div>
          </div>
        </form>
      </body></html>`
    );
    const doc = dom.window.document;
    let branchClicked = false;
    doc.querySelector('[jsname="LgbsSe"]')!.addEventListener('click', () => {
      branchClicked = true;
    });

    const qsBefore = parseQuestions(doc);
    assert.equal(qsBefore[0].hasSavedValue, true, 'Branch draft entryId must be detected');
    assert.equal(qsBefore[1].hasSavedValue, true, 'Phone draft entryId must be detected');
    assert.equal(qsBefore[2].hasSavedValue, false, 'Empty Roll No should still auto-fill');

    const runner = createRunner({ root: doc, config: makeConfig(), observe: false });
    await runner.run();

    assert.equal(branchClicked, false, 'must NOT open/override drafted Branch dropdown');
    assert.equal((qsBefore[1].control as HTMLInputElement).value, '', 'must NOT overwrite drafted Phone');
    assert.equal((qsBefore[2].control as HTMLInputElement).value, TEST_PROFILE.rollNo, 'must fill un-drafted Roll No');
  });

  it('animates progressive text fill cleanly with multiple input events and live status pill without triggering clear', { skip: assetSkip }, async () => {
    const dom = loadAssetDom('gform4.html');
    const doc = dom.window.document;
    const nameQ = parseQuestions(doc).find((q) => q.title === 'Your Full Name')!;
    const input = nameQ.control as HTMLInputElement;
    const seen: string[] = [];
    input.addEventListener('input', () => seen.push(input.value));

    const runner = createRunner({
      root: doc,
      config: makeConfig(),
      observe: false,
      animate: true,
    });
    const report = await runner.run();
    assert.ok(report.autoFilled >= 1);
    assert.equal(input.value, TEST_PROFILE.fullName);
    assert.ok(seen.length >= 3, `expected progressive input chunks, got ${seen.length}`);
    assert.equal(nameQ.element.getAttribute('data-gf-state'), 'auto-filled');
    assert.ok(doc.querySelector('[data-gf-ui="status"]'), 'expected live status pill during/after animated fill');
    runner.destroy();
  });

  it('supports per-field Reset and global resetPage without touching manual/drafted fields, using "Suggestions:" copy', { skip: assetSkip }, async () => {
    const dom = loadAssetDom('gform4.html');
    const doc = dom.window.document;
    // Simulate a pre-existing manual answer on Current location (must NOT be cleared by resetPage!)
    const locQ = parseQuestions(doc).find((q) => q.title.toLowerCase().includes('current location'))!;
    (locQ.control as HTMLInputElement).value = 'My Manual City';

    const runner = createRunner({ root: doc, config: makeConfig(), observe: false });
    const initial = await runner.run();
    assert.ok(initial.autoFilled >= 2);

    // 1. Check per-field "Filled by GForm Autofill" bar + Reset button on Your Full Name
    const nameQ = parseQuestions(doc).find((q) => q.title === 'Your Full Name')!;
    const nameHost = nameQ.element.querySelector('[data-gf-ui]')!;
    const nameRoot = nameHost.shadowRoot ?? nameHost;
    assert.ok((nameRoot.textContent ?? '').includes('Filled by GForm Autofill'));
    const resetBtn = nameRoot.querySelector<HTMLButtonElement>('button.reset')!;
    assert.ok(resetBtn);

    resetBtn.click();
    await flushTicks();
    assert.equal((nameQ.control as HTMLInputElement).value, '');
    assert.equal(nameQ.element.getAttribute('data-gf-state'), 'cleared-by-user');
    const suggHost = nameQ.element.querySelector('[data-gf-ui]')!;
    assert.ok(((suggHost.shadowRoot ?? suggHost).textContent ?? '').includes('Suggestions:'));

    // 2. Global resetPage clears remaining auto-filled fields on this page, NOT manual Current location
    const afterReset = await runner.resetPage();
    assert.equal(afterReset.autoFilled, 0);
    const phoneQ = parseQuestions(doc).find((q) => q.title === 'Contact Mobile')!;
    assert.equal((phoneQ.control as HTMLInputElement).value, '');
    assert.equal((locQ.control as HTMLInputElement).value, 'My Manual City');
  });

  it('resetPage clears draft-restored dropdown matching profile via V68bde "Choose", keeps custom answer untouched', async () => {
    const dom = new JSDOM(
      `<!doctype html><html><body>
        <form id="mG61Hd">
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[1,&quot;Branch&quot;,null,3,[[11,[[&quot;CSE&quot;],[&quot;ECE&quot;]],true]]]]'>
              <div class="geS5n">
                <div role="listbox" aria-expanded="false" jsname="W85ice">
                  <div jsname="LgbsSe"><div jsname="d9BH4c">
                    <div role="option" jsname="wQNmvb" data-value="" aria-selected="false">Choose</div>
                    <div role="option" jsname="wQNmvb" data-value="CSE" aria-selected="true">CSE</div>
                    <div role="option" jsname="wQNmvb" data-value="ECE" aria-selected="false">ECE</div>
                  </div></div>
                  <div jsname="V68bde" style="display:none;"></div>
                </div>
              </div>
            </div>
          </div>
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[2,&quot;Phone No&quot;,null,0,[[12,null,true]]]]'>
              <div class="geS5n"><input type="text" jsname="YPqjbf" value="1111111111"></div>
            </div>
          </div>
        </form>
      </body></html>`
    );
    const doc = dom.window.document;
    const listbox = doc.querySelector<HTMLElement>('[role="listbox"]')!;
    const trigger = doc.querySelector<HTMLElement>('[jsname="LgbsSe"]')!;
    const display = doc.querySelector<HTMLElement>('[jsname="d9BH4c"]')!;
    const popup = doc.querySelector<HTMLElement>('[jsname="V68bde"]')!;

    trigger.addEventListener('click', () => {
      listbox.setAttribute('aria-expanded', 'true');
      setTimeout(() => {
        popup.style.display = 'block';
        popup.innerHTML =
          '<div role="option" jsname="wQNmvb" data-value="">Choose</div>' +
          '<div role="option" jsname="wQNmvb" data-value="CSE">CSE</div>';
        popup.querySelector('[data-value=""]')!.addEventListener('click', () => {
          display.querySelector('[data-value="CSE"]')!.setAttribute('aria-selected', 'false');
          display.querySelector('[data-value=""]')!.setAttribute('aria-selected', 'true');
          popup.style.display = 'none';
          popup.innerHTML = '';
          listbox.setAttribute('aria-expanded', 'false');
        });
      }, 30);
    });

    const runner = createRunner({
      root: doc,
      config: makeConfig({ profile: { ...TEST_PROFILE, branch: 'CSE', phone: '9876543210' } }),
      observe: false,
    });
    const loadReport = await runner.run();
    // Both pre-filled: Branch matches profile (resettable!), Phone is custom override (NOT resettable!)
    assert.equal(loadReport.autoFilled, 0);
    assert.equal(loadReport.resettable, 1);

    const resetReport = await runner.resetPage();
    assert.equal(resetReport.resettable, 0);
    assert.equal(display.querySelector('[data-value=""]')!.getAttribute('aria-selected'), 'true');
    assert.equal(doc.querySelector<HTMLInputElement>('input')!.value, '1111111111');
  });

  it('shows only a Record checkbox chip when resetting header Email checkbox, and omits blur on text reset', { skip: assetSkip }, async () => {
    const dom = loadAssetDom('gform1.html', { stripDraft: true });
    const doc = dom.window.document;
    const cb = doc.querySelector<HTMLElement>('[role="checkbox"][jsname="MPu53c"]')!;
    cb.setAttribute('aria-checked', 'false');
    cb.addEventListener('click', () => {
      cb.setAttribute('aria-checked', cb.getAttribute('aria-checked') === 'true' ? 'false' : 'true');
    });

    const runner = createRunner({ root: doc, config: makeConfig(), observe: false });
    await runner.run();

    // 1. Reset header Email checkbox -> must NOT show Personal Email / Gmail chips!
    const emailCbCard = cb.closest<HTMLElement>('.geS5n')!;
    const emailHost = emailCbCard.querySelector('[data-gf-ui]')!;
    const emailReset = (emailHost.shadowRoot ?? emailHost).querySelector<HTMLButtonElement>('button.reset')!;
    emailReset.click();
    await flushTicks();
    const afterHost = emailCbCard.querySelector('[data-gf-ui]')!;
    const afterText = (afterHost.shadowRoot ?? afterHost).textContent ?? '';
    assert.ok(afterText.includes('Record '), `expected Record chip, got: ${afterText}`);
    assert.equal(afterText.includes('Personal Email'), false, 'must NOT show Personal Email chip on checkbox');
    assert.equal(afterText.includes('gmail.com'), false, 'must NOT show Gmail chip on checkbox');

    // 2. Text field reset must NOT dispatch blur (avoids instant "required" warning)
    const nameQ = parseQuestions(doc).find((q) => q.title === 'Full Name')!;
    const nameInput = nameQ.control as HTMLInputElement;
    let sawBlur = false;
    nameInput.addEventListener('blur', () => { sawBlur = true; });
    const nameHost = nameQ.element.querySelector('[data-gf-ui]')!;
    (nameHost.shadowRoot ?? nameHost).querySelector<HTMLButtonElement>('button.reset')!.click();
    await flushTicks();
    assert.equal(nameInput.value, '');
    assert.equal(sawBlur, false, 'text reset must not dispatch blur');
  });

  it('shows Suggestions when clearing a cloud-draft text field or emailCheckbox, animates chip pick, and ignores unmatched fields', { skip: assetSkip }, async () => {
    const dom = loadAssetDom('gform1.html');
    const doc = dom.window.document;
    const cb = doc.querySelector<HTMLElement>('[role="checkbox"][jsname="MPu53c"]')!;
    const runner = createRunner({
      root: doc,
      config: makeConfig({ profile: { ...TEST_PROFILE, phone: '9876543210' } }),
      observe: false,
      animate: true,
    });
    await runner.run();

    // 1. Mobile no came from cloud draft (state = 'manual') — clear it -> Suggestions MUST show BOTH draft + profile!
    const mobileQ = parseQuestions(doc).find((q) => q.title === 'Mobile no')!;
    assert.equal(mobileQ.element.getAttribute('data-gf-state'), 'manual');
    const mobileInput = mobileQ.control as HTMLInputElement;
    mobileInput.value = '';
    mobileInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    assert.equal(mobileQ.element.getAttribute('data-gf-state'), 'cleared-by-user');

    const suggHost = mobileQ.element.querySelector('[data-gf-ui]')!;
    const suggRoot = suggHost.shadowRoot ?? suggHost;
    const chipBtns = Array.from(suggRoot.querySelectorAll('button')).filter(
      (b) => !b.classList.contains('dismiss')
    );
    assert.ok(chipBtns.some((b) => b.textContent?.includes('9876543210')), 'expected profile phone chip');

    // 2. Click suggestion chip -> MUST animate progressively (multiple input events) + flip to Filled bar!
    const seen: string[] = [];
    mobileInput.addEventListener('input', () => seen.push(mobileInput.value));
    const profileChip = chipBtns.find((b) => b.textContent?.includes('9876543210'))!;
    profileChip.click();
    await new Promise((r) => setTimeout(r, 950));
    assert.equal(mobileInput.value, '9876543210');
    assert.ok(seen.length >= 3, `expected animated chip fill, got ${seen.length} input events`);
    const filledHost = mobileQ.element.querySelector('[data-gf-ui]')!;
    assert.ok(((filledHost.shadowRoot ?? filledHost).textContent ?? '').includes('Filled by GForm Autofill'));

    // 3. Manually unchecking header Email checkbox -> shows ONLY Record chip!
    cb.setAttribute('aria-checked', 'false');
    await flushTicks();
    const emailCbCard = cb.closest<HTMLElement>('.geS5n')!;
    const emailText = ((emailCbCard.querySelector('[data-gf-ui]')?.shadowRoot ?? emailCbCard).textContent) ?? '';
    assert.ok(emailText.includes('Record '));
    assert.equal(emailText.includes('Personal Email'), false);

    // 4. Clearing an unmatched (skipped) field shows nothing
    const schQ = parseQuestions(doc).find((q) => q.title.toLowerCase().includes('scholarship'));
    if (schQ) {
      assert.equal(schQ.element.querySelector('[data-gf-ui]'), null);
    }
    runner.destroy();
  });

  it('builds a valid self-contained Chrome Android bookmarklet handling %, #, quotes, and HTML export', () => {
    const specialCfg = makeConfig({
      profile: {
        ...TEST_PROFILE,
        address: 'Flat #42, "Green" View — 100% Near Park <Main>',
        twelfthPercent: '95.4%',
      },
    });
    const fakeCore = 'window.__gfRun=function(c){window.__got=c;};';
    const uri = buildBookmarkletUri(fakeCore, specialCfg);
    assert.ok(uri.startsWith('javascript:'));
    assert.equal(uri.includes('#'), false, 'raw # must be escaped to %23');

    // Simulate Chrome percent-decoding the javascript: URI and executing it
    const decoded = decodeURIComponent(uri.slice('javascript:'.length));
    const win: Record<string, unknown> = {};
    new Function('window', decoded)(win);
    const got = win.__got as StoredConfig;
    assert.equal(got.profile.address, specialCfg.profile.address);
    assert.equal(got.profile.twelfthPercent, '95.4%');

    const html = buildBookmarkHtmlFile(uri, 'gf & test');
    assert.ok(html.includes('NETSCAPE-Bookmark-file-1'));
    assert.ok(html.includes('gf &amp; test'));
    assert.ok(html.includes('HREF="javascript:'));
  });

  it('core-only mobile bookmarklet decodes cleanly, drops essays, protects drafts, handles V68bde & gform1-4', async () => {
    const liteCore = readFileSync(resolve('dist/extension/bookmarklet-lite.js'), 'utf8');
    const specialCfg = makeConfig({
      profile: {
        ...TEST_PROFILE,
        shortName: 'Aarav #1 "Pro"',
        address: 'Flat #42, "Green" View — 100% <Main> '.repeat(40), // large essay must NOT bloat synced URI
        projects: 'Very long project writeup '.repeat(80),
        twelfthPercent: '95.4%',
      },
      customAliases: [
        { normalizedTitle: 'secret code name', fieldKey: 'shortName' },
        { normalizedTitle: 'my long essay', fieldKey: 'projects' }, // excluded from core sync payload
      ],
    });
    const uri = buildLiteBookmarkletUri(liteCore, specialCfg);
    assert.ok(uri.startsWith('javascript:'));
    assert.equal(uri.includes('#'), false, 'raw # must be escaped to %23');
    assert.ok(uri.length <= 4950, `expected core-only bookmarklet <= 4950 chars (Chrome Android 5,000-char limit), got ${uri.length} bytes`);
    assert.equal(uri.includes('Very long project'), false, 'optional essays must be excluded from sync payload');
    console.log(`  [core-sync bookmarklet size even with huge essays in profile: ${(uri.length / 1024).toFixed(2)} KB (${uri.length} bytes)]`);

    const decoded = decodeURIComponent(uri.slice('javascript:'.length));

    const runLiteOnDom = async (dom: JSDOM) => {
      const w = dom.window;
      new Function(
        'window', 'document', 'location', 'MouseEvent', 'KeyboardEvent', 'Event',
        'HTMLInputElement', 'HTMLTextAreaElement', decoded
      )(w, w.document, w.location, w.MouseEvent, w.KeyboardEvent, w.Event, w.HTMLInputElement, w.HTMLTextAreaElement);
      await new Promise((r) => setTimeout(r, 80));
    };

    if (HAS_ASSETS) {
      // 1. gform4.html — fills fullName, built-in email, phone, skips payment/UTR/PG
      const dom4 = loadAssetDom('gform4.html');
      await runLiteOnDom(dom4);
      const q4 = parseQuestions(dom4.window.document);
      assert.equal((q4.find((q) => q.title === 'Your Full Name')!.control as HTMLInputElement).value, TEST_PROFILE.fullName);
      assert.equal((q4.find((q) => q.title === 'Contact Mobile')!.control as HTMLInputElement).value, '9876543210');
      const utr4 = q4.find((q) => /utr|transaction/i.test(q.title));
      if (utr4?.control) assert.equal((utr4.control as HTMLInputElement).value, '');
      const payDate4 = q4.find((q) => /date of payment/i.test(q.title));
      if (payDate4?.control) assert.equal((payDate4.control as HTMLInputElement).value, '');

      // 2. gform1.html — respects cloud-drafted Mobile no (never overrides!)
      const dom1 = loadAssetDom('gform1.html');
      const mob1 = parseQuestions(dom1.window.document).find((q) => q.title === 'Mobile no')!;
      const origMobVal = (mob1.control as HTMLInputElement).value;
      await runLiteOnDom(dom1);
      assert.equal((mob1.control as HTMLInputElement).value, origMobVal, 'lite bookmarklet must NOT override drafted Mobile no');
    }

    // 3. Async V68bde dropdown + custom alias + #/quote special chars
    const domDd = new JSDOM(
      `<!doctype html><html><body>
        <form id="mG61Hd">
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[1,&quot;Secret Code Name&quot;,null,0,[[11,null,true]]]]'>
              <div class="geS5n"><input type="text" jsname="YPqjbf"></div>
            </div>
          </div>
          <div class="Qr7Oae" role="listitem">
            <div jsmodel="CP1oW" data-params='%.@.[2,&quot;Branch&quot;,null,3,[[12,[[&quot;CSE&quot;],[&quot;ECE&quot;]],true]]]]'>
              <div class="geS5n">
                <div role="listbox" aria-expanded="false">
                  <div jsname="LgbsSe"><div jsname="d9BH4c">
                    <div role="option" jsname="wQNmvb" data-value="" aria-selected="true">Choose</div>
                    <div role="option" jsname="wQNmvb" data-value="CSE" aria-selected="false">CSE</div>
                  </div></div>
                  <div jsname="V68bde" style="display:none;"></div>
                </div>
              </div>
            </div>
          </div>
        </form>
      </body></html>`
    );
    const ddDoc = domDd.window.document;
    const trig = ddDoc.querySelector<HTMLElement>('[jsname="LgbsSe"]')!;
    const disp = ddDoc.querySelector<HTMLElement>('[jsname="d9BH4c"]')!;
    const pop = ddDoc.querySelector<HTMLElement>('[jsname="V68bde"]')!;
    trig.addEventListener('click', () => {
      setTimeout(() => {
        pop.style.display = 'block';
        pop.innerHTML = '<div role="option" jsname="wQNmvb" data-value="CSE">CSE</div>';
        pop.querySelector('[data-value="CSE"]')!.addEventListener('click', () => {
          disp.querySelector('[data-value=""]')!.setAttribute('aria-selected', 'false');
          disp.querySelector('[data-value="CSE"]')!.setAttribute('aria-selected', 'true');
          pop.style.display = 'none';
        });
      }, 30);
    });
    await runLiteOnDom(domDd);
    await new Promise((r) => setTimeout(r, 150));
    const qDd = parseQuestions(ddDoc);
    assert.equal((qDd[0].control as HTMLInputElement).value, specialCfg.profile.shortName);
    assert.equal(disp.querySelector('[data-value="CSE"]')!.getAttribute('aria-selected'), 'true');
  });
});
