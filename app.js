/* مذاكرة AI — تطبيق مذاكرة من PDF
   قراءة النص في المتصفح بـ pdf.js، والتوليد عبر بروكسي مجاني (من غير أي مفتاح في الصفحة). */

const PROXY = 'https://tutor-proxy.hishamhero9.workers.dev';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

window.__mk = null;
const state = {
  fileName: '',
  pages: [],          // [{n, text}]
  chapters: [],       // [{title, text}]
  current: 0,
  board: null,
  boardPlan: null,
  boardAnim: null,
  lastQuestions: null,
  lastSummary: null,
};

window.__mk = state;

/* ============================ أدوات عامة ============================ */

function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}

function status(el, html, isErr = false) {
  el.innerHTML = html;
  el.classList.remove('hidden');
  el.classList.toggle('err', isErr);
}

function showScreen(name) {
  $$('.screen').forEach(s => s.classList.remove('active'));
  const el = $('#screen-' + name);
  if (el) el.classList.add('active');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

const AR_NUM = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
const arNum = n => String(n).replace(/\d/g, d => AR_NUM[+d]);
const AR_LETTER = ['أ','ب','ج','د','هـ','و'];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ============================ قراءة الـ PDF ============================ */

if (window.pdfjsLib) {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
}

function pageText(tc) {
  const items = tc.items.filter(i => i.str && i.str.trim());
  if (!items.length) return '';
  const rtl = items.filter(i => i.dir === 'rtl').length >= items.length / 2;
  // تجميع في سطور حسب y
  const rows = [];
  for (const it of items) {
    const y = it.transform[5];
    let row = rows.find(r => Math.abs(r.y - y) <= 2.5);
    if (!row) { row = { y, items: [] }; rows.push(row); }
    row.items.push(it);
  }
  rows.sort((a, b) => b.y - a.y);
  const lines = rows.map(r => {
    // العربي بيتقرا من اليمين للشمال: نرتب بالمحور الأفقي تنازلي
    const sorted = r.items.slice().sort((a, b) => rtl ? b.transform[4] - a.transform[4] : a.transform[4] - b.transform[4]);
    let s = '';
    for (const it of sorted) {
      const piece = String(it.str);
      if (s && !/\s$/.test(s) && !/^\s/.test(piece)) s += ' ';
      s += piece;
    }
    return s.replace(/\s+/g, ' ').trim();
  }).filter(Boolean);
  return lines.join('\n');
}

async function readPdf(file) {
  const buf = await file.arrayBuffer();
  const doc = await pdfjsLib.getDocument({ data: buf }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    const text = normalizeAr(pageText(tc)
      .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
      .replace(/[ \t]+/g, ' ')
      .trim());
    pages.push({ n: i, text });
  }
  return { pages, numPages: doc.numPages };
}

const CHAPTER_HEAD_RE = /(?:الفصل|الباب|الوحدة|المحاضرة|الجزء)\s+(?:الأول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|الحادي عشر|الثاني عشر|[٠-٩\d]+)/g;

/* بعض ملفات الـPDF بتفكّك لام-ألف ("األول" بدل "الأول") — بنصلّحها للمطابقة بس،
   بنفس الطول عشان أماكن الحروف تفضل زي ما هي */
function normalizeAr(t) {
  return t.replace(/األ/g, 'الأ').replace(/اإل/g, 'الإ').replace(/اآل/g, 'الآ').replace(/ىل/g, 'لى').replace(/ىل/g, 'لى');
}

function buildChapters(pages) {
  const all = pages.map(p => p.text).join('\n');
  const norm = normalizeAr(all);
  const marks = [];
  let m;
  CHAPTER_HEAD_RE.lastIndex = 0;
  while ((m = CHAPTER_HEAD_RE.exec(norm)) !== null) {
    const from = m.index;
    const lineEnd = all.indexOf('\n', from);
    const stop = lineEnd === -1 ? Math.min(all.length, from + 80) : Math.min(lineEnd, from + 80);
    let title = all.slice(from, stop).replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim();
    const colon = title.search(/[:：]/);
    if (colon > 3) title = title.slice(0, colon);
    title = title.slice(0, 46).replace(/\s+\S*$/, '');
    marks.push({ title, index: from });
  }
  const clean = t => t.replace(/[\u200e\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim();
  if (marks.length >= 2) {
    const out = [];
    for (let i = 0; i < marks.length; i++) {
      const start = marks[i].index;
      const end = i + 1 < marks.length ? marks[i + 1].index : all.length;
      const body = clean(all.slice(start, end));
      if (body.length > 120) out.push({ title: marks[i].title, text: body });
    }
    if (out.length >= 2) return out;
  }
  // مفيش فصول واضحة: نقسّم على أجزاء
  const parts = Math.min(4, Math.max(1, Math.ceil(pages.length / 3)));
  const per = Math.ceil(pages.length / parts);
  const out = [];
  for (let i = 0; i < parts; i++) {
    const chunk = pages.slice(i * per, (i + 1) * per);
    if (!chunk.length) continue;
    const text = clean(chunk.map(p => p.text).join(' '));
    if (text.length < 80) continue;
    out.push({
      title: parts === 1 ? 'المحاضرة كلها' : `الجزء ${arNum(i + 1)} (صفحة ${arNum(chunk[0].n)}–${arNum(chunk[chunk.length - 1].n)})`,
      text,
    });
  }
  return out;
}

/* ============================ الرفع ============================ */

const drop = $('#dropZone');
const fileInput = $('#fileInput');

['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => {
  const f = e.dataTransfer?.files?.[0];
  if (f) handleFile(f);
});
fileInput.addEventListener('change', e => {
  const f = e.target.files?.[0];
  if (f) handleFile(f);
});

async function handleFile(file) {
  if (!/\.pdf$/i.test(file.name)) return toast('الملف لازم يكون PDF');
  state.fileName = file.name;
  $('#fileName').textContent = file.name;
  $('#fileInfo').textContent = 'بنقرا الملف...';
  $('#fileCard').classList.remove('hidden');
  $('#chapterCard').classList.add('hidden');
  $('#actions').classList.add('hidden');
  $('#fileWarn').classList.add('hidden');

  try {
    const { pages, numPages } = await readPdf(file);
    const total = pages.reduce((a, p) => a + p.text.length, 0);
    $('#fileInfo').textContent = `${arNum(numPages)} صفحة · ${arNum(total)} حرف مقروء`;

    if (total < 200) {
      $('#fileWarn').classList.remove('hidden');
      $('#fileWarn').textContent =
        'الـ PDF ده صور ممسوحة (مفيش نص جواه). مفيش طريقة نقرا منه كلام، فمحتاج نسخة فيها نص (PDF متولّد من Word أو من الكتاب الأصلي، أو تعمل OCR الأول).';
      return;
    }
    const lowPages = pages.filter(p => p.text.length < 15).length;
    if (lowPages > numPages * 0.5) {
      $('#fileWarn').classList.remove('hidden');
      $('#fileWarn').textContent =
        'أغلب الصفحات مفيهاش نص (صور ممسوحة). ممكن نكمل بالصفحات اللي فيها نص، لكن الأفضل نسخة فيها نص كامل.';
    }

    state.pages = pages;
    state.chapters = buildChapters(pages);
    if (!state.chapters.length) {
      $('#fileWarn').classList.remove('hidden');
      $('#fileWarn').textContent = 'مقدرناش نطلع نص منظم من الملف. جرب PDF تاني فيه نص عربي.';
      return;
    }
    fillChapterSelects();
    $('#chapterCard').classList.remove('hidden');
    $('#actions').classList.remove('hidden');
    $('#chapterHint').textContent = `لقينا ${arNum(state.chapters.length)} جزء/فصل. تقدر تختار اللي تحبه في أي أداة.`;
    toast('الملف جاهز');
  } catch (err) {
    console.error(err);
    $('#fileWarn').classList.remove('hidden');
    $('#fileWarn').textContent = 'حصلت مشكلة في قراءة الملف: ' + (err?.message || err);
  }
}

function fillChapterSelects() {
  const opts = state.chapters
    .map((c, i) => `<option value="${i}">${esc(c.title)} · ${arNum(c.text.length)} حرف</option>`)
    .join('');
  ['#chapterSelect', '#qChapter', '#bChapter', '#sChapter'].forEach(sel => {
    const el = $(sel);
    if (el) el.innerHTML = opts;
  });
}

$('#btnClear').addEventListener('click', () => {
  state.pages = []; state.chapters = []; state.current = 0;
  fileInput.value = '';
  $('#fileCard').classList.add('hidden');
  $('#chapterCard').classList.add('hidden');
  $('#actions').classList.add('hidden');
});

$$('.action').forEach(b => b.addEventListener('click', () => showScreen(b.dataset.go)));
$$('[data-back]').forEach(b => b.addEventListener('click', () => showScreen('home')));

/* ============================ الاتصال بالبروكسي ============================ */

/* البرومبتات — نفس اللي في البروكسي، وبتستخدم هنا كخطة بديلة لو /gen مش متاح */
function buildPrompt(task, body) {
  const text = String(body.text || '').slice(0, 15000);
  const chapter = String(body.chapter || '').slice(0, 120);
  if (task === 'questions') {
    const count = Math.max(3, Math.min(40, +body.count || 10));
    const qtype = body.qtype === 'tf' ? 'صح/غلط فقط' : body.qtype === 'mcq' ? 'اختيار من متعدد فقط' : 'مختلط (نص صح/غلط ونص اختيار من متعدد)';
    return `انت بتعمل أسئلة امتحان من محتوى محاضرة جامعية عربية${chapter ? ' (الفصل: ' + chapter + ')' : ''}.

اعمل ${count} سؤال، النوع: ${qtype}.

شروط:
- كل سؤال من محتوى النص اللي تحت، مفيش معلومة من بره النص.
- عربي بسيط وواضح، جمل قصيرة.
- ممنوع أي كلام عن مستوى الصعوبة أو ترقيم جوه السؤال.
- صح/غلط: عبارة واحدة، والإجابة true أو false.
- اختيار من متعدد: 4 اختيارات، واحد صح.

رد بـ JSON بس بالشكل:
{"questions":[{"type":"tf","q":"العبارة","answer":true},{"type":"mcq","q":"السؤال","options":["أ","ب","ج","د"],"answer":2}]}

النص:
"""
${text}
"""`;
  }
  if (task === 'board') {
    const points = Math.max(3, Math.min(9, +body.points || 5));
    return `انت مدرس بيشرح على سبورة${chapter ? ' (الفصل: ' + chapter + ')' : ''}. اعمل ${points} نقطة شرح مرتبة من النص اللي تحت.
لكل نقطة: head = الفكرة الأساسية في سطر قصير (4-10 كلمات)، baladi = شرحها بالعامية المصرية في سطر أو اتنين.
رد بـ JSON بس: {"title":"عنوان قصير","points":[{"head":"الفكرة","baladi":"الشرح بالعامية"}]}

النص:
"""
${text}
"""`;
  }
  const req = String(body.request || 'لخص الفصل').slice(0, 200);
  return `لخّص النص اللي تحت حسب الطلب ده: "${req}"${chapter ? ' (الفصل: ' + chapter + ')' : ''}.
عنوانين واضحة ونقاط قصيرة تحت كل عنوان، من غير حشو.
رد بـ JSON بس: {"title":"عنوان التلخيص","sections":[{"heading":"عنوان فرعي","bullets":["نقطة","نقطة"]}],"note":"اختياري"}

النص:
"""
${text}
"""`;
}

function parseLoose(raw) {
  if (!raw) return null;
  let s = String(raw).trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a === -1 || b <= a) return null;
  const body = s.slice(a, b + 1).replace(/,\s*([}\]])/g, '$1');
  try { return JSON.parse(body); } catch { return null; }
}

