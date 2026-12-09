const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

const forceInfo = {
  weight: {
    title: "น้ำหนัก (Weight)",
    body: "แรงที่โลกดึงดูดวัตถุ มีทิศเข้าสู่ศูนย์กลางโลก ใกล้ผิวโลกมักเขียนลงในแนวดิ่งเสมอ",
    formula: "\\[W = mg\\]",
    vars: "W คือ น้ำหนัก (N), m คือ มวล (kg), g คือ ความเร่งโน้มถ่วง (≈ 9.8 m/s²)"
  },
  normal: {
    title: "แรงแนวฉาก (Normal Force)",
    body: "แรงสัมผัสที่พื้นหรือผิวรองรับกระทำต่อวัตถุ มีทิศตั้งฉากกับผิวสัมผัสเสมอ",
    formula: "\\[N = mg\\]",
    vars: "N คือ แรงแนวฉาก, m คือ มวล, g คือ ความเร่งโน้มถ่วง (กรณีพื้นราบและไม่มีแรงอื่นในแนวดิ่ง; บนพื้นเอียงมุม θ ได้ N = mg cos θ)"
  },
  tension: {
    title: "แรงตึงเชือก (Tension)",
    body: "แรงที่เชือกดึงวัตถุ มีทิศไปตามแนวเชือกและดึงออกจากวัตถุเสมอในแผนภาพวัตถุอิสระ",
    formula: "\\[T\\]",
    vars: "T คือ ขนาดแรงตึงเชือก หน่วยนิวตัน (N) โดยเชือกเบาที่คล้องรอกลื่นจะมีขนาดแรงตึงเท่ากันตลอดเส้น"
  },
  spring: {
    title: "แรงสปริง (Spring Force)",
    body: "แรงจากสปริงมีทิศต้านการยืดหรือหดของสปริง ตามกฎของฮุกในช่วงที่สปริงยังไม่เสียรูปถาวร",
    formula: "\\[F_s = kx\\]",
    vars: "Fs คือ แรงสปริง, k คือ ค่านิจสปริง (N/m), x คือ ระยะยืดหรือหดจากตำแหน่งสมดุล (m)"
  },
  friction: {
    title: "แรงเสียดทาน (Friction)",
    body: "แรงที่เกิดจากผิวสัมผัส มีทิศขนานผิวสัมผัสและต้านแนวโน้มการเคลื่อนที่หรือต้านการไถลสัมพัทธ์",
    formula: "\\[f_s \\le \\mu_s N,\\qquad f_k = \\mu_k N\\]",
    vars: "fs คือ แรงเสียดทานสถิต, fk คือ แรงเสียดทานจลน์, μ คือ สัมประสิทธิ์ความเสียดทาน"
  }
};

function typeset(target) {
  if (window.MathJax?.typesetPromise) {
    const els = target ? [target] : undefined;
    window.MathJax.typesetPromise(els).catch(() => { });
  }
}

function renderForceDetail(key = "weight") {
  const detail = $("#forceDetail");
  if (!detail) return;
  const item = forceInfo[key] || forceInfo.weight;
  detail.innerHTML = `
    <h4>${item.title}</h4>
    <p>${item.body}</p>
    <div class="formula">
      <p class="math">${item.formula}</p>
      <p>${item.vars}</p>
    </div>
  `;
  $$(".force-chip").forEach((btn) => btn.classList.toggle("active", btn.dataset.force === key));
  typeset(detail);
}

