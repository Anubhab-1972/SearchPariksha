// Application State
const state = {
  currentTab: 1,
  course: null,
  year: null,
  branch: "",
  selectedExams: [] // Array of exam IDs
};

// Course Durations (in years)
const courseDurations = {
  'B.Sc': 3, 'B.A': 3, 'B.Com': 3, 'BCA': 3, 'LLB': 3,
  'B.Tech': 4, 'B.Pharm': 4,
  'B.Arch': 5,
  'B.Ed': 2, 'M.Tech': 2, 'M.Sc': 2, 'MBA': 2, 'MCA': 2, 'M.A': 2, 'LL.M': 2, 'M.Des': 2
};

// Course Specializations
const courseSpecializations = {
  'B.Com': ['Accounting & Finance', 'Banking & Insurance', 'Taxation', 'Business Analytics', 'Human Resource Management', 'General Commerce'],
  'B.Tech': ['Computer Science / IT', 'Civil Engineering', 'Mechanical Engineering', 'Electrical Engineering', 'Electronics & Communication', 'Biotechnology', 'Chemical Engineering', 'Polymer Science', 'Other / General Engineering'],
  'M.Tech': ['Computer Science / IT', 'Civil Engineering', 'Mechanical Engineering', 'Electrical Engineering', 'Electronics & Communication', 'Biotechnology', 'Marine Biotechnology', 'Chemical Engineering', 'Polymer Science', 'Other / General Engineering'],
  'B.Sc': ['Physics', 'Chemistry', 'Mathematics', 'Statistics', 'Botany', 'Zoology', 'Biotechnology / Life Sciences', 'Computer Science / IT', 'Geology / Earth Sciences', 'General Science'],
  'M.Sc': ['Physics', 'Chemistry', 'Mathematics', 'Statistics', 'Botany', 'Zoology', 'Biotechnology / Life Sciences', 'Computer Science / IT', 'Geology / Earth Sciences', 'General Science'],
  'B.A': ['Economics', 'History', 'Political Science', 'Psychology', 'Sociology', 'English', 'General Arts'],
  'M.A': ['Economics', 'History', 'Political Science', 'Psychology', 'Sociology', 'English', 'General Arts'],
  'M.Des': ['Product Design', 'Visual Communication', 'Interaction Design', 'Animation', 'General Design'],
  'B.Pharm': ['Pharmaceutics', 'Pharmacology', 'Pharmaceutical Chemistry', 'Pharmacognosy', 'General Pharmacy']
};

// Master Database of Exams - loaded dynamically from exams.json
let masterExamsDatabase = [];

// Helper: determine if an exam is actively live (registration open, admit card released, or city intimation live)
function isExamActiveLive(exam) {
  if (!exam) return false;
  if (exam.status_code === 'UPCOMING' || exam.status_code === 'PAST') return false;
  if (exam.status_code === 'LIVE_REGISTRATION_OPEN' || exam.status_code === 'LIVE_ADMIT_CARD' || exam.status_code === 'LIVE_CITY_INTIMATION') {
    if (exam.dateStr && (exam.dateStr.toLowerCase().includes('to be announced') || exam.dateStr.toLowerCase().includes('expected') || exam.dateStr.toLowerCase().includes('ended'))) {
      return false;
    }
    return true;
  }
  // Fallback for exams without a status_code
  if (exam.dateStr) {
    const s = exam.dateStr.toLowerCase();
    if (s.includes('expected') || s.includes('to be announced') || s.includes('ended') || s.includes('concluded')) return false;
    return s.includes('registration open') || s.includes('admit card released') || s.includes('city intimation live');
  }
  return false;
}

// Conducting-body official logo registry (stored locally in assets/logos/)
const EXAM_LOGOS = {
  // NTA exams
  csir: { src: 'assets/logos/nta.png', alt: 'NTA' },
  ugc: { src: 'assets/logos/nta.png', alt: 'NTA' },
  gatb: { src: 'assets/logos/nta.png', alt: 'NTA' },
  // AAI exams
  aai_je: { src: 'assets/logos/aai.svg', alt: 'AAI' },
  aai_atc: { src: 'assets/logos/aai.svg', alt: 'AAI' },
  aai_group: { src: 'assets/logos/aai.svg', alt: 'AAI' },
  // IIT GATE & JAM
  gate_group: { src: 'assets/logos/gate.svg', alt: 'GATE' },
  iit_jam_bt: { src: 'assets/logos/iit_kgp.svg', alt: 'IIT JAM' },
  // UPSC
  upsc_cse: { src: 'assets/logos/upsc.png', alt: 'UPSC' },
  ies: { src: 'assets/logos/upsc.png', alt: 'UPSC' },
  // SSC
  ssc: { src: 'assets/logos/ssc.webp', alt: 'SSC' },
  ssc_chsl: { src: 'assets/logos/ssc.webp', alt: 'SSC' },
  // RRB
  rrb_ntpc_grad: { src: 'assets/logos/rrb.png', alt: 'RRB' },
  rrb_ntpc_ug: { src: 'assets/logos/rrb.png', alt: 'RRB' },
  rrb_group: { src: 'assets/logos/rrb.png', alt: 'RRB' },
  // Other conducting bodies
  barc: { src: 'assets/logos/barc.webp', alt: 'BARC' },
  tifr: { src: 'assets/logos/tifr.png', alt: 'TIFR' },
  icmr_bret: { src: 'assets/logos/icmr.svg', alt: 'ICMR' },
  gpat: { src: 'assets/logos/nbems.png', alt: 'NBEMS' },
  niper: { src: 'assets/logos/niper.jpg', alt: 'NIPER' },
  vitmee: { src: 'assets/logos/vit.svg', alt: 'VIT' },
  sbi_po: { src: 'assets/logos/sbi.svg', alt: 'SBI' },
  ibps_po: { src: 'assets/logos/ibps.png', alt: 'IBPS' },
  ibacio: { src: 'assets/logos/mha.svg', alt: 'MHA / IB' },
  ctet: { src: 'assets/logos/cbse.svg', alt: 'CBSE / CTET' },
  atma: { src: 'assets/logos/atma.png', alt: 'ATMA' }
};

function getExamLogoHtml(examId, extraClass = '') {
  if (!examId) return '';
  const info = examId.startsWith('gate_')
    ? { src: 'assets/logos/gate.svg', alt: 'GATE' }
    : EXAM_LOGOS[examId];
  if (!info) return '';
  return `<span class="exam-org-badge ${extraClass}" title="${info.alt}"><img class="exam-org-logo" src="${info.src}" alt="${info.alt} logo" loading="lazy"></span>`;
}