/* البروكسي الجديد /gen، ولو مش موجود بنستخدم /ask اللي شغال بالفعل */
async function callGen(payload) {
  try {
    const res = await fetch(PROXY + '/gen', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const txt = await res.text();
    let data = null;
    try { data = JSON.parse(txt); } catch { throw new Error('رد غير مفهوم'); }
    if (!res.ok || data.error || !data.data) throw new Error(data.error || ('خطأ ' + res.status));
    return data;
  } catch (genErr) {
    return await callAsk(payload, genErr);
  }
}

async function callAsk(payload, genErr) {
  const prompt = buildPrompt(payload.task, payload);
  const res = await fetch(PROXY + '/ask', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question: prompt, context: '' }),
  });
  if (!res.ok) throw new Error('البروكسي مش راضي يرد (' + res.status + ')');
  const data = await res.json();
  const parsed = parseLoose(data.answer);
  if (!parsed) throw new Error(genErr ? String(genErr.message) : 'رد غير مفهوم');
  return {
    ok: true,
    task: payload.task,
    providers: [{ name: 'gemini', label: 'Gemini', ok: true, ms: 0 }],
    data: {
      questions: parsed.questions,
      board: parsed.points ? { title: parsed.title, points: parsed.points } : parsed.board,
      summary: parsed.sections ? parsed : parsed.summary,
    },
  };
}

