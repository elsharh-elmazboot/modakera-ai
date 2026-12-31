/* =====================================================================
   modakera-ai  ·  طبقة المزوّدين (Gemini / Groq / OpenRouter / Hugging Face)
   بتتضاف للـ Worker الموجود من غير ما تلمس /ask
   المفاتيح كلها في env (Worker secrets) — مفيش أي مفتاح في الكود ولا في الصفحة.
   ===================================================================== */

const MK_ORIGINS = [
  'https://elsharh-elmazboot.github.io',
  'http://localhost:8080',
  'http://127.0.0.1:8080',
];

function mkCors(origin) {
  const allow = MK_ORIGINS.includes(origin) ? origin : MK_ORIGINS[0];
  return {
    'access-control-allow-origin': allow,
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'POST,OPTIONS',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

function mkJson(obj, status, origin) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'content-type': 'application/json; charset=utf-8', ...mkCors(origin) },
  });
}

async function mkFetchJson(url, opts, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms || 30000);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    const txt = await res.text();
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + txt.slice(0, 160));
    try { return JSON.parse(txt); } catch { throw new Error('رد مش JSON'); }
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- استخراج JSON من أي رد ---------- */
function mkParseJson(raw) {
  if (!raw) return null;
  let s = String(raw).trim();
  s = s.replace(/^```(?:json)?/i, '').replace(/```$/,'').trim();
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a === -1 || b <= a) return null;
  let body = s.slice(a, b + 1);
  try { return JSON.parse(body); } catch {}
  // إصلاحات شائعة
  body = body
    .replace(/,\s*([}\]])/g, '$1')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'");
  try { return JSON.parse(body); } catch { return null; }
}

/* ---------- البرومبتات ---------- */

function mkPrompt(task, body) {
  const text = String(body.text || '').slice(0, 15000);
  const chapter = String(body.chapter || '').slice(0, 120);

  if (task === 'questions') {
    const count = Math.max(3, Math.min(40, +body.count || 10));
    const qtype = body.qtype === 'tf' ? 'صح/غلط فقط' : body.qtype === 'mcq' ? 'اختيار من متعدد فقط' : 'مختلط (نص صح/غلط ونص اختيار من متعدد)';
    return `انت بتعمل أسئلة امتحان من محتوى محاضرة جامعية عربية${chapter ? ' (الفصل: ' + chapter + ')' : ''}.

اعمل ${count} سؤال، النوع: ${qtype}.

شروط لازم تلتزم بيها:
- كل سؤال مأخوذ من محتوى النص اللي تحت، مفيش معلومة من بره النص.
- عربي فصيح بسيط وواضح، جمل قصيرة.
- ممنوع أي كلام عن مستوى الصعوبة (سهل/صعب/متوسط) أو أي لافتات زي "سؤال ١" جوه نص السؤال.
- سؤال صح/غلط: عبارة واحدة واضحة، والإجابة true أو false.
- سؤال اختيار من متعدد: 4 اختيارات بس، واحد فيهم صح، والاختيارات مختلفة عن بعضها ومش طويلة.
- مفيش تكرار لنفس الفكرة.

رد بـ JSON بس (من غير أي كلام قبله أو بعده) بالشكل ده:
{"questions":[{"type":"tf","q":"العبارة","answer":true},{"type":"mcq","q":"السؤال","options":["أول اختيار","تاني اختيار","تالت اختيار","رابع اختيار"],"answer":2}]}

النص:
"""
${text}
"""`;
  }

  if (task === 'board') {
    const points = Math.max(3, Math.min(9, +body.points || 5));
    return `انت مدرس بيفهم المادة كويس وبيشرح لطالب مصري على سبورة${chapter ? ' (الفصل: ' + chapter + ')' : ''}.

اعمل ${points} نقطة شرح مرتبة من النص اللي تحت.

لكل نقطة:
- head: الفكرة الأساسية في سطر قصير (من 4 لـ 10 كلمات)، من غير نقاط ولا ترقيم.
- baladi: شرحها بالعامية المصرية البسيطة، سطر أو سطرين، زي ما مدرس بيتكلم مع طالب.
- الترتيب منطقي: من الأساسيات للتفاصيل.
- كل الكلام من محتوى النص.

رد بـ JSON بس بالشكل ده:
{"title":"عنوان قصير للسبورة","points":[{"head":"الفكرة الأساسية","baladi":"الشرح بالعامية"}]}

النص:
"""
${text}
"""`;
  }

  if (task === 'summary') {
    const req = String(body.request || 'لخص الفصل').slice(0, 200);
    return `لخّص النص اللي تحت حسب الطلب ده: "${req}"${chapter ? ' (الفصل: ' + chapter + ')' : ''}.

شروط:
- التلخيص من محتوى النص بس.
- عربي فصيح بسيط.
- عنوانين واضحة، وتحت كل عنوان نقاط قصيرة (سطر لكل نقطة).
- لو الطلب حدد طول (زي "في صفحتين") التزم بيه تقريبا.
- من غير حشو ولا كلام عن نفسك.

رد بـ JSON بس بالشكل ده:
{"title":"عنوان التلخيص","sections":[{"heading":"عنوان فرعي","bullets":["نقطة","نقطة"]}],"note":"ملاحظة قصيرة اختيارية"}

النص:
"""
${text}
"""`;
  }
  return null;
}