// Load exam data from exams.json (updated automatically by Gemini AI every week)
async function loadExamData() {
  try {
    const response = await fetch('exams.json');
    if (!response.ok) throw new Error('Failed to load exams.json');
    masterExamsDatabase = await response.json();
    console.log(`[OK] Loaded ${masterExamsDatabase.length} exams from exams.json`);

    // Auto-live & Auto-archive logic for all exams
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const monthNames = [
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December"
    ];

    // Helper: parse dates from strings or ISO formats (e.g., "Apply by Sep 7, 2026", "2026-09-07")
    function parseDateString(dateInput) {
      if (!dateInput) return null;
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
        const [y, m, d] = dateInput.split('-').map(Number);
        const parsed = new Date(y, m - 1, d);
        parsed.setHours(23, 59, 59, 999);
        return parsed;
      }
      const match = dateInput.match(/(?:apply by|last date|ends|deadline:?|exam date:?)\s*([A-Za-z]+ \d{1,2},? \d{4}|\d{1,2} [A-Za-z]+ \d{4})/i)
        || dateInput.match(/([A-Za-z]+ \d{1,2},? \d{4})/);
      if (match) {
        const parsed = new Date(match[1]);
        if (!isNaN(parsed.getTime())) {
          parsed.setHours(23, 59, 59, 999);
          return parsed;
        }
      }
      return null;
    }

    masterExamsDatabase.forEach(exam => {
      // 1. Universal Auto-Live: if an UPCOMING exam with an exact start date has arrived
      // (e.g. "Registration starts August 27, 2026"), mark it LIVE
      if (exam.status_code === 'UPCOMING' && exam.hasExactDate && exam.calDate && exam.dateStr && exam.dateStr.toLowerCase().includes('starts')) {
        const startDate = parseDateString(exam.calDate);
        if (startDate && today >= startDate) {
          exam.status_code = 'LIVE_REGISTRATION_OPEN';
          exam.dateStr = exam.dateStr
            .replace(/Registration starts/i, 'Registration Open! Started')
            .replace(/Expected Registration:/i, 'Registration Open!');
          console.log(`[AUTO-LIVE] ${exam.name} → LIVE (start date reached)`);
        }
      }

      // 2. Universal Auto-Archive for ALL exams:
      // If registration deadline or exam date has passed, take it down from LIVE immediately
      const isRegOpen = exam.status_code === 'LIVE_REGISTRATION_OPEN' || (exam.status_code !== 'UPCOMING' && exam.status_code !== 'PAST' && exam.dateStr && exam.dateStr.toLowerCase().includes('registration open'));
      const isAdmitCard = (exam.status_code === 'LIVE_ADMIT_CARD' || exam.status_code === 'LIVE_CITY_INTIMATION') ||
        (exam.status_code !== 'UPCOMING' && exam.status_code !== 'PAST' && exam.dateStr && (exam.dateStr.toLowerCase().includes('admit card released') || exam.dateStr.toLowerCase().includes('city intimation live')));

      if (isRegOpen) {
        // Find closing deadline:
        // 1. archive_after is the definitive closing deadline (including extended window)
        // 2. Or parse from dateStr if it explicitly contains apply by / last date / deadline
        // 3. calDate ONLY if it is not a start date!
        let closingDate = null;
        if (exam.archive_after) {
          closingDate = parseDateString(exam.archive_after);
        } else if (exam.dateStr && /(?:apply by|last date|ends|deadline:?|till)\s*([A-Za-z]+ \d{1,2})/i.test(exam.dateStr)) {
          closingDate = parseDateString(exam.dateStr);
        } else if (exam.calDate && exam.hasExactDate && !(exam.dateStr && /start|expected/i.test(exam.dateStr))) {
          closingDate = parseDateString(exam.calDate);
        }

        // If today is past the last date of registration, retract it!
        if (closingDate && today > closingDate) {
          exam.status_code = 'UPCOMING';
          exam.dateStr = exam.next_cycle_text || 'Registration ended! Exam Date / Admit Card to be announced';
          exam.hasExactDate = false;
          if (exam.next_cycle_date) {
            exam.calDate = exam.next_cycle_date;
          }
          if (exam.display_text) delete exam.display_text;
          console.log(`[AUTO-ARCHIVE REGISTRATION] ${exam.name} → UPCOMING (Deadline ${closingDate.toISOString().slice(0,10)} passed)`);
        }
      } else if (isAdmitCard) {
        // Find exam date: calDate > archive_after > parsed from dateStr
        let examDate = null;
        if (exam.calDate) {
          examDate = parseDateString(exam.calDate);
        } else if (exam.archive_after) {
          examDate = parseDateString(exam.archive_after);
        }
        if (!examDate && exam.dateStr) {
          examDate = parseDateString(exam.dateStr);
        }

        // If today is past the exam date, retract it!
        if (examDate && today > examDate) {
          exam.status_code = 'UPCOMING';
          let nextYear = today.getFullYear() + 1;
          let monthStr = '';
          if (exam.original_reg_month) {
            monthStr = exam.original_reg_month;
          } else if (exam.calDate) {
            const d = parseDateString(exam.calDate);
            if (d) monthStr = monthNames[d.getMonth()];
          }
          exam.dateStr = exam.next_cycle_text || (monthStr
            ? `Registration ended! Opens next year (Expected: ${monthStr} ${nextYear})`
            : `Registration ended! Opens next year (${nextYear})`);
          exam.hasExactDate = false;
          if (exam.next_cycle_date) {
            exam.calDate = exam.next_cycle_date;
          }
          if (exam.display_text) delete exam.display_text;
          console.log(`[AUTO-ARCHIVE ADMIT CARD] ${exam.name} → UPCOMING (Exam date ${examDate.toISOString().slice(0,10)} passed)`);
        } else {
          // Exam date has NOT passed: only mark LIVE if it is genuinely released and not pending
          if (!exam.status_code || !exam.status_code.startsWith('LIVE_')) {
            const str = (exam.dateStr || '').toLowerCase();
            if (!str.includes('to be announced') && !str.includes('expected') && !str.includes('ended')) {
              if (str.includes('city intimation live')) {
                exam.status_code = 'LIVE_CITY_INTIMATION';
              } else if (str.includes('admit card released')) {
                exam.status_code = 'LIVE_ADMIT_CARD';
              }
            }
          }
        }
      }
    });

  } catch (error) {
    console.error('[ERROR] Could not load exams.json:', error);
  }
}


// DOM Elements
const btnNext = document.getElementById('btn-next');
const btnBack = document.getElementById('btn-back');
const branchInput = document.getElementById('branch-input');
const examSelectionList = document.getElementById('exam-selection-list');
const finalCatalogueList = document.getElementById('final-catalogue-list');
const suggestBtn = document.getElementById('btn-suggest');
const themeToggleBtn = document.getElementById('theme-toggle');

// Initialize Event Listeners
document.addEventListener('DOMContentLoaded', async () => {
  // Load exam data from JSON file FIRST, then set up the UI
  await loadExamData();

  setupOptionCards('ug-courses', 'course');
  setupOptionCards('pg-courses', 'course');

  branchInput.addEventListener('change', (e) => {
    state.branch = e.target.value;
    validateTab();
  });

  btnNext.addEventListener('click', goNext);
  btnBack.addEventListener('click', goBack);

  themeToggleBtn.addEventListener('click', () => {
    document.body.classList.toggle('dark-mode');
    if (document.body.classList.contains('dark-mode')) {
      themeToggleBtn.innerText = '☀️';
      themeToggleBtn.title = "Toggle Light Mode";
    } else {
      themeToggleBtn.innerText = '🌙';
      themeToggleBtn.title = "Toggle Dark Mode";
    }
  });

  // Notification Bell: Allow user to get notified when Admit Cards are released
  const notifyBtn = document.getElementById('notify-btn');
  if (notifyBtn) {
    if ('Notification' in window && Notification.permission === 'granted') {
      notifyBtn.style.color = '#ffc107';
      notifyBtn.title = 'Alerts are active (Click to test)';
    }

    notifyBtn.addEventListener('click', async () => {
      if (!('Notification' in window)) {
        alert('Browser notifications are not supported in your browser.');
        return;
      }

      if (Notification.permission === 'granted') {
        sendAdmitCardNotification(true);
      } else if (Notification.permission !== 'denied') {
        const permission = await Notification.requestPermission();
        if (permission === 'granted') {
          notifyBtn.style.color = '#ffc107';
          notifyBtn.title = 'Alerts are active';
          new Notification('🎓 SearchPariksha Alerts Active', {
            body: "You will now be alerted when Admit Cards and exam registrations go live!",
            icon: 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2290%22>🎓</text></svg>'
          });
          sendAdmitCardNotification(true);
        }
      } else {
        alert('Notifications are currently blocked. Please click the icon in your address bar and allow notifications to receive admit card alerts.');
      }
    });

    if ('Notification' in window && Notification.permission === 'granted') {
      sendAdmitCardNotification(false);
    }
  }

  validateTab();
});