function providersLine(providers) {
  if (!providers?.length) return '';
  const ok = providers.filter(p => p.ok).map(p => p.label || p.name);
  const bad = providers.filter(p => !p.ok).map(p => p.label || p.name);
  let s = ok.length ? `اتعملت بـ ${ok.join(' + ')}` : 'مفيش مزوّد ذكاء اصطناعي رد';
  if (bad.length) s += ` · مش متاح: ${bad.join('، ')}`;
  return s;
}

/* ============================ ١) الأسئلة ============================ */

const qCount = $('#qCount');
qCount.addEventListener('input', () => { $('#qCountVal').textContent = arNum(qCount.value); });
$('#qCountVal').textContent = arNum(qCount.value);

$('#btnQuestions').addEventListener('click', async () => {
  const idx = +$('#qChapter').value || 0;
  const chapter = state.chapters[idx];
  if (!chapter) return toast('اختار فصل الأول');
  const count = +qCount.value;
  const qtype = $('#qType').value;
  const out = $('#qOut');
  const st = $('#qStatus');
  out.classList.add('hidden');
  $('#qTools').classList.add('hidden');
  $('#btnQuestions').disabled = true;
  status(st, '<span class="spinner"></span> بنقرا الفصل وبنعمل الأسئلة... (ممكن تاخد نص دقيقة)');

  try {
    const data = await callGen({ task: 'questions', text: chapter.text, count, qtype, chapter: chapter.title });
    let qs = data.data?.questions || [];
    qs = dedupeQuestions(qs).slice(0, count);
    if (!qs.length) throw new Error('مفيش أسئلة رجعت');
    state.lastQuestions = { chapter: chapter.title, qs };
    renderQuestions(chapter.title, qs, data.providers);
    status(st, `تم · ${arNum(qs.length)} سؤال · ${esc(providersLine(data.providers))}`);
    $('#qTools').classList.remove('hidden');
    out.classList.remove('hidden');
  } catch (err) {
    console.error(err);
    // خطة بديلة: أسئلة من النص نفسه بدون ذكاء اصطناعي
    const qs = localQuestions(chapter.text, count, qtype);
    if (qs.length) {
      state.lastQuestions = { chapter: chapter.title, qs };
      renderQuestions(chapter.title, qs, []);
      status(st, `الذكاء الاصطناعي مش راضي يرد (${esc(err.message)})، فعملتلك ${arNum(qs.length)} سؤال من نص الفصل نفسه.`, true);
      $('#qTools').classList.remove('hidden');
      out.classList.remove('hidden');
    } else {
      status(st, 'مش عارف أعمل أسئلة: ' + esc(err.message), true);
    }
  } finally {
    $('#btnQuestions').disabled = false;
  }
});