/* ---------- المزوّدين ---------- */

function mkProviders(env) {
  const list = [];

  const gk = env.GEMINI_API_KEY || env.GEMINI_KEY || env.GOOGLE_API_KEY || env.GOOGLE_GENAI_API_KEY;
  if (gk) {
    list.push({
      name: 'gemini', label: 'Gemini',
      run: async (prompt) => {
        const models = [env.GEMINI_MODEL || 'gemini-2.0-flash', 'gemini-1.5-flash'];
        let lastErr;
        for (const m of models) {
          try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(gk)}`;
            const data = await mkFetchJson(url, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                generationConfig: { temperature: 0.75, maxOutputTokens: 3000, responseMimeType: 'application/json' },
              }),
            }, 40000);
            const raw = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('\n');
            if (!raw) throw new Error('رد فاضي');
            return raw;
          } catch (e) { lastErr = e; }
        }
        throw lastErr || new Error('فشل');
      },
    });
  }

  const groqKey = env.GROQ_API_KEY || env.GROQ_KEY;
  if (groqKey) {
    list.push({
      name: 'groq', label: 'Groq',
      run: async (prompt) => {
        const models = [env.GROQ_MODEL || 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant'];
        let lastErr;
        for (const m of models) {
          try {
            const data = await mkFetchJson('https://api.groq.com/openai/v1/chat/completions', {
              method: 'POST',
              headers: { 'content-type': 'application/json', authorization: 'Bearer ' + groqKey },
              body: JSON.stringify({
                model: m,
                temperature: 0.7,
                max_tokens: 3000,
                response_format: { type: 'json_object' },
                messages: [
                  { role: 'system', content: 'انت مساعد تعليمي بيرد بـ JSON صحيح بس.' },
                  { role: 'user', content: prompt },
                ],
              }),
            }, 40000);
            const raw = data.choices?.[0]?.message?.content || '';
            if (!raw) throw new Error('رد فاضي');
            return raw;
          } catch (e) { lastErr = e; }
        }
        throw lastErr || new Error('فشل');
      },
    });
  }

  const orKey = env.OPENROUTER_API_KEY || env.OPENROUTER_KEY;
  if (orKey) {
    list.push({
      name: 'openrouter', label: 'OpenRouter',
      run: async (prompt) => {
        const models = env.OPENROUTER_MODEL
          ? [env.OPENROUTER_MODEL]
          : ['meta-llama/llama-3.3-70b-instruct:free', 'google/gemini-2.0-flash-exp:free', 'qwen/qwen-2.5-72b-instruct:free', 'deepseek/deepseek-chat-v3-0324:free'];
        let lastErr;
        for (const m of models) {
          try {
            const data = await mkFetchJson('https://openrouter.ai/api/v1/chat/completions', {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                authorization: 'Bearer ' + orKey,
                'HTTP-Referer': 'https://elsharh-elmazboot.github.io/modakera-ai/',
                'X-Title': 'modakera-ai',
              },
              body: JSON.stringify({
                model: m,
                temperature: 0.7,
                max_tokens: 3000,
                response_format: { type: 'json_object' },
                messages: [
                  { role: 'system', content: 'انت مساعد تعليمي بيرد بـ JSON صحيح بس.' },
                  { role: 'user', content: prompt },
                ],
              }),
            }, 45000);
            const raw = data.choices?.[0]?.message?.content || '';
            if (!raw) throw new Error('رد فاضي');
            return raw;
          } catch (e) { lastErr = e; }
        }
        throw lastErr || new Error('فشل');
      },
    });
  }

  const hfKey = env.HF_TOKEN || env.HUGGINGFACE_API_KEY || env.HF_API_KEY;
  if (hfKey) {
    list.push({
      name: 'huggingface', label: 'Hugging Face',
      run: async (prompt) => {
        const models = env.HF_MODEL ? [env.HF_MODEL] : ['Qwen/Qwen2.5-72B-Instruct', 'meta-llama/Llama-3.1-8B-Instruct'];
        let lastErr;
        for (const m of models) {
          try {
            const data = await mkFetchJson('https://router.huggingface.co/v1/chat/completions', {
              method: 'POST',
              headers: { 'content-type': 'application/json', authorization: 'Bearer ' + hfKey },
              body: JSON.stringify({
                model: m,
                temperature: 0.7,
                max_tokens: 3000,
                messages: [
                  { role: 'system', content: 'انت مساعد تعليمي بيرد بـ JSON صحيح بس.' },
                  { role: 'user', content: prompt },
                ],
              }),
            }, 45000);
            const raw = data.choices?.[0]?.message?.content || '';
            if (!raw) throw new Error('رد فاضي');
            return raw;
          } catch (e) { lastErr = e; }
        }
        throw lastErr || new Error('فشل');
      },
    });
  }

  return list;
}

/* ---------- التنظيف والدمج ---------- */

function mkNorm(s) {
  return String(s || '')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function mkSimilar(a, b) {
  const A = new Set(mkNorm(a).split(' ').filter(w => w.length > 2));
  const B = new Set(mkNorm(b).split(' ').filter(w => w.length > 2));
  if (!A.size || !B.size) return false;
  let inter = 0;
  A.forEach(w => { if (B.has(w)) inter++; });
  return inter / Math.min(A.size, B.size) > 0.8;
}

function mkCleanQuestions(arr, qtype) {
  const out = [];
  if (!Array.isArray(arr)) return out;
  for (let q of arr) {
    if (!q || typeof q !== 'object') continue;
    const text = String(q.q || q.question || '').trim();
    if (text.length < 8) continue;
    if (/^(سهل|صعب|متوسط)|مستوى\s*الصعوبة/.test(text)) continue;
    let type = String(q.type || '').toLowerCase();
    const isMcq = type.includes('mcq') || type.includes('multi') || Array.isArray(q.options);
    if (qtype === 'tf' && isMcq) continue;
    if (qtype === 'mcq' && !isMcq) continue;
    if (isMcq) {
      let opts = (q.options || []).map(o => String(o).trim()).filter(Boolean).slice(0, 4);
      if (opts.length < 3) continue;
      let ans = q.answer;
      if (typeof ans === 'string') {
        const idx = opts.findIndex(o => mkNorm(o) === mkNorm(ans));
        ans = idx >= 0 ? idx : (q.answer_letter ? 'أبجد'.indexOf(String(q.answer_letter).trim()) : NaN);
      }
      ans = Number(ans);
      if (!Number.isInteger(ans) || ans < 0 || ans >= opts.length) continue;
      out.push({ type: 'mcq', q: text, options: opts, answer: ans });
    } else {
      let a = q.answer;
      const truthy = a === true || a === 1 || /^(true|صح|صحيح|yes)$/i.test(String(a));
      const falsy = a === false || a === 0 || /^(false|غلط|خطأ|لا)$/i.test(String(a));
      if (!truthy && !falsy) continue;
      out.push({ type: 'tf', q: text, answer: !!truthy });
    }
  }
  return out;
}

function mkMergeQuestions(perProvider, count, qtype) {
  const buckets = perProvider.map(p => mkCleanQuestions(p.parsed?.questions, qtype));
  // نلف على المزوّدين بالتناوب عشان الخلطة تبقى من الكل
  const merged = [];
  const maxLen = Math.max(0, ...buckets.map(b => b.length));
  for (let i = 0; i < maxLen; i++) {
    for (const b of buckets) {
      const q = b[i];
      if (!q) continue;
      if (merged.some(m => mkSimilar(m.q, q.q))) continue;
      merged.push(q);
    }
  }
  const tf = merged.filter(q => q.type === 'tf');
  const mcq = merged.filter(q => q.type === 'mcq');
  let out;
  if (qtype === 'tf') out = tf;
  else if (qtype === 'mcq') out = mcq;
  else {
    const half = Math.round(count / 2);
    out = [];
    const a = tf.slice(), b = mcq.slice();
    while (out.length < count && (a.length || b.length)) {
      if (a.length && (out.length < half || !b.length)) out.push(a.shift());
      else if (b.length) out.push(b.shift());
      else if (a.length) out.push(a.shift());
    }
  }
  return out.slice(0, count);
}

function mkMergeBoard(perProvider, want) {
  const boards = perProvider
    .map(p => p.parsed)
    .filter(b => b && Array.isArray(b.points) && b.points.length);
  if (!boards.length) return null;
  const title = boards.map(b => String(b.title || '').trim()).find(t => t.length > 3) || 'شرح الفصل';
  const points = [];
  for (const b of boards) {
    for (const p of b.points) {
      const head = String(p.head || p.point || '').trim();
      const baladi = String(p.baladi || p.line || p.explain || '').trim();
      if (head.length < 3) continue;
      if (points.some(x => mkSimilar(x.head, head))) continue;
      points.push({ head, baladi });
    }
  }
  return { title, points: points.slice(0, want) };
}

function mkMergeSummary(perProvider) {
  const cands = perProvider
    .map(p => p.parsed)
    .filter(s => s && Array.isArray(s.sections) && s.sections.length);
  if (!cands.length) return null;
  // نختار الأغنى، وندمج العناوين اللي مش موجودة فيه
  cands.sort((a, b) => (b.sections.length + (b.sections[0]?.bullets?.length || 0)) - (a.sections.length + (a.sections[0]?.bullets?.length || 0)));
  const best = JSON.parse(JSON.stringify(cands[0]));
  best.sections = best.sections.map(s => ({
    heading: String(s.heading || s.title || '').trim(),
    bullets: (s.bullets || s.points || []).map(b => String(b).trim()).filter(Boolean).slice(0, 8),
  })).filter(s => s.heading || s.bullets.length);
  if (!best.title) best.title = 'تلخيص';
  return best;
}

/* ---------- الراوتر ---------- */

async function mkHandle(request, env) {
  const url = new URL(request.url);
  const origin = request.headers.get('origin') || '';
  if (url.pathname !== '/gen' && url.pathname !== '/health') return null;

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: mkCors(origin) });
  if (url.pathname === '/health') {
    const ps = mkProviders(env);
    return mkJson({
      ok: true,
      providers: ps.map(p => p.name),
      keys: {
        gemini: !!(env.GEMINI_API_KEY || env.GEMINI_KEY || env.GOOGLE_API_KEY || env.GOOGLE_GENAI_API_KEY),
        groq: !!(env.GROQ_API_KEY || env.GROQ_KEY),
        openrouter: !!(env.OPENROUTER_API_KEY || env.OPENROUTER_KEY),
        huggingface: !!(env.HF_TOKEN || env.HUGGINGFACE_API_KEY || env.HF_API_KEY),
      },
    }, 200, origin);
  }

  if (request.method !== 'POST') return mkJson({ error: 'method' }, 405, origin);

  let body;
  try { body = await request.json(); } catch { return mkJson({ error: 'bad json' }, 400, origin); }

  const task = String(body.task || '');
  if (!['questions', 'board', 'summary'].includes(task)) return mkJson({ error: 'task غير معروف' }, 400, origin);
  const text = String(body.text || '');
  if (text.trim().length < 80) return mkJson({ error: 'النص قصير أوي — محتاج محتوى أطول من الـPDF' }, 400, origin);

  const prompt = mkPrompt(task, body);
  const providers = mkProviders(env);
  if (!providers.length) return mkJson({ error: 'مفيش مزوّد مفعّل: محتاج مفتاح واحد على الأقل في الـWorker' }, 503, origin);

  const t0 = Date.now();
  const settled = await Promise.all(providers.map(async p => {
    const s = Date.now();
    try {
      const raw = await p.run(prompt);
      const parsed = mkParseJson(raw);
      return { name: p.name, label: p.label, ok: !!parsed, ms: Date.now() - s, parsed, raw: parsed ? undefined : String(raw).slice(0, 200) };
    } catch (e) {
      return { name: p.name, label: p.label, ok: false, ms: Date.now() - s, error: String(e.message || e).slice(0, 140) };
    }
  }));

  const good = settled.filter(p => p.ok && p.parsed);
  const providersReport = settled.map(p => ({
    name: p.name, label: p.label, ok: p.ok, ms: p.ms,
    ...(p.error ? { error: p.error } : {}),
  }));

  const data = {};
  let empty = false;

  if (task === 'questions') {
    const count = Math.max(3, Math.min(40, +body.count || 10));
    const qtype = ['tf', 'mcq', 'mix'].includes(body.qtype) ? body.qtype : 'mix';
    data.questions = mkMergeQuestions(good, count, qtype);
    empty = !data.questions.length;
  } else if (task === 'board') {
    const want = Math.max(3, Math.min(9, +body.points || 5));
    data.board = mkMergeBoard(good, want);
    empty = !data.board;
  } else {
    data.summary = mkMergeSummary(good);
    empty = !data.summary;
  }

  return mkJson({
    ok: !empty,
    task,
    took_ms: Date.now() - t0,
    providers: providersReport,
    data,
    ...(empty ? { error: 'المزوّدين ردوا برد مش صالح' } : {}),
  }, empty ? 502 : 200, origin);
}