const quizSets = [
  [
    { q: "ข้อใดอธิบายแรงได้ถูกต้องที่สุด", o: ["แรงเป็นปริมาณเวกเตอร์ มีทั้งขนาดและทิศทาง", "แรงเป็นปริมาณสเกลาร์ มีเฉพาะขนาด", "วัตถุที่เคลื่อนที่ต้องมีแรงลัพธ์ไปทางเดียวกับความเร็วเสมอ", "แรงเกิดได้เฉพาะเมื่อวัตถุสัมผัสกัน"], a: 0, e: "แรงเป็นปริมาณเวกเตอร์ และอาจเป็นแรงสัมผัสหรือไม่สัมผัสก็ได้" },
    { q: "ก้อนหินวางนิ่งบนโต๊ะ แรงใดควรอยู่ใน FBD ของก้อนหิน", o: ["น้ำหนักและแรงแนวฉากจากโต๊ะ", "น้ำหนักและแรงที่ก้อนหินกดโต๊ะ", "แรงแนวฉากจากโต๊ะอย่างเดียว", "แรงที่โต๊ะถูกก้อนหินกดอย่างเดียว"], a: 0, e: "FBD ของก้อนหินต้องใส่แรงที่กระทำต่อก้อนหินเท่านั้น" },
    { q: "แรง 30 N และ 40 N ตั้งฉากกัน แรงลัพธ์มีขนาดเท่าใด", o: ["10 N", "50 N", "70 N", "1200 N"], a: 1, e: "ใช้ \\(F_R=\\sqrt{30^2+40^2}=50\\,\\text{N}\\)" },
    { q: "ถ้าแรงลัพธ์ที่กระทำต่อวัตถุเป็นศูนย์ วัตถุจะเป็นอย่างไร", o: ["หยุดนิ่งเท่านั้น", "เคลื่อนที่เร็วขึ้นเสมอ", "คงสภาพอยู่นิ่งหรือเคลื่อนที่ด้วยความเร็วคงตัว", "เคลื่อนที่เป็นวงกลมเสมอ"], a: 2, e: "นี่คือกฎข้อที่ 1 ของนิวตันหรือกฎความเฉื่อย" },
    { q: "วัตถุมวล 4 kg ถูกแรงลัพธ์ 20 N ความเร่งเท่าใด", o: ["5 m/s²", "16 m/s²", "24 m/s²", "80 m/s²"], a: 0, e: "จาก \\(a=F/m=20/4=5\\,\\text{m/s}^2\\)" },
    { q: "แรงกิริยาและแรงปฏิกิริยามีลักษณะอย่างไร", o: ["กระทำต่อวัตถุเดียวกัน", "ขนาดเท่ากัน ทิศตรงข้าม กระทำต่อคนละวัตถุ", "แรงปฏิกิริยามักมากกว่าแรงกิริยา", "เกิดเฉพาะเมื่อวัตถุอยู่นิ่ง"], a: 1, e: "คู่แรงตามกฎข้อที่ 3 กระทำต่อคนละวัตถุ จึงไม่หักล้างกันบนวัตถุเดียว" },
    { q: "แรงเสียดทานสถิตสูงสุดเขียนได้อย่างไร", o: ["\\(f_s=mg\\)", "\\(f_{s,max}=\\mu_sN\\)", "\\(f_k=\\mu_sN\\)", "\\(N=\\mu_smg\\)"], a: 1, e: "แรงเสียดทานสถิตเกิดจริงไม่เกิน \\(\\mu_sN\\)" },
    { q: "เมื่อวัตถุไถลบนพื้นแล้ว ควรใช้แรงเสียดทานชนิดใด", o: ["แรงเสียดทานสถิต", "แรงเสียดทานจลน์", "แรงแนวฉาก", "แรงตึงเชือก"], a: 1, e: "เมื่อผิวสัมผัสไถลสัมพัทธ์กัน ใช้ \\(f_k=\\mu_kN\\)" },
    { q: "ถ้าระยะระหว่างมวลสองก้อนเพิ่มเป็น 2 เท่า แรงโน้มถ่วงเปลี่ยนอย่างไร", o: ["เพิ่มเป็น 2 เท่า", "เพิ่มเป็น 4 เท่า", "เหลือ 1/2", "เหลือ 1/4"], a: 3, e: "เพราะ \\(F\\propto1/r^2\\) เมื่อ \\(r\\) เพิ่ม 2 เท่า แรงเหลือ \\(1/4\\)" },
    { q: "ขั้นตอนใดควรทำก่อนเขียนสมการ \\(\\sum F=ma\\)", o: ["แทนค่าทันที", "วาด FBD และเลือกแกน", "เดาคำตอบ", "ตัดแรงเสียดทานทิ้งเสมอ"], a: 1, e: "FBD และแกนช่วยกำหนดเครื่องหมายและแรงที่เกี่ยวข้องอย่างถูกต้อง" }
  ],
  [
    { q: "แรงแนวฉากมีทิศอย่างไร", o: ["ขนานกับผิวสัมผัส", "ตั้งฉากกับผิวสัมผัส", "ลงล่างเสมอ", "ไปทางเดียวกับความเร็วเสมอ"], a: 1, e: "Normal force ตั้งฉากกับพื้นหรือผิวที่รองรับวัตถุ" },
    { q: "แรง \\(F\\) ทำมุม \\(\\theta\\) กับแกน x องค์ประกอบแนว x คือข้อใด", o: ["\\(F_x=F\\sin\\theta\\)", "\\(F_x=F\\cos\\theta\\)", "\\(F_x=F/\\cos\\theta\\)", "\\(F_x=mg\\)"], a: 1, e: "เมื่อวัดมุมจากแกน x จะได้ \\(F_x=F\\cos\\theta\\)" },
    { q: "ลูกบอลลอยในอากาศหลังถูกเตะแล้ว ไม่คิดแรงต้านอากาศ มีแรงใดกระทำ", o: ["แรงเตะและน้ำหนัก", "แรงเตะเท่านั้น", "น้ำหนักเท่านั้น", "ไม่มีแรงใดเลย"], a: 2, e: "เมื่อเท้าไม่สัมผัสแล้ว แรงเตะไม่กระทำต่อบอล เหลือแรงโน้มถ่วง" },
    { q: "วัตถุมวลมากขึ้นแต่แรงลัพธ์เท่าเดิม ความเร่งจะเป็นอย่างไร", o: ["มากขึ้น", "น้อยลง", "เท่าเดิมเสมอ", "กลายเป็นศูนย์เสมอ"], a: 1, e: "จาก \\(a=F/m\\) เมื่อ \\(m\\) มากขึ้น ความเร่งลดลง" },
    { q: "บนพื้นราบ ไม่มีแรงอื่นในแนวดิ่ง แรงแนวฉากมีค่าเท่าใด", o: ["\\(N=mg\\)", "\\(N=ma\\)", "\\(N=\\mu mg\\)", "\\(N=Gm_1m_2/r^2\\)"], a: 0, e: "แนวดิ่งสมดุล จึงได้ \\(N-W=0\\) หรือ \\(N=mg\\)" },
    { q: "แรงเสียดทานมีทิศอย่างไรโดยทั่วไป", o: ["ต้านแนวโน้มการเคลื่อนที่หรือการไถล", "ไปทางเดียวกับแรงแนวฉาก", "ลงล่างเสมอ", "เข้าหาศูนย์กลางโลกเสมอ"], a: 0, e: "แรงเสียดทานเกิดตามผิวสัมผัสและต้านการไถลสัมพัทธ์" },
    { q: "ถ้า \\(\\mu_s=0.5\\) และ \\(N=40\\,\\text{N}\\) แรงเสียดทานสถิตสูงสุดเท่าใด", o: ["8 N", "20 N", "40 N", "80 N"], a: 1, e: "\\(f_{s,max}=\\mu_sN=0.5(40)=20\\,\\text{N}\\)" },
    { q: "แรงดึงดูดระหว่างมวลขึ้นกับปริมาณใด", o: ["มวลทั้งสองและระยะห่างระหว่างศูนย์กลางมวล", "สีของวัตถุ", "พื้นที่ผิวเท่านั้น", "ความเร็วเสียง"], a: 0, e: "กฎความโน้มถ่วงสากลคือ \\(F=Gm_1m_2/r^2\\)" },
    { q: "กราฟ \\(a-t\\) ของการตกอิสระใกล้ผิวโลก ไม่คิดแรงต้านอากาศ ควรเป็นอย่างไร", o: ["เส้นตรงแนวนอนที่ค่าใกล้ \\(g\\)", "เส้นโค้งเพิ่มขึ้นตลอด", "เส้นตรงเอียงขึ้น", "เป็นศูนย์ตลอด"], a: 0, e: "ความเร่งโน้มถ่วงใกล้ผิวโลกถือว่าคงตัว" },
    { q: "เหตุใดต้องเขียนคำอธิบายสัญลักษณ์แรงในช่วงฝึก FBD", o: ["เพื่อไม่ให้สับสนว่าแรงใดกระทำต่อวัตถุใด", "เพื่อทำให้รูปสวยเท่านั้น", "เพื่อเลี่ยงการใช้สมการ", "เพราะแรงไม่มีทิศทาง"], a: 0, e: "การระบุเช่น \\(N\\) คือแรงที่โต๊ะดันก้อนหิน ช่วยป้องกันการใส่แรงผิดวัตถุ" }
  ]
];