function normQ(s) {
  return String(s || '')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function similar(a, b) {
  const A = new Set(normQ(a).split(' ').filter(w => w.length > 2));
  const B = new Set(normQ(b).split(' ').filter(w => w.length > 2));
  if (!A.size || !B.size) return false;
  let inter = 0;
  A.forEach(w => { if (B.has(w)) inter++; });
  return inter / Math.min(A.size, B.size) > 0.8;
}

function dedupeQuestions(qs) {
  const out = [];
  for (const raw of qs) {
    if (!raw || typeof raw !== 'object') continue;
    const q = {
      type: raw.type || raw.kind,
      q: raw.q || raw.question || raw.statement || raw.text,
      options: raw.options || raw.choices || raw.answers,
      answer: raw.answer !== undefined ? raw.answer : (raw.correct !== undefined ? raw.correct : raw.correct_answer),
    };
    if (!q.q) continue;
    if (out.some(o => similar(o.q, q.q))) continue;
    if (q.type === 'mcq') {
      if (!Array.isArray(q.options) || q.options.length < 3) continue;
      q.options = q.options.slice(0, 4);
      if (typeof q.answer === 'number' && (q.answer < 0 || q.answer >= q.options.length)) continue;
    } else {
      q.type = 'tf';
      q.answer = q.answer === true || q.answer === 'true' || q.answer === 'صح' || q.answer === 1;
    }
    out.push(q);
  }
  return out;
}

function renderQuestions(chapterTitle, qs, providers) {
  const tf = qs.filter(q => q.type !== 'mcq');
  const mcq = qs.filter(q => q.type === 'mcq');
  let html = `<h3>أسئلة: ${esc(chapterTitle)}</h3>`;
  html += `<p class="muted">${arNum(qs.length)} سؤال · الإجابات في الآخر${providers?.length ? ' · ' + esc(providersLine(providers)) : ''}</p>`;

  if (tf.length) {
    html += '<h3>( صح / غلط )</h3><ol>';
    tf.forEach(q => { html += `<li>${esc(q.q)} <span class="muted">( صح / غلط )</span></li>`; });
    html += '</ol>';
  }
  if (mcq.length) {
    html += '<h3>اختيار من متعدد</h3><ol>';
    mcq.forEach(q => {
      html += `<li>${esc(q.q)}<ul class="opts">`;
      q.options.forEach((o, i) => { html += `<li>( ${AR_LETTER[i]} ) ${esc(o)}</li>`; });
      html += '</ul></li>';
    });
    html += '</ol>';
  }

  html += '<h3>الإجابات</h3><div class="ans"><ol>';
  tf.forEach(q => { html += `<li>${q.answer ? 'صح' : 'غلط'}</li>`; });
  mcq.forEach(q => { html += `<li>( ${AR_LETTER[q.answer]} ) ${esc(q.options[q.answer])}</li>`; });
  html += '</ol></div>';

  $('#qOut').innerHTML = html;
}

/* ============================ ٢) السبورة ============================ */

$('#bPoints').addEventListener('input', () => { $('#bPointsVal').textContent = arNum($('#bPoints').value); });
$('#bPointsVal').textContent = arNum($('#bPoints').value);

$('#btnBoard').addEventListener('click', async () => {
  const idx = +$('#bChapter').value || 0;
  const chapter = state.chapters[idx];
  if (!chapter) return toast('اختار فصل الأول');
  const points = +$('#bPoints').value;
  const st = $('#bStatus');
  $('#boardWrap').classList.add('hidden');
  $('#boardTools').classList.add('hidden');
  $('#btnBoard').disabled = true;
  status(st, '<span class="spinner"></span> بجهّز الشرح والنقاط...');

  try {
    const data = await callGen({ task: 'board', text: chapter.text, points, chapter: chapter.title });
    const board = data.data?.board;
    if (!board || !board.points?.length) throw new Error('مفيش نقاط رجعت');
    status(st, `تم · ${arNum(board.points.length)} نقطة · ${esc(providersLine(data.providers))}`);
    startBoard(board);
  } catch (err) {
    console.error(err);
    const board = localBoard(chapter.text, points, chapter.title);
    if (board && board.points.length) {
      status(st, `الذكاء الاصطناعي مش راضي يرد (${esc(err.message)})، فالسبورة بتكتب النقاط من نص الفصل نفسه.`, true);
      startBoard(board);
    } else {
      status(st, 'مش عارف أجهّز السبورة: ' + esc(err.message), true);
    }
  } finally {
    $('#btnBoard').disabled = false;
  }
});

const canvas = $('#board');
const ctx = canvas.getContext('2d');
const BW = 900, BH = 600;

function chalkRng(seed) {
  let s = seed || 1;
  return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
}

function drawBoardBase() {
  const g = ctx.createLinearGradient(0, 0, BW, BH);
  g.addColorStop(0, '#20463c');
  g.addColorStop(.5, '#1b3b33');
  g.addColorStop(1, '#17322c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, BW, BH);
  // أثر الطباشير
  const rnd = chalkRng(7);
  ctx.save();
  for (let i = 0; i < 240; i++) {
    const x = rnd() * BW, y = rnd() * BH, r = rnd() * 26 + 4;
    ctx.globalAlpha = 0.018 + rnd() * 0.02;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // إطار داخلي
  ctx.strokeStyle = 'rgba(255,255,255,.10)';
  ctx.lineWidth = 3;
  ctx.strokeRect(14, 14, BW - 28, BH - 28);
}

function wrapText(text, maxW, font) {
  ctx.font = font;
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; }
    else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}

function chalkText(lines, x, y, font, color, charBudget, lineH) {
  ctx.save();
  ctx.font = font;
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 6;
  const rnd = chalkRng(31);
  let used = 0;
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    if (used >= charBudget) break;
    const take = Math.max(0, Math.min(line.length, charBudget - used));
    used += line.length + 1;
    const sub = line.slice(0, take);
    const yy = y + li * lineH;
    // نرسم حرف حرف عشان إحساس الطباشير
    let w = 0;
    for (const ch of sub) {
      const jx = (rnd() - .5) * 0.9, jy = (rnd() - .5) * 1.1;
      const cw = ctx.measureText(ch).width;
      ctx.save();
      ctx.translate(x - w + jx, yy + jy);
      ctx.rotate((rnd() - .5) * 0.012);
      ctx.fillText(ch, 0, 0);
      ctx.restore();
      w += cw;
    }
  }
  ctx.restore();
}

function chalkRect(x, y, w, h, color, progress = 1) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.6;
  ctx.shadowColor = color;
  ctx.shadowBlur = 5;
  const rnd = chalkRng(11);
  const per = 2 * (w + h);
  const upto = per * Math.min(1, progress);
  let drawn = 0;
  const seg = (x1, y1, x2, y2) => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (drawn >= upto) return;
    const f = Math.min(1, (upto - drawn) / len);
    drawn += len;
    ctx.beginPath();
    ctx.moveTo(x1 + (rnd() - .5) * 2, y1 + (rnd() - .5) * 2);
    ctx.lineTo(x1 + (x2 - x1) * f + (rnd() - .5) * 2, y1 + (y2 - y1) * f + (rnd() - .5) * 2);
    ctx.stroke();
  };
  seg(x + w, y, x, y);
  seg(x, y, x, y + h);
  seg(x, y + h, x + w, y + h);
  seg(x + w, y + h, x + w, y);
  ctx.restore();
}