function sendAdmitCardNotification(isManualCheck) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;

  const admitExams = masterExamsDatabase.filter(e => isExamActiveLive(e) && (e.status_code === 'LIVE_ADMIT_CARD' || e.status_code === 'LIVE_CITY_INTIMATION'));
  if (admitExams.length > 0) {
    admitExams.forEach(exam => {
      const typeLabel = exam.status_code === 'LIVE_CITY_INTIMATION' ? 'City Intimation Live!' : 'Admit Card Released!';
      new Notification(`🎟️ ${exam.name}: ${typeLabel}`, {
        body: `${exam.dateStr}\nVisit SearchPariksha for official links.`,
        icon: 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2290%22>🎫</text></svg>'
      });
    });
  } else if (isManualCheck) {
    new Notification('🎓 SearchPariksha Status', {
      body: 'No new admit cards released right now. You will receive an instant notification the moment one is out!',
      icon: 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2290%22>🎓</text></svg>'
    });
  }
}

function setupOptionCards(containerId, stateKey) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const cards = container.querySelectorAll('.option-card');
  
  cards.forEach(card => {
    card.addEventListener('click', () => {
      if (stateKey === 'course') {
        document.querySelectorAll('#ug-courses .option-card, #pg-courses .option-card').forEach(c => c.classList.remove('selected'));
      } else {
        cards.forEach(c => c.classList.remove('selected'));
      }
      
      card.classList.add('selected');
      state[stateKey] = card.getAttribute('data-val');
      
      if (stateKey === 'course') {
        state.year = null;
        renderYearSelection();
        renderSpecializations();
        validateTab();
        setTimeout(goNext, 150);
      } else {
        validateTab();
      }
    });
  });
}

function renderYearSelection() {
  const container = document.getElementById('year-selection');
  if (!container) return;
  container.innerHTML = '';
  
  const duration = courseDurations[state.course] || 4; // default to 4
  
  for(let i = 1; i <= duration; i++) {
    let suffix = 'th';
    if (i === 1) suffix = 'st';
    if (i === 2) suffix = 'nd';
    if (i === 3) suffix = 'rd';
    
    const yearText = `${i}${suffix} Year`;
    const card = document.createElement('div');
    card.className = 'option-card';
    card.setAttribute('data-val', yearText);
    card.innerText = yearText;
    
    card.addEventListener('click', () => {
      container.querySelectorAll('.option-card').forEach(c => c.classList.remove('selected'));
      card.classList.add('selected');
      state.year = card.getAttribute('data-val');
      validateTab();
    });
    
    container.appendChild(card);
  }

  // Add Graduated option
  const gradCard = document.createElement('div');
  gradCard.className = 'option-card';
  gradCard.setAttribute('data-val', 'Graduated / Completed');
  gradCard.innerText = 'Graduated / Completed';
  gradCard.addEventListener('click', () => {
    container.querySelectorAll('.option-card').forEach(c => c.classList.remove('selected'));
    gradCard.classList.add('selected');
    state.year = gradCard.getAttribute('data-val');
    validateTab();
  });
  container.appendChild(gradCard);
}

function renderSpecializations() {
  const branchWrapper = document.getElementById('branch-input-wrapper');
  if (!branchWrapper) return;
  
  const noBranchCourses = ['BCA', 'LLB', 'MCA', 'LL.M', 'B.Ed', 'B.Arch', 'MBA', 'B.Pharm'];
  if (noBranchCourses.includes(state.course)) {
    branchWrapper.style.display = 'none';
    state.branch = 'General';
    branchInput.value = '';
  } else {
    branchWrapper.style.display = 'block';
    state.branch = ''; // Force user to re-select
    
    // Populate the dropdown
    branchInput.innerHTML = '<option value="">-- Select Specialization --</option>';
    const specs = courseSpecializations[state.course] || ['General'];
    specs.forEach(spec => {
      const opt = document.createElement('option');
      opt.value = spec;
      opt.innerText = spec;
      branchInput.appendChild(opt);
    });
  }
}

function updateHistoryBars() {
  const bars = [
    document.getElementById('history-tab-2'),
    document.getElementById('history-tab-3'),
    document.getElementById('history-tab-4')
  ];

  const htmlParts = [];
  if (state.course) htmlParts.push(`<div class="history-item">🎓 ${state.course}</div>`);
  if (state.year) htmlParts.push(`<div class="history-item">📅 ${state.year}</div>`);
  if (state.branch) htmlParts.push(`<div class="history-item">🔬 ${state.branch}</div>`);

  const innerHTML = htmlParts.join('');
  bars.forEach(bar => {
    if (bar) bar.innerHTML = innerHTML;
  });
}

function validateTab() {
  let isValid = false;
  
  switch(state.currentTab) {
    case 1:
      isValid = state.course !== null;
      break;
    case 2:
      const noBranchCourses = ['BCA', 'LLB', 'MCA', 'LL.M', 'B.Ed', 'B.Arch', 'MBA', 'B.Pharm'];
      if (noBranchCourses.includes(state.course)) {
        isValid = state.year !== null;
      } else {
        isValid = state.year !== null && state.branch !== "";
      }
      break;
    case 3:
      isValid = state.selectedExams.length > 0;
      break;
    case 4:
      isValid = false; // Final tab, next disabled
      break;
  }

  btnNext.disabled = !isValid;
}