let activeSet = 0;
let activeQuestion = 0;
const answers = [Array(10).fill(null), Array(10).fill(null)];

function renderQuiz() {
  const item = quizSets[activeSet][activeQuestion];
  const statusEl = $("#quizStatus");
  const qEl = $("#quizQuestion");
  const symEl = $("#quizSymbols");
  const optEl = $("#quizOptions");
  const fbEl = $("#quizFeedback");
  if (!statusEl || !qEl || !optEl || !fbEl) return;

  statusEl.textContent = `ชุดที่ ${activeSet + 1} | ข้อ ${activeQuestion + 1} จาก 10`;
  qEl.innerHTML = item.q;
  const formulaText = [item.q, ...item.o, item.e].join(" ");
  const hasFormula = formulaText.includes("\\(") || formulaText.includes("\\[");
  if (symEl) {
    symEl.classList.toggle("show", hasFormula);
    symEl.innerHTML = hasFormula
      ? "คำอธิบายสัญลักษณ์ที่อาจพบ: \\(F\\) คือแรง, \\(F_R\\) คือแรงลัพธ์, \\(m\\) คือมวล, \\(a\\) คือความเร่ง, \\(N\\) คือแรงแนวฉาก, \\(\\mu\\) คือสัมประสิทธิ์ความเสียดทาน, \\(r\\) คือระยะห่าง"
      : "";
  }
  optEl.innerHTML = item.o.map((option, index) => {
    const chosen = answers[activeSet][activeQuestion];
    const cls = chosen === null ? "" : index === item.a ? "correct" : index === chosen ? "wrong" : "";
    return `<button class="quiz-option ${cls}" data-index="${index}">${option}</button>`;
  }).join("");
  const chosen = answers[activeSet][activeQuestion];
  fbEl.innerHTML = chosen === null
    ? "เลือกคำตอบเพื่อดูเฉลย"
    : `${chosen === item.a ? "ถูกต้อง" : "ยังไม่ถูก"}: ${item.e}`;
  $$(".quiz-tab").forEach((btn) => btn.classList.toggle("active", Number(btn.dataset.set) === activeSet));
  typeset(document.querySelector(".quiz-card"));
}

