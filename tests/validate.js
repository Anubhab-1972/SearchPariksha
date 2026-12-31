/**
 * SearchPariksha CI validation suite (zero dependencies, pure Node.js).
 * Verifies exams.json schema/consistency, script.js cross-references, and HTML DOM hooks.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');

const REQUIRED_FILES = ['index.html', 'style.css', 'script.js', 'exams.json'];
const REQUIRED_HTML_IDS = [
  'tab-1',
  'tab-2',
  'tab-3',
  'tab-4',
  'tab-5',
  'exam-selection-list',
  'final-catalogue-list',
  'directory-list',
  'exam-search',
  'btn-back',
  'btn-next'
];
const ALLOWED_STATUS_CODES = new Set([
  'UPCOMING',
  'PAST',
  'LIVE_REGISTRATION_OPEN',
  'LIVE_ADMIT_CARD',
  'LIVE_CITY_INTIMATION',
  'LIVE_RESULTS'
]);
const ACTIVE_LIVE_STATUSES = new Set([
  'LIVE_REGISTRATION_OPEN',
  'LIVE_ADMIT_CARD',
  'LIVE_CITY_INTIMATION'
]);
const DATE_FIELDS = ['calDate', 'archive_after', 'next_cycle_date', 'last_checked_date', 'last_captcha_alert'];

const errors = [];

function addError(msg) {
  errors.push(msg);
}

function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function validateRequiredFiles() {
  for (const relPath of REQUIRED_FILES) {
    const fullPath = path.join(ROOT, relPath);
    if (!fs.existsSync(fullPath)) {
      addError(`Missing required file: ${relPath}`);
      continue;
    }
    if (fs.statSync(fullPath).size === 0) {
      addError(`Required file is empty: ${relPath}`);
    }
  }
}

function validateExamsJson() {
  const examsPath = path.join(ROOT, 'exams.json');
  let exams;
  try {
    const raw = fs.readFileSync(examsPath, 'utf8').replace(/^\uFEFF/, '');
    exams = JSON.parse(raw);
  } catch (err) {
    addError(`exams.json is not valid JSON: ${err.message}`);
    return null;
  }

  if (!Array.isArray(exams) || exams.length === 0) {
    addError('exams.json must be a non-empty JSON array.');
    return null;
  }

  const seenIds = new Set();

  for (let i = 0; i < exams.length; i++) {
    const exam = exams[i];
    const label = exam && exam.id ? exam.id : `index ${i}`;

    if (!exam || typeof exam !== 'object' || Array.isArray(exam)) {
      addError(`exams[${i}] must be a JSON object.`);
      continue;
    }

    for (const field of ['id', 'name', 'category', 'desc', 'dateStr']) {
      if (typeof exam[field] !== 'string' || exam[field].trim() === '') {
        addError(`Exam "${label}" is missing non-empty string field "${field}".`);
      }
    }

    if (typeof exam.id === 'string' && exam.id.trim() !== '') {
      if (seenIds.has(exam.id)) {
        addError(`Duplicate exam id found in exams.json: "${exam.id}".`);
      }
      seenIds.add(exam.id);
    }

    if (!Array.isArray(exam.goals) || exam.goals.length === 0) {
      addError(`Exam "${label}" must have a non-empty "goals" array.`);
    }

    if (typeof exam.logo === 'string' && exam.logo.trim() !== '') {
      const logoPath = path.join(ROOT, exam.logo);
      if (!fs.existsSync(logoPath) || fs.statSync(logoPath).size === 0) {
        addError(`Exam "${label}" references missing or empty logo: "${exam.logo}".`);
      }
    }

    if (exam.eligible !== undefined) {
      const el = exam.eligible;
      const validEligible =
        el &&
        typeof el === 'object' &&
        !Array.isArray(el) &&
        (el.all === true ||
          (Array.isArray(el.courses) && el.courses.length > 0) ||
          (Array.isArray(el.branches) && el.branches.length > 0));
      if (!validEligible) {
        addError(`Exam "${label}" has invalid "eligible" config (expected all:true, courses[], or branches[]).`);
      }
    }

    if (exam.status_code !== undefined && !ALLOWED_STATUS_CODES.has(exam.status_code)) {
      addError(`Exam "${label}" has invalid status_code: "${exam.status_code}".`);
    }

    for (const dateField of DATE_FIELDS) {
      const val = exam[dateField];
      if (val !== undefined && val !== '' && !isValidIsoDate(val)) {
        addError(`Exam "${label}" has invalid YYYY-MM-DD value for ${dateField}: "${val}".`);
      }
    }

    if (
      typeof exam.syllabus_link === 'string' &&
      exam.syllabus_link !== '' &&
      !/^https?:\/\//i.test(exam.syllabus_link)
    ) {
      addError(`Exam "${label}" has invalid syllabus_link URL: "${exam.syllabus_link}".`);
    }

    if (ACTIVE_LIVE_STATUSES.has(exam.status_code) && typeof exam.dateStr === 'string') {
      const lower = exam.dateStr.toLowerCase();
      if (
        lower.includes('to be announced') ||
        lower.includes('expected') ||
        lower.includes('registration ended')
      ) {
        addError(
          `Exam "${label}" is marked "${exam.status_code}" but dateStr looks pending/closed: "${exam.dateStr}".`
        );
      }
    }
  }

  return { exams, seenIds };
}

function validateHtmlIntegrity() {
  const htmlPath = path.join(ROOT, 'index.html');
  if (!fs.existsSync(htmlPath)) return;
  const html = fs.readFileSync(htmlPath, 'utf8');

  if (!html.includes('href="style.css"')) {
    addError('index.html does not reference style.css.');
  }
  if (!html.includes('src="script.js"')) {
    addError('index.html does not reference script.js.');
  }

  for (const id of REQUIRED_HTML_IDS) {
    const idPattern = new RegExp(`id=["']${id}["']`);
    if (!idPattern.test(html)) {
      addError(`index.html is missing required element id="${id}".`);
    }
  }
}

function validateScriptConsistency(validIdsSet) {
  const scriptPath = path.join(ROOT, 'script.js');
  if (!fs.existsSync(scriptPath)) return;

  try {
    execFileSync(process.execPath, ['--check', scriptPath], { stdio: 'pipe' });
  } catch (err) {
    const stderr = err.stderr ? err.stderr.toString('utf8').trim() : err.message;
    addError(`script.js syntax error:\n${stderr}`);
  }

  if (!validIdsSet) return;

  const js = fs.readFileSync(scriptPath, 'utf8');
  const listPattern = /(?:validIds|govtExams|basicGovtExams|finalYearExams|ugExams|degreeExams)\s*=\s*\[([^\]]+)\]/g;
  for (const match of js.matchAll(listPattern)) {
    for (const idMatch of match[1].matchAll(/'([^']+)'/g)) {
      const refId = idMatch[1];
      if (!validIdsSet.has(refId)) {
        addError(`script.js references unknown exam id "${refId}" not present in exams.json.`);
      }
    }
  }

  for (const logoMatch of js.matchAll(/['"](assets\/logos\/[^'"]+)['"]/g)) {
    const relLogo = logoMatch[1];
    const logoPath = path.join(ROOT, relLogo);
    if (!fs.existsSync(logoPath) || fs.statSync(logoPath).size === 0) {
      addError(`Missing or empty logo asset referenced in script.js: "${relLogo}".`);
    }
  }
}

function writeStepSummary(examCount, liveCount) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;

  const lines = [
    '## SearchPariksha CI Validation',
    '',
    `- **Status:** ${errors.length === 0 ? 'PASSED' : 'FAILED'}`,
    `- **Total exams validated:** ${examCount}`,
    `- **Active live exams:** ${liveCount}`,
    `- **Errors:** ${errors.length}`,
    ''
  ];

  if (errors.length > 0) {
    lines.push('### Validation Errors');
    for (const err of errors) {
      lines.push(`- ${err}`);
    }
  }

  fs.appendFileSync(summaryPath, lines.join('\n') + '\n', 'utf8');
}

function main() {
  validateRequiredFiles();
  const examData = validateExamsJson();
  validateHtmlIntegrity();
  validateScriptConsistency(examData ? examData.seenIds : null);

  const examCount = examData ? examData.exams.length : 0;
  const liveCount = examData
    ? examData.exams.filter((e) => ACTIVE_LIVE_STATUSES.has(e.status_code)).length
    : 0;

  writeStepSummary(examCount, liveCount);

  if (errors.length > 0) {
    console.error(`[FAIL] CI validation found ${errors.length} error(s):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(`[PASS] Validated ${examCount} exams (${liveCount} active live), index.html, style.css, and script.js with 0 errors.`);
}

main();