// Complex Filtering Logic based on Branch & Course
function getRelevantExams() {
  const branch = state.branch;
  const isEngineering = state.course === 'B.Tech' || state.course === 'B.E' || state.course === 'M.Tech';
  const isScience = state.course === 'B.Sc' || state.course === 'M.Sc';
  const isArtsComm = state.course === 'B.A' || state.course === 'B.Com' || state.course === 'M.A' || state.course === 'B.Ed';
  
  // Generic Govt/Banking Exams applicable to almost everyone
  const govtExams = ['upsc_cse', 'ssc', 'sbi_po', 'ibps_po', 'rrb_ntpc_grad', 'rrb_ntpc_ug', 'ibacio'];
  const basicGovtExams = ['ssc_chsl', 'rrb_ntpc_ug', 'ssc'];
  
  let validIds = [];

  // Pharmacy
  if (state.course === 'B.Pharm' || state.course === 'M.Pharm') {
    validIds = ['gpat', 'niper', 'gate_bt', 'icmr_bret', ...govtExams];
  }
  // Biotech & Life Sciences
  else if (branch === 'Biotechnology' || branch === 'Botany' || branch === 'Zoology' || branch === 'Biotechnology / Life Sciences') {
    validIds = ['iit_jam_bt', 'gate_bt', 'gate_xl', 'gate_ey', 'csir', 'vitmee', 'tifr', 'gatb', 'gpat', 'niper', 'barc', 'icmr_bret', ...govtExams];
  }
  // Marine Biotechnology
  else if (branch === 'Marine Biotechnology') {
    validIds = ['gate_bt', 'gate_xl', 'gate_ey', 'gate_es', 'csir', 'tifr', 'gatb', 'icmr_bret', 'barc', ...govtExams];
  }
  // Geology / Earth Sciences
  else if (branch === 'Geology / Earth Sciences') {
    validIds = ['csir', 'barc', ...govtExams];
  }
  // Computer Science & IT
  else if (branch === 'Computer Science / IT') {
    validIds = ['gate_cs', 'gate_da', 'vitmee', 'tifr', 'barc', ...govtExams]; 
  }
  // Civil Engineering
  else if (branch === 'Civil Engineering') {
    validIds = ['gate_ce', 'gate_es', 'ies', 'vitmee', 'barc', ...govtExams];
  }
  // Mechanical Engineering
  else if (branch === 'Mechanical Engineering') {
    validIds = ['gate_me', 'gate_pi', 'gate_xe', 'ies', 'vitmee', 'barc', ...govtExams];
  }
  // Electrical Engineering
  else if (branch === 'Electrical Engineering') {
    validIds = ['gate_ee', 'gate_in', 'ies', 'vitmee', 'barc', ...govtExams];
  }
  // Electronics & Communication
  else if (branch === 'Electronics & Communication') {
    validIds = ['gate_ec', 'gate_in', 'ies', 'vitmee', 'barc', ...govtExams];
  }
  // Chemical Engineering
  else if (branch === 'Chemical Engineering') {
    validIds = ['gate_ch', 'gate_cy', 'gate_xe', 'ies', 'vitmee', 'barc', ...govtExams];
  }
  // Polymer Science
  else if (branch === 'Polymer Science') {
    validIds = ['gate_xe', 'gate_ch', 'barc', 'aai_je', 'aai_atc', ...govtExams];
  }
  // Statistics
  else if (branch === 'Statistics') {
    validIds = ['gate_st', 'gate_ma', 'csir', ...govtExams];
  }
  // Mathematics
  else if (branch === 'Mathematics') {
    validIds = ['gate_ma', 'gate_st', 'csir', 'tifr', ...govtExams];
  }
  // Physics
  else if (branch === 'Physics') {
    validIds = ['gate_ph', 'gate_in', 'csir', 'tifr', 'barc', ...govtExams];
  }
  // Chemistry
  else if (branch === 'Chemistry') {
    validIds = ['gate_cy', 'gate_ch', 'gate_ph', 'csir', 'tifr', 'barc', ...govtExams];
  }
  // Commerce Branches
  else if (['Accounting & Finance', 'Banking & Insurance', 'Taxation', 'General Commerce'].includes(branch)) {
    validIds = ['ugc', 'sbi_po', 'ibps_po', 'rrb_ntpc_grad', 'rrb_ntpc_ug', 'ssc', 'upsc_cse', 'ibacio', 'ctet'];
  }
  // Management & Analytics
  else if (['Business Analytics', 'Human Resource Management'].includes(branch)) {
    validIds = ['ugc', 'sbi_po', 'ibps_po', 'ssc', 'upsc_cse', 'ctet'];
  }
  // Arts Branches
  else if (['Economics', 'History', 'Political Science', 'Psychology', 'Sociology', 'English', 'General Arts'].includes(branch)) {
    validIds = ['ugc', 'upsc_cse', 'ssc', 'ssc_chsl', 'sbi_po', 'ibps_po', 'rrb_ntpc_grad', 'rrb_ntpc_ug', 'ibacio', 'ctet'];
  }
  // Design
  else if (['Product Design', 'Visual Communication', 'Interaction Design', 'Animation', 'General Design'].includes(branch)) {
    validIds = ['ugc', ...basicGovtExams];
  }
  // Generic Engineering Fallback
  else if (isEngineering) {
    validIds = ['gate_general', 'ies', 'vitmee', 'barc', ...govtExams];
  }
  // Generic Science Fallback
  else if (isScience) {
    validIds = ['csir', 'tifr', 'vitmee', 'barc', ...govtExams, 'ctet'];
  }
  // Arts, Commerce, Education, General Degrees
  else if (isArtsComm) {
    validIds = ['ugc', ...govtExams, 'ssc_chsl', 'ctet'];
  }
  // Ultimate Fallback
  else {
    validIds = ['ugc', ...govtExams, ...basicGovtExams, 'ctet'];
  }

  // Remove duplicates just in case
  validIds = [...new Set(validIds)];

  // Add AAI Junior Executive for eligible candidates
  // Eligibility: Any B.E/B.Tech, MBA, Law, OR B.Sc with Physics/Maths
  if (isEngineering || 
      state.course === 'MBA' || 
      state.course === 'LLB' || 
      state.course === 'LL.M' || 
      (isScience && ['Physics', 'Mathematics', 'Statistics', 'Computer Science / IT'].includes(branch))) {
    validIds.push('aai_je');
    validIds.push('aai_atc');
  }

  const filteredExams = masterExamsDatabase.filter(exam => validIds.includes(exam.id));
  
  // Sort chronologically: Upcoming exams first, Past exams sent to the bottom
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  filteredExams.sort((a, b) => {
    const isLiveA = isExamActiveLive(a);
    const isLiveB = isExamActiveLive(b);

    // LIVE exams always come first!
    if (isLiveA && !isLiveB) return -1;
    if (!isLiveA && isLiveB) return 1;

    const dateA = a.calDate ? new Date(a.calDate) : new Date('2099-12-31');
    const dateB = b.calDate ? new Date(b.calDate) : new Date('2099-12-31');
    
    const isPastA = dateA < today;
    const isPastB = dateB < today;

    // If one is in the past and the other is in the future, future wins
    if (isPastA && !isPastB) return 1;
    if (!isPastA && isPastB) return -1;

    // Otherwise (both future or both past), sort chronologically
    return dateA - dateB;
  });

  return filteredExams;
}

function evaluateEligibility(examId) {
  const yearText = state.year;
  const course = state.course;
  if (!yearText) return { eligible: true };
  
  if (yearText === 'Graduated / Completed') {
    return { eligible: true };
  }
  
  const yearNum = parseInt(yearText);
  const duration = courseDurations[course] || 4;
  const isFinalYear = (yearNum === duration);
  const isPG = ['M.Tech', 'M.Sc', 'MBA', 'MCA', 'M.A', 'LL.M', 'M.Des', 'B.Ed'].includes(course);
  
  // CSIR NET / UGC NET
  if (examId === 'csir' || examId === 'ugc') {
    if (isPG) return { eligible: true };
    if (duration >= 4 && isFinalYear) return { eligible: true }; // 4-Year UG Final Year
    return { eligible: false, message: 'Eligible in PG or 4-Year UG Final Year' };
  }
  
  // GATE
  if (examId.startsWith('gate_')) {
    if (isPG) return { eligible: true };
    if (yearNum >= 3) return { eligible: true };
    return { eligible: false, message: 'Eligible from 3rd Year' };
  }
  
  // Final Year / Awaiting Result
  const finalYearExams = ['vitmee', 'ies', 'tifr', 'gatb', 'upsc_cse', 'sbi_po', 'ssc', 'rrb_ntpc_grad', 'niper', 'gpat', 'barc', 'ctet'];
  if (finalYearExams.includes(examId)) {
    if (isFinalYear || (isPG && yearNum === duration)) return { eligible: true };
    return { eligible: false, message: 'Eligible in Final Year' };
  }
  
  // Strict degree in hand
  const degreeExams = ['ibps_po', 'ibacio'];
  if (degreeExams.includes(examId)) {
    return { eligible: false, message: 'Requires Graduation' };
  }
  
  // 12th pass (Eligible anytime during UG/PG)
  const ugExams = ['ssc_chsl', 'rrb_ntpc_ug'];
  if (ugExams.includes(examId)) {
    return { eligible: true };
  }
  
  return { eligible: true };
}