function bindEvents() {
  const menuBtn = $("#menuBtn");
  const sideNav = $("#sideNav");
  if (menuBtn && sideNav) {
    menuBtn.addEventListener("click", () => {
      const open = sideNav.classList.toggle("open");
      menuBtn.setAttribute("aria-expanded", String(open));
    });
    $$("#sideNav a").forEach((a) => {
      a.addEventListener("click", () => {
        sideNav.classList.remove("open");
        menuBtn.setAttribute("aria-expanded", "false");
      });
    });
  }

  $$(".force-chip").forEach((btn) => btn.addEventListener("click", () => renderForceDetail(btn.dataset.force)));

  const quizOptions = $("#quizOptions");
  if (quizOptions) {
    quizOptions.addEventListener("click", (event) => {
      const btn = event.target.closest(".quiz-option");
      if (!btn) return;
      answers[activeSet][activeQuestion] = Number(btn.dataset.index);
      renderQuiz();
    });
  }
  $("#prevQuestion")?.addEventListener("click", () => {
    activeQuestion = Math.max(0, activeQuestion - 1);
    renderQuiz();
  });
  $("#nextQuestion")?.addEventListener("click", () => {
    activeQuestion = Math.min(9, activeQuestion + 1);
    renderQuiz();
  });
  $("#resetQuiz")?.addEventListener("click", () => {
    answers[activeSet] = Array(10).fill(null);
    activeQuestion = 0;
    renderQuiz();
  });
  $$(".quiz-tab").forEach((btn) => btn.addEventListener("click", () => {
    activeSet = Number(btn.dataset.set);
    activeQuestion = 0;
    renderQuiz();
  }));
}

document.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  renderForceDetail();
  window.PhysicsSims?.initAll();
  renderQuiz();
});