function chalkArrow(x1, y1, x2, y2, color, progress = 1) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2.4;
  ctx.shadowColor = color;
  ctx.shadowBlur = 5;
  const ex = x1 + (x2 - x1) * progress, ey = y1 + (y2 - y1) * progress;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  if (progress > .92) {
    const ang = Math.atan2(y2 - y1, x2 - x1);
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - 11 * Math.cos(ang - .42), ey - 11 * Math.sin(ang - .42));
    ctx.lineTo(ex - 11 * Math.cos(ang + .42), ey - 11 * Math.sin(ang + .42));
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function planBoard(board) {
  const pts = (board.points || []).slice(0, 9);
  const title = board.title || 'الشرح';
  let scale = 1;
  let plan = null;
  for (let attempt = 0; attempt < 9; attempt++) {
    const titleFont = `700 ${Math.round(44 * scale)}px "Aref Ruqaa", "Cairo", serif`;
    const headFont = `700 ${Math.round((pts.length > 6 ? 26 : 30) * scale)}px "Aref Ruqaa", "Cairo", serif`;
    const baladiFont = `600 ${Math.round((pts.length > 6 ? 18 : 21) * scale)}px "Cairo", sans-serif`;
    const lineHHead = Math.round((pts.length > 6 ? 32 : 37) * scale);
    const lineHBal = Math.round((pts.length > 6 ? 25 : 29) * scale);
    const gap = Math.round(50 * scale);
    const titleLines = wrapText(title, BW - 170, titleFont);
    let y = Math.round(70 + titleLines.length * (52 * scale));
    const items = [];
    for (const p of pts) {
      const headLines = wrapText(p.head || p.point || '', BW - 240, headFont);
      const balLines = wrapText(p.baladi || p.line || p.explain || '', BW - 240, baladiFont);
      const h = headLines.length * lineHHead + balLines.length * lineHBal + gap;
      items.push({ headLines, balLines, y, h, headFont, baladiFont, lineHHead, lineHBal });
      y += h;
    }
    plan = { title, titleLines, titleFont, items, pts, scale };
    const last = items[items.length - 1];
    if (!last || last.y + last.h <= BH - 34) break;
    scale -= 0.08;
    if (scale < 0.5) break;
  }
  return plan;
}