function renderTab3Exams() {
  examSelectionList.innerHTML = '';
  state.selectedExams = []; 

  const relevantExams = getRelevantExams();

  if (relevantExams.length === 0) {
    examSelectionList.innerHTML = '<p style="text-align:center;">No specific exams mapped. Proceed to explore general options.</p>';
    return;
  }

  const liveExams = [];
  const otherExams = [];

  // Check if AAI JE + ATC are both in relevantExams — render as group card
  const hasAaiJeMain = relevantExams.some(e => e.id === 'aai_je');
  const hasAaiAtcMain = relevantExams.some(e => e.id === 'aai_atc');
  let aaiGroupRenderedMain = false;

  // ── GATE group detection ──────────────────────────────────────────────────
  const gateExamsInList = relevantExams.filter(e => e.id.startsWith('gate_'));
  const useGateGroup = gateExamsInList.length > 1;  // Only group if 2+ GATE papers
  let gateGroupRendered = false;

  // ── RRB NTPC group detection ──────────────────────────────────────────────
  const rrbExamsInList = relevantExams
    .filter(e => e.id.startsWith('rrb_ntpc_'))
    .sort((a, b) => (a.id === 'rrb_ntpc_ug' ? -1 : b.id === 'rrb_ntpc_ug' ? 1 : 0));
  const useRrbGroup = rrbExamsInList.length > 1;
  let rrbGroupRendered = false;

  // Shared helper to build collapsible exam dropdown cards (GATE, RRB NTPC, etc.)
  const buildExamGroupCard = ({ title, examsList, checkboxClass, getItemLabel }) => {
    const anyLive = examsList.some(item => isExamActiveLive(item));
    const subItemsHtml = examsList.map(item => {
      const elig = evaluateEligibility(item.id);
      const itemLive = isExamActiveLive(item);
      const itemLiveBadge = itemLive ? `<span class="live-badge" style="font-size:0.75em;">LIVE<span class="live-indicator"></span></span>` : '';
      const locked = !elig.eligible;
      const label = getItemLabel ? getItemLabel(item) : item.name;

      let dateDisplay = item.display_text || item.dateStr || '';
      if (item.status_code === 'LIVE_ADMIT_CARD' || item.status_code === 'LIVE_CITY_INTIMATION') {
        dateDisplay = `<span style="background:#0b1c5f;color:white;padding:2px 7px;border-radius:4px;font-size:0.8em;font-weight:bold;">${dateDisplay}</span>`;
      } else if (item.status_code === 'LIVE_RESULTS') {
        dateDisplay = `<span style="background:#28a745;color:white;padding:2px 7px;border-radius:4px;font-size:0.8em;font-weight:bold;">${dateDisplay}</span>`;
      }

      return `
        <div class="exam-sub-item" style="${locked ? 'opacity:0.5;' : ''}">
          <div style="display:flex; align-items:center; width:100%; justify-content:space-between; flex-wrap:wrap; gap:6px;">
            <label style="display:flex; align-items:center; gap:8px; cursor:${locked ? 'not-allowed' : 'pointer'};">
              <input type="checkbox" class="${checkboxClass}" value="${item.id}" ${locked ? 'disabled' : ''} ${state.selectedExams.includes(item.id) ? 'checked' : ''}>
              <span class="exam-sub-name" style="font-weight:600;">
                ${itemLiveBadge} ${label}
              </span>
            </label>
            ${locked ? `<span style="color:#d9534f;font-size:0.75em;">🔒 ${elig.message}</span>` : `<a href="#" onclick="openExamDirectory('${item.name}'); return false;" style="color:#007bff;font-size:0.75em;font-weight:400;text-decoration:underline;">Know more</a>`}
          </div>
          <div class="exam-sub-date" style="margin-left:24px;">${dateDisplay}</div>
        </div>`;
    }).join('');

    const groupCard = document.createElement('div');
    groupCard.className = 'exam-group-card';
    groupCard.style.marginBottom = '6px';
    groupCard.innerHTML = `
      <div class="exam-group-header" onclick="this.parentElement.classList.toggle('open')">
        <div class="exam-group-title">
          ${title}
          ${anyLive ? `<span class="live-badge" style="font-size:0.8em;">LIVE<span class="live-indicator"></span></span>` : ''}
        </div>
        <span class="exam-group-chevron">▼</span>
      </div>
      <div class="exam-group-body">
        ${subItemsHtml}
      </div>
    `;

    groupCard.querySelectorAll(`.${checkboxClass}`).forEach(cb => {
      cb.addEventListener('change', (e) => {
        if (e.target.checked) {
          state.selectedExams.push(e.target.value);
        } else {
          state.selectedExams = state.selectedExams.filter(id => id !== e.target.value);
        }
        validateTab();
      });
    });

    if (anyLive) {
      liveExams.push(groupCard);
    } else {
      otherExams.push(groupCard);
    }
  };

  relevantExams.forEach(exam => {
    // ── AAI: skip aai_atc standalone ─────────────────────────────────────────
    if (exam.id === 'aai_atc') return;

    // ── AAI JE group card ────────────────────────────────────────────────────
    if (exam.id === 'aai_je' && (hasAaiJeMain || hasAaiAtcMain) && !aaiGroupRenderedMain) {
      aaiGroupRenderedMain = true;
      const aaiJe = exam;
      const aaiAtc = masterExamsDatabase.find(e => e.id === 'aai_atc');
      const jeIsLive = isExamActiveLive(aaiJe);
      const atcIsLive = aaiAtc ? isExamActiveLive(aaiAtc) : false;
      const aaiAnyLive = jeIsLive || atcIsLive;
      const groupTitle = jeIsLive && atcIsLive ? 'AAI JE / ATC'
        : jeIsLive ? 'AAI JE'
        : atcIsLive ? 'AAI ATC'
        : 'AAI JE / ATC';
      const jeLiveBadge = jeIsLive ? `<span class="live-badge">LIVE<span class="live-indicator"></span></span>` : '';
      const atcLiveBadge = atcIsLive ? `<span class="live-badge" style="font-size:0.8em;">LIVE<span class="live-indicator"></span></span> ` : '';
      const atcSmartDate = (aaiAtc && aaiAtc.status_code === 'UPCOMING' && new Date() >= new Date('2026-09-01'))
        ? 'Expected Registration: September 2026'
        : (aaiAtc ? aaiAtc.dateStr : 'Expected Registration: August 2026');

      const groupCard = document.createElement('div');
      groupCard.className = 'exam-group-card';
      groupCard.style.marginBottom = '6px';
      groupCard.innerHTML = `
        <div class="exam-group-header" onclick="this.parentElement.classList.toggle('open')">
          <div class="exam-group-title">
            ${getExamLogoHtml('aai_group')}
            <span>${groupTitle}</span>
            ${aaiAnyLive ? `<span class="live-badge" style="font-size:0.8em;">LIVE<span class="live-indicator"></span></span>` : ''}
          </div>
          <span class="exam-group-chevron">▼</span>
        </div>
        <div class="exam-group-body">
          <div class="exam-sub-item">
            <div class="exam-sub-name">${jeLiveBadge} 👷 AAI Junior Executive (JE)
              <a href="#" onclick="openExamDirectory('AAI Junior Executive'); return false;" style="color:#007bff; font-size:0.75em; font-weight:400; text-decoration:underline; margin-left:6px;">Know more</a>
            </div>
            <div class="exam-sub-date">${aaiJe.dateStr}</div>
          </div>
          ${aaiAtc ? `<div class="exam-sub-item">
            <div class="exam-sub-name">${atcLiveBadge}✈️ AAI ATC (Air Traffic Controller)
              <a href="https://www.aai.aero/en/careers/recruitment" target="_blank" style="color:#007bff; font-size:0.75em; font-weight:400; text-decoration:underline; margin-left:6px;">Official Site</a>
            </div>
            <div class="exam-sub-date">${atcSmartDate}</div>
          </div>` : ''}
        </div>
      `;
      if (aaiAnyLive) {
        liveExams.push(groupCard);
      } else {
        otherExams.push(groupCard);
      }
      return;
    }

    // ── GATE group card (only when 2+ GATE papers in relevant list) ──────────
    if (exam.id.startsWith('gate_') && useGateGroup && !gateGroupRendered) {
      gateGroupRendered = true;
      buildExamGroupCard({
        title: `${getExamLogoHtml('gate_group')}<span>GATE</span>`,
        examsList: gateExamsInList,
        checkboxClass: 'gate-checkbox'
      });
      return;
    }

    // ── Skip remaining GATE papers when group already rendered ────────────────
    if (exam.id.startsWith('gate_') && useGateGroup) return;

    // ── RRB NTPC group card (RRB UG & Graduate) ───────────────────────────────
    if (exam.id.startsWith('rrb_ntpc_') && useRrbGroup && !rrbGroupRendered) {
      rrbGroupRendered = true;
      buildExamGroupCard({
        title: `${getExamLogoHtml('rrb_group')}<span>RRB NTPC</span>`,
        examsList: rrbExamsInList,
        checkboxClass: 'rrb-checkbox',
        getItemLabel: (item) => (item.id === 'rrb_ntpc_ug' ? 'RRB UG' : 'RRB Graduate')
      });
      return;
    }

    // ── Skip remaining RRB NTPC items when group already rendered ─────────────
    if (exam.id.startsWith('rrb_ntpc_') && useRrbGroup) return;

    // ── Regular exam card ─────────────────────────────────────────────────────
    const eligibility = evaluateEligibility(exam.id);
    const isOpen = isExamActiveLive(exam);

    const item = document.createElement('div');
    item.className = 'exam-item';

    if (!eligibility.eligible) {
      item.classList.add('locked');
      item.style.opacity = '0.5';
      item.style.pointerEvents = 'none';
      item.innerHTML = `
        <label>
          <input type="checkbox" value="${exam.id}" disabled>
          ${getExamLogoHtml(exam.id)}
          <span>${exam.name}</span>
        </label>
        <span class="exam-date" style="color:#d9534f; font-weight:bold;">🔒 ${eligibility.message}</span>
      `;
      otherExams.push(item);
    } else {
      const liveBadge = isOpen ? `<span class="live-badge">LIVE<span class="live-indicator"></span></span>` : '';
      let displayDate = exam.display_text || exam.dateStr || '';
      if (exam.status_code) {
        if (exam.status_code === 'LIVE_ADMIT_CARD' || exam.status_code === 'LIVE_CITY_INTIMATION') {
          displayDate = `<span style="background-color: #0b1c5f; color: white; padding: 4px 8px; border-radius: 4px; font-weight: bold;">${displayDate}</span>`;
        } else if (exam.status_code === 'LIVE_RESULTS') {
          displayDate = `<span style="background-color: #28a745; color: white; padding: 4px 8px; border-radius: 4px; font-weight: bold;">${displayDate}</span>`;
        }
      } else {
        if (exam.dateStr && (exam.dateStr.toLowerCase().includes("admit card released") || exam.dateStr.toLowerCase().includes("city intimation live"))) {
          displayDate = `<span style="background-color: #0b1c5f; color: white; padding: 4px 8px; border-radius: 4px; font-weight: bold;">${exam.dateStr}</span>`;
        } else if (exam.dateStr && exam.dateStr.toLowerCase().includes("results announced")) {
          displayDate = `<span style="background-color: #28a745; color: white; padding: 4px 8px; border-radius: 4px; font-weight: bold;">${exam.dateStr}</span>`;
        }
      }
      item.innerHTML = `
        <label>
          <input type="checkbox" value="${exam.id}">
          ${getExamLogoHtml(exam.id)}
          <span>${exam.name} <a href="#" onclick="openExamDirectory('${exam.name}'); return false;" style="color: #007bff; text-decoration: underline; font-size: 0.8em; margin-left: 8px;">Know about your exam</a></span>
        </label>
        <span class="exam-date">${liveBadge}${displayDate}</span>
      `;
      const checkbox = item.querySelector('input');
      checkbox.addEventListener('change', (e) => {
        if (e.target.checked) {
          state.selectedExams.push(exam.id);
        } else {
          state.selectedExams = state.selectedExams.filter(id => id !== exam.id);
        }
        validateTab();
      });
      if (isOpen) {
        liveExams.push(item);
      } else {
        otherExams.push(item);
      }
    }
  });


  // Admit Card / City Intimation Alert Banner: only include exams where Admit Card or City Intimation is ACTUALLY LIVE
  const admitCardExams = relevantExams.filter(e => {
    if (!isExamActiveLive(e)) return false;
    if (e.status_code === 'LIVE_ADMIT_CARD' || e.status_code === 'LIVE_CITY_INTIMATION') return true;
    if (e.dateStr && (e.dateStr.toLowerCase().includes('admit card released') || e.dateStr.toLowerCase().includes('city intimation live'))) {
      return true;
    }
    return false;
  });
  if (admitCardExams.length > 0) {
    const hasCity = admitCardExams.some(e => e.status_code === 'LIVE_CITY_INTIMATION' || (e.dateStr && e.dateStr.toLowerCase().includes('city intimation')));
    const bannerTitle = hasCity ? 'ADMIT CARD / CITY INTIMATION RELEASED' : 'ADMIT CARD RELEASED';
    const banner = document.createElement('div');
    banner.className = 'admit-card-banner';
    banner.innerHTML = `
      <div style="display:flex; align-items:center; gap:10px;">
        <span style="font-size:1.4em;">🎫</span>
        <div>
          <div style="font-weight:bold; font-size:0.95em; letter-spacing:0.5px;">${bannerTitle}</div>
          <div style="font-size:0.85em; opacity:0.95;">
            ${admitCardExams.map(e => `<strong>${e.name}</strong>: ${e.dateStr}`).join(' | ')}
          </div>
        </div>
      </div>
      <button onclick="openExamDirectory('${admitCardExams[0].name}')" style="background:#ffeb3b; color:#0b1c5f; border:none; padding:6px 14px; border-radius:20px; font-weight:bold; cursor:pointer; font-size:0.85em; white-space:nowrap;">Official Info</button>
    `;
    examSelectionList.appendChild(banner);
  }

  if (liveExams.length > 0) {
    const liveHeader = document.createElement('h3');
    liveHeader.className = 'group-title';
    liveHeader.style.color = '#d9534f';
    liveHeader.style.marginTop = '0';
    liveHeader.textContent = '🔥 Live Exams';
    examSelectionList.appendChild(liveHeader);
    liveExams.forEach(item => examSelectionList.appendChild(item));
  }

  if (otherExams.length > 0) {
    const otherHeader = document.createElement('h3');
    otherHeader.className = 'group-title';
    otherHeader.textContent = liveExams.length > 0 ? '📅 Upcoming & Closed Exams' : '📅 Available Exams';
    examSelectionList.appendChild(otherHeader);
    otherExams.forEach(item => examSelectionList.appendChild(item));
  }
}