function buildSteps(plan) {
  const steps = [];
  let t = 400;
  steps.push({ kind: 'title', t0: t, dur: plan.title.length * 45 + 300, chars: plan.title.length * 2 });
  t += plan.title.length * 45 + 500;
  plan.items.forEach((it, i) => {
    const chars = (it.headLines.join(' ').length + it.balLines.join(' ').length);
    steps.push({ kind: 'item', i, t0: t, dur: chars * 32 + 400 });
    t += chars * 32 + 450;
    if (i < plan.items.length - 1) {
      steps.push({ kind: 'arrow', i, t0: t, dur: 380 });
      t += 380;
    }
  });
  return { steps, total: t + 500 };
}

function startBoard(board) {
  if (document.fonts && document.fonts.ready && !state.fontsReady) {
    document.fonts.ready.then(() => { state.fontsReady = true; startBoard(board); });
    return;
  }
  state.board = board;
  state.boardPlan = planBoard(board);
  state.boardAnim = buildSteps(state.boardPlan);
  state.boardT0 = performance.now();
  state.boardPaused = false;
  $('#boardWrap').classList.remove('hidden');
  $('#boardTools').classList.remove('hidden');
  $('#bPlay').textContent = '⏸ وقف';
  requestAnimationFrame(boardFrame);
}

function boardFrame(now) {
  if (!state.boardPaused) {
    const el = now - state.boardT0;
    drawBoard(el);
    if (el < state.boardAnim.total) requestAnimationFrame(boardFrame);
    else state.boardDone = true;
  }
}

function drawBoard(elapsed) {
  const plan = state.boardPlan, anim = state.boardAnim;
  if (!plan) return;
  drawBoardBase();

  // العنوان
  const ts = anim.steps.find(s => s.kind === 'title');
  const tProg = Math.min(1, Math.max(0, (elapsed - ts.t0) / ts.dur));
  const tChars = Math.floor(tProg * ts.chars);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.direction = 'rtl';
  ctx.font = plan.titleFont;
  ctx.fillStyle = '#fdf6d8';
  ctx.shadowColor = 'rgba(253,246,216,.75)';
  ctx.shadowBlur = 10;
  const tw = ctx.measureText(plan.title).width;
  ctx.restore();
  chalkText(plan.titleLines, BW - 80, 92, plan.titleFont, '#fdf6d8', tChars, 52);
  if (tProg > .85) {
    ctx.save();
    ctx.strokeStyle = 'rgba(253,246,216,.75)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    const y = 108;
    ctx.moveTo(BW - 80, y);
    ctx.quadraticCurveTo(BW / 2, y + 7, 80, y - 3);
    ctx.stroke();
    ctx.restore();
  }

  for (const st of anim.steps) {
    if (st.kind === 'item') {
      const it = plan.items[st.i];
      const p = Math.min(1, Math.max(0, (elapsed - st.t0) / st.dur));
      if (p <= 0) continue;
      const chars = Math.floor(p * (it.headLines.join(' ').length + it.balLines.join(' ') .length));
      const cx = BW - 96;
      // رقم النقطة في دايرة
      ctx.save();
      ctx.strokeStyle = '#9fe8c9';
      ctx.fillStyle = 'rgba(159,232,201,.10)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(BW - 56, it.y + 16, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#9fe8c9';
      ctx.font = '700 20px "Cairo", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(arNum(st.i + 1), BW - 56, it.y + 18);
      ctx.restore();

      chalkText(it.headLines, cx, it.y + 22, it.headFont, '#ffffff', chars, it.lineHHead);
      const headChars = it.headLines.join(' ').length;
      if (chars > headChars) {
        chalkText(it.balLines, cx, it.y + 30 + it.headLines.length * it.lineHHead + 8, it.baladiFont,
          '#ffe28a', chars - headChars, it.lineHBal);
      }
      // مربع حوالين أول سطر لو النقطة اتكتبت
      if (p > .98 && it.headLines.length) {
        ctx.font = it.headFont;
        const w = Math.min(BW - 240, ctx.measureText(it.headLines[0]).width) + 26;
        chalkRect(BW - 96 - w + 14, it.y - 2, w, it.lineHHead + 8, 'rgba(159,232,201,.75)');
      }
    }
    if (st.kind === 'arrow') {
      const a = plan.items[st.i], b = plan.items[st.i + 1];
      const p = Math.min(1, Math.max(0, (elapsed - st.t0) / st.dur));
      if (p > 0) {
        const x = BW - 56;
        chalkArrow(x, a.y + a.h - 4, x, b.y + 2, 'rgba(255,255,255,.55)', p);
      }
    }
  }
}

$('#bPlay').addEventListener('click', () => {
  if (state.boardPaused) {
    state.boardPaused = false;
    state.boardT0 = performance.now() - (state.boardElapsed || 0);
    $('#bPlay').textContent = '⏸ وقف';
    requestAnimationFrame(boardFrame);
  } else {
    state.boardElapsed = performance.now() - state.boardT0;
    state.boardPaused = true;
    $('#bPlay').textContent = '▶ كمّل';
  }
});

$('#bReplay').addEventListener('click', () => {
  if (state.boardAnim) startBoard(state.board);
});