function renderTab4Catalogue() {
  finalCatalogueList.innerHTML = '';
  
  const finalExams = masterExamsDatabase.filter(exam => state.selectedExams.includes(exam.id));
  
  if (finalExams.length === 0) {
    finalCatalogueList.innerHTML = '<p style="text-align:center; color: var(--text-muted);">No specific exams selected. Please go back and choose exams.</p>';
    return;
  }

  const coreExams = finalExams.filter(exam => exam.category === 'Core Science & Engineering');
  const govtExams = finalExams.filter(exam => exam.category === 'Government & Banking');

  const renderSection = (title, examsArray) => {
    if (examsArray.length === 0) return;

    const sectionTitle = document.createElement('h3');
    sectionTitle.innerText = title;
    sectionTitle.style.marginTop = '20px';
    sectionTitle.style.marginBottom = '10px';
    sectionTitle.style.color = 'var(--text-main)';
    sectionTitle.style.borderBottom = '1px solid var(--border-color)';
    sectionTitle.style.paddingBottom = '5px';
    finalCatalogueList.appendChild(sectionTitle);

    examsArray.forEach(exam => {
      const item = document.createElement('div');
      item.className = 'exam-item';
      item.style.flexDirection = 'column';
      item.style.alignItems = 'flex-start';
      item.style.gap = '10px';

      // Generate calendar link for every exam
      const calLink = getGoogleCalendarLink(exam);
      let btnText = "📅 Add Notification Reminder to Google Calendar";
      if (!exam.hasExactDate && exam.calDate) {
        btnText = "📅 Set Reminder to Check Notification Status";
      }
      
      const calBtnHtml = `
        <a href="${calLink}" target="_blank" class="calendar-btn">
          ${btnText}
        </a>
      `;

      const isOpen = isExamActiveLive(exam);
      const liveBadge = isOpen ? `<span class="live-badge">LIVE<span class="live-indicator"></span></span>` : '';

      item.innerHTML = `
        <div style="width: 100%;">
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size: 1.1em; font-weight: 600; color: var(--text-main); margin-bottom: 5px;">
            ${getExamLogoHtml(exam.id)}
            <span>${exam.name} <a href="#" onclick="openExamDirectory('${exam.name}'); return false;" style="color: #007bff; text-decoration: underline; font-size: 0.8em; margin-left: 8px;">Know about your exam</a></span>
          </div>
          <div style="color: var(--text-muted); font-size: 0.9em; margin-bottom: 5px;">
            ${exam.desc}
          </div>
          <div style="color: var(--text-main); font-weight: bold; font-size: 0.95em; margin-bottom: 15px;">
            ${liveBadge}${exam.dateStr}
          </div>
          ${exam.syllabus_summary ? `<div style="font-size: 0.85em; background: rgba(0,0,0,0.03); padding: 8px; border-radius: 4px; margin-bottom: 10px; width: 100%;"><strong>Syllabus Highlights:</strong><br>${exam.syllabus_summary.replace(/\n/g, '<br>')}</div>` : ''}
          <div style="display: flex; gap: 10px; flex-wrap: wrap;">
            ${calBtnHtml}
            ${exam.syllabus_link === '' ? `<span style="display: inline-block; font-size: 0.85em; color: #856404; background: #fff3cd; border: 1px solid #ffc107; padding: 8px 12px; border-radius: 4px; font-weight: bold;">🔔 Official Website: To Be Announced</span>` : exam.syllabus_link ? `<a href="${exam.syllabus_link}" target="_blank" style="display: inline-block; font-size: 0.85em; color: white; background: #28a745; padding: 8px 12px; border-radius: 4px; text-decoration: none; font-weight: bold;">🌐 Official Website</a>` : ''}
          </div>
        </div>
      `;
      finalCatalogueList.appendChild(item);
    });
  };

  renderSection('Core Science & Engineering', coreExams);
  renderSection('Government & Banking', govtExams);
}