$('#bSave').addEventListener('click', () => {
  if (!state.boardPlan) return;
  drawBoard(state.boardAnim.total);
  canvas.toBlob(blob => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'saboora.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  });
});

/* ============================ ٣) التلخيص ============================ */

$$('.chip').forEach(c => c.addEventListener('click', () => { $('#sRequest').value = c.dataset.fill; }));

$('#btnSummary').addEventListener('click', async () => {
  const idx = +$('#sChapter').value || 0;
  const chapter = state.chapters[idx];
  if (!chapter) return toast('اختار فصل الأول');
  const req = $('#sRequest').value.trim() || 'لخص الفصل';
  const st = $('#sStatus');
  $('#sOut').classList.add('hidden');
  $('#sTools').classList.add('hidden');
  $('#btnSummary').disabled = true;
  status(st, '<span class="spinner"></span> بلخّص... (ممكن تاخد نص دقيقة)');

  try {
    const data = await callGen({ task: 'summary', text: chapter.text, request: req, chapter: chapter.title });
    const s = data.data?.summary;
    if (!s) throw new Error('مفيش تلخيص رجع');
    state.lastSummary = s;
    renderSummary(chapter.title, req, s, data.providers);
    status(st, `تم · ${esc(providersLine(data.providers))}`);
    $('#sOut').classList.remove('hidden');
    $('#sTools').classList.remove('hidden');
  } catch (err) {
    console.error(err);
    status(st, 'مش عارف ألخّص دلوقتي: ' + esc(err.message) + '. جرّب تاني أو قصّر الفصل.', true);
  } finally {
    $('#btnSummary').disabled = false;
  }
});

function renderSummary(chapterTitle, req, s, providers) {
  let html = `<h3>${esc(s.title || chapterTitle)}</h3>`;
  html += `<p class="muted">${esc(req)}${providers?.length ? ' · ' + esc(providersLine(providers)) : ''}</p>`;
  for (const sec of (s.sections || [])) {
    html += `<h4>${esc(sec.heading || '')}</h4>`;
    if (Array.isArray(sec.bullets) && sec.bullets.length) {
      html += '<ul>' + sec.bullets.map(b => `<li>${esc(b)}</li>`).join('') + '</ul>';
    } else if (sec.text) {
      html += `<p>${esc(sec.text)}</p>`;
    }
  }
  if (s.note) html += `<p class="muted">${esc(s.note)}</p>`;
  $('#sOut').innerHTML = html;
}

/* ============================ نسخ / طباعة ============================ */

function copyPaper(sel) {
  const el = $(sel);
  navigator.clipboard.writeText(el.innerText).then(
    () => toast('اتنسخ'),
    () => toast('المتصفح رفض النسخ')
  );
}
$('#btnQCopy').addEventListener('click', () => copyPaper('#qOut'));
$('#btnSCopy').addEventListener('click', () => copyPaper('#sOut'));
$('#btnQPrint').addEventListener('click', () => window.print());

/* ============================ بدائل محلية (لو الذكاء الاصطناعي وقع) ============================ */

function sentences(text) {
  return text
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!؟?])\s+|\s*[؛;]\s*/)
    .map(s => s.trim())
    .filter(s => s.split(/\s+/).length >= 6 && s.length < 260);
}

function keywords(text, n = 40) {
  const stop = new Set(['في','من','على','عن','إلى','الى','التي','الذي','هذا','هذه','ذلك','مع','أن','إن','كان','كانت','كما','بين','كل','بعض','حيث','ولا','وهو','وهي','ما','لا','لم','قد','أو','او','ثم','بعد','قبل','عند','حتى','هو','هي','هم','انه','أنه']);
  const freq = new Map();
  for (const w of normQ(text).split(' ')) {
    if (w.length < 4 || stop.has(w)) continue;
    freq.set(w, (freq.get(w) || 0) + 1);
  }
  return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(x => x[0]);
}

function localQuestions(text, count, qtype) {
  const ss = sentences(text);
  if (ss.length < 4) return [];
  const keys = keywords(text, 30);
  const out = [];
  const tfWant = qtype === 'mcq' ? 0 : qtype === 'tf' ? count : Math.ceil(count / 2);
  for (let i = 0; i < ss.length && out.filter(q => q.type !== 'mcq').length < tfWant; i++) {
    const s = ss[i];
    if (out.some(q => similar(q.q, s))) continue;
    if (out.length % 2 === 0) out.push({ type: 'tf', q: s.replace(/[.؟?]$/, ''), answer: true });
    else out.push({ type: 'tf', q: s.replace(/[.؟?]$/, '').replace(/^/, 'من الخطأ أن نقول إن '), answer: false });
  }
  if (qtype !== 'tf') {
    const defs = ss.filter(s => /(هو|هي|يُعرف|تعرف|يعني|بمعنى|يتضمن|يشمل|ينقسم)/.test(s)).slice(0, count);
    defs.forEach((d, i) => {
      const others = ss.filter(x => x !== d).sort(() => Math.random() - .5).slice(0, 3).map(x => x.slice(0, 90));
      const opts = [d.slice(0, 90), ...others].sort(() => Math.random() - .5);
      out.push({ type: 'mcq', q: 'إيه الجملة الصحيحة من المحاضرة؟ (' + (keys[i] || 'الفكرة') + ')', options: opts, answer: opts.indexOf(d.slice(0, 90)) });
    });
  }
  return dedupeQuestions(out).slice(0, count);
}

function localBoard(text, n, chapterTitle) {
  const ss = sentences(text).sort((a, b) => b.length - a.length).slice(0, n);
  if (!ss.length) return null;
  const points = ss.map((s, i) => ({
    head: s.split(/\s+/).slice(0, 9).join(' '),
    baladi: s,
  }));
  return { title: chapterTitle || 'شرح الفصل', points };
}

/* ============================ PWA ============================ */

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredPrompt = e;
  $('#btnInstall').classList.remove('hidden');
});
$('#btnInstall').addEventListener('click', async () => {
  if (!deferredPrompt) return toast('من قائمة المتصفح: أضف إلى الشاشة الرئيسية');
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  $('#btnInstall').classList.add('hidden');
});