function getGoogleCalendarLink(exam) {
  // Only called if exam.hasExactDate is true.
  // Using a fallback date here just in case.
  const d = new Date(exam.calDate || new Date());
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  
  const dateStrUrl = `${year}${month}${day}/${year}${month}${day}`;
  
  let eventTitle = `Reminder: ${exam.name} Notification`;
  if (!exam.hasExactDate) {
      eventTitle = `Check ${exam.name} Registration Status`;
  } else if (exam.dateStr && exam.dateStr.toLowerCase().includes("last date")) {
      eventTitle = `URGENT: Apply for ${exam.name} (Deadline Approaching)`;
  }
  
  const text = encodeURIComponent(eventTitle);
  const details = encodeURIComponent(`${exam.dateStr}. Check the official website.\n\nGenerated via SearchPariksha.`);
  
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${text}&dates=${dateStrUrl}&details=${details}`;
}

function showTab(index) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.getElementById(`tab-${index}`).classList.add('active');
  
  btnBack.style.visibility = index === 1 ? 'hidden' : 'visible';
  btnNext.style.display = index === 1 ? 'none' : '';
  
  const homeBtn = document.getElementById('home-btn');
  if (homeBtn) {
    homeBtn.style.display = index === 1 ? 'none' : 'flex';
  }
  
  // Auto-scroll to top ONLY for mobile screens
  if (window.innerWidth <= 768) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  
  // Show the "Know Your Exams" widget ONLY on tabs 3 and 4
  const infoWidget = document.querySelector('.info-widget');
  if (infoWidget) {
    infoWidget.style.display = (index === 3 || index === 4) ? 'block' : 'none';
  }
  
  updateHistoryBars();
  validateTab();
}

function goHome() {
  state.currentTab = 1;
  state.selectedCourse = null;
  state.selectedYear = null;
  state.selectedBranch = null;
  state.selectedExams = [];
  
  // Reset UI elements
  document.querySelectorAll('.option-card').forEach(c => c.classList.remove('selected'));
  document.querySelectorAll('.year-card').forEach(c => c.classList.remove('selected'));
  const branchInput = document.getElementById('branch-input');
  if (branchInput) branchInput.value = "";
  
  showTab(1);
}

document.getElementById('home-btn').addEventListener('click', goHome);

function goNext() {
  if (state.currentTab === 2) {
    renderTab3Exams();
  } else if (state.currentTab === 3) {
    renderTab4Catalogue();
  }
  
  if (state.currentTab < 4) {
    state.currentTab++;
    showTab(state.currentTab);
  }
}

function goBack() {
  // If we are in Tab 5, returning takes us back to our previous tab
  if (document.getElementById('tab-5').classList.contains('active')) {
    document.getElementById('tab-5').classList.remove('active');
    showTab(state.currentTab);
    return;
  }
  
  if (state.currentTab > 1) {
    state.currentTab--;
    showTab(state.currentTab);
  }
}

// --- Exam Directory (Tab 5) Logic ---
const directoryList = document.getElementById('directory-list');
const examSearchInput = document.getElementById('exam-search');
const browseDirectoryBtn = document.getElementById('browse-directory-btn');

function renderExamDirectory(searchTerm = "") {
  if (!directoryList) return;
  directoryList.innerHTML = '';
  const term = searchTerm.toLowerCase();

  const filteredExams = masterExamsDatabase.filter(exam =>
    exam.name.toLowerCase().includes(term) ||
    exam.desc.toLowerCase().includes(term) ||
    exam.category.toLowerCase().includes(term)
  );

  if (filteredExams.length === 0) {
    directoryList.innerHTML = '<p style="text-align:center; color: var(--text-muted);">No exams found matching your search.</p>';
    return;
  }

  // Helper: determine if an exam is live
  const isExamLive = (exam) => isExamActiveLive(exam);

  // Helper: get smart dateStr (auto-bump month for UPCOMING AAI ATC)
  const getSmartDate = (exam) => {
    if (exam.id === 'aai_atc' && exam.status_code === 'UPCOMING') {
      const now = new Date();
      // If we're past August 2026, show September
      if (now >= new Date('2026-09-01')) return 'Expected Registration: September 2026';
    }
    return exam.dateStr;
  };

  // Check if AAI JE and ATC are both in filtered results — render as grouped card
  const hasAaiJe = filteredExams.some(e => e.id === 'aai_je');
  const hasAaiAtc = filteredExams.some(e => e.id === 'aai_atc');
  let aaiGroupRendered = false;

  filteredExams.forEach(exam => {
    // Skip aai_atc as standalone — it's handled inside the group card
    if (exam.id === 'aai_atc') return;

    // Render AAI group card when we hit aai_je
    if (exam.id === 'aai_je' && (hasAaiJe || hasAaiAtc) && !aaiGroupRendered) {
      aaiGroupRendered = true;
      const aaiJe = exam;
      const aaiAtc = masterExamsDatabase.find(e => e.id === 'aai_atc');

      const jeIsLive = isExamLive(aaiJe);
      const atcIsLive = aaiAtc ? isExamLive(aaiAtc) : false;
      const aaiAnyLive = jeIsLive || atcIsLive;
      const groupTitle = jeIsLive && atcIsLive ? 'AAI JE / ATC'
        : jeIsLive ? 'AAI JE'
        : atcIsLive ? 'AAI ATC'
        : 'AAI JE / ATC';
      const jeLiveBadge = jeIsLive ? `<span class="live-badge">LIVE<span class="live-indicator"></span></span>` : '';
      const atcLiveBadge = atcIsLive ? `<span class="live-badge" style="font-size:0.8em;">LIVE<span class="live-indicator"></span></span> ` : '';
      const atcDate = aaiAtc ? getSmartDate(aaiAtc) : 'Expected Registration: August 2026';

      const groupCard = document.createElement('div');
      groupCard.className = 'exam-group-card';
      groupCard.innerHTML = `
        <div class="exam-group-header" onclick="this.parentElement.classList.toggle('open')">
          <div class="exam-group-title">
            ${getExamLogoHtml('aai_group')}
            <span>${groupTitle}</span>
            ${aaiAnyLive ? `<span class="live-badge" style="font-size:0.8em;">LIVE<span class="live-indicator"></span></span>` : ''}
          </div>
          <span class="exam-group-chevron">▼</span>
        </div>
        <div class="exam-group-body">
          <div class="exam-sub-item">
            <div class="exam-sub-name">
              ${jeLiveBadge} 👷 AAI Junior Executive (JE)
            </div>
            <div class="exam-sub-date">${aaiJe.dateStr}</div>
            <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:4px;">
              ${aaiJe.syllabus_link ? `<a href="${aaiJe.syllabus_link}" target="_blank" style="font-size:0.8em; color:white; background:#28a745; padding:3px 9px; border-radius:4px; text-decoration:none; font-weight:bold;">🌐 Official Website</a>` : ''}
            </div>
          </div>
          ${aaiAtc ? `
          <div class="exam-sub-item">
            <div class="exam-sub-name">${atcLiveBadge}✈️ AAI ATC (Air Traffic Controller)</div>
            <div class="exam-sub-date">${atcDate}</div>
            <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:4px;">
              <a href="https://www.aai.aero/en/careers/recruitment" target="_blank" style="font-size:0.8em; color:white; background:#28a745; padding:3px 9px; border-radius:4px; text-decoration:none; font-weight:bold;">🌐 Official Website</a>
            </div>
          </div>` : ''}
        </div>
      `;
      directoryList.appendChild(groupCard);
      return;
    }

    // Regular exam item
    const item = document.createElement('div');
    item.className = 'exam-item';
    item.style.flexDirection = 'column';
    item.style.alignItems = 'flex-start';
    item.style.gap = '8px';

    const isOpen = isExamLive(exam);
    const liveBadge = isOpen ? `<span class="live-badge">LIVE<span class="live-indicator"></span></span>` : '';

    let dirDateDisplay = exam.dateStr || '';
    if (exam.status_code === 'LIVE_ADMIT_CARD' || exam.status_code === 'LIVE_CITY_INTIMATION' || (exam.status_code !== 'UPCOMING' && exam.status_code !== 'PAST' && exam.dateStr && (exam.dateStr.toLowerCase().includes("admit card released") || exam.dateStr.toLowerCase().includes("city intimation live")))) {
      dirDateDisplay = `<span style="background-color: #0b1c5f; color: white; padding: 3px 8px; border-radius: 4px; font-weight: bold; font-size: 0.9em;">${dirDateDisplay}</span>`;
    } else if (exam.status_code === 'LIVE_RESULTS' || (exam.dateStr && exam.dateStr.toLowerCase().includes("results announced"))) {
      dirDateDisplay = `<span style="background-color: #28a745; color: white; padding: 3px 8px; border-radius: 4px; font-weight: bold; font-size: 0.9em;">${dirDateDisplay}</span>`;
    }

    item.innerHTML = `
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size: 1.1em; font-weight: 600; color: var(--text-main);">
        ${getExamLogoHtml(exam.id)}
        <span>${exam.name}</span>
      </div>
      <div style="color: var(--text-muted); font-size: 0.9em;">
        ${exam.desc}
      </div>
      <div style="color: var(--text-main); font-weight: bold; font-size: 0.95em; margin-top: 2px;">
        ${liveBadge}${dirDateDisplay}
      </div>
      ${exam.syllabus_summary ? `<div style="margin-top: 10px; font-size: 0.85em; background: rgba(0,0,0,0.03); padding: 8px; border-radius: 4px; width: 100%;"><strong>Syllabus Highlights:</strong><br>${exam.syllabus_summary.replace(/\n/g, '<br>')}</div>` : ''}
      ${exam.syllabus_link === '' ? `<span style="margin-top: 5px; display: inline-block; font-size: 0.85em; color: #856404; background: #fff3cd; border: 1px solid #ffc107; padding: 4px 10px; border-radius: 4px; font-weight: bold;">🔔 Official Website: To Be Announced</span>` : exam.syllabus_link ? `<a href="${exam.syllabus_link}" target="_blank" style="margin-top: 5px; display: inline-block; font-size: 0.85em; color: white; background: #28a745; padding: 4px 10px; border-radius: 4px; text-decoration: none; font-weight: bold;">🌐 Official Website</a>` : ''}
    `;
    directoryList.appendChild(item);
  });
}


function openExamDirectory(searchTerm = "") {
  // Hide current tab
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  // Show Tab 5
  document.getElementById('tab-5').classList.add('active');
  
  // Set back button so they can return
  btnBack.style.visibility = 'visible';
  
  // Setup search
  if (examSearchInput) {
    examSearchInput.value = searchTerm;
  }
  renderExamDirectory(searchTerm);
}

// Event Listeners for Directory
if (examSearchInput) {
  examSearchInput.addEventListener('input', (e) => {
    renderExamDirectory(e.target.value);
  });
}

if (browseDirectoryBtn) {
  browseDirectoryBtn.addEventListener('click', () => {
    openExamDirectory("");
  });
}
