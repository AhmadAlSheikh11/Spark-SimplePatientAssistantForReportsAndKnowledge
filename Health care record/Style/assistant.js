/* Style/assistant.js: MED SEARCH AI chat page (phase 3).
   Streams answers word by word, keeps saved conversations, shows the daily
   AI allowance, and renders answers as safe text (never as HTML). */
(function () {
  "use strict";

  const app = document.getElementById("aiApp");
  if (!app) return;

  const isAR = (document.documentElement.lang || "en").toLowerCase().startsWith("ar");
  const $ = (id) => document.getElementById(id);

  const T = isAR ? {
    newConv: "محادثة جديدة",
    online: "Claude AI · متصل",
    onlineTest: "Gemini · وضع تجريبي",
    consentNote: "بدون اسمك أو بريدك أو رقم حسابك. يمكنك الإلغاء في أي وقت.",
    consentOn: "المساعد يقرأ أعراضك المحفوظة وآخر ملاحظات أطبائك، بدون اسمك أو أي معلومة تعرّف بك.",
    consentTest: "غير متاح في الوضع التجريبي: سجلك لا يُرسل لمزوّد مجاني.",
    consentFailed: "تعذّر حفظ الاختيار. حاول مرة أخرى.",
    testNote: "وضع تجريبي: لا تكتب اسمك أو أي معلومات شخصية. ملاحظات سجلّك لا تُرسل في هذا الوضع.",
    basic: "الوضع الأساسي · الذكاء الاصطناعي غير متاح الآن",
    loading: "جاري التحميل…",
    thinking: "يفكّر",
    copy: "نسخ", copied: "تم النسخ", retry: "إعادة المحاولة", del: "حذف", confirmDel: "تأكيد الحذف؟",
    fallback: "إرشاد أساسي: الذكاء الاصطناعي غير متاح الآن، فهذا رد تلقائي مبسّط.",
    busy: "المساعد مشغول الآن، هذا رد مبسّط. جرّب بعد قليل.",
    refused: "لم يستطع المساعد الإجابة عن هذا السؤال. هذا رد مبسّط.",
    interrupted: "توقّف الرد قبل أن يكتمل.",
    stopped: "أوقفت الرد.",
    netError: "انقطع الاتصال. تأكد من الإنترنت وحاول مرة أخرى.",
    tooFast: "أسئلة كثيرة خلال دقيقة. انتظر قليلاً ثم حاول.",
    tooLong: "السؤال طويل جداً (2000 حرف كحد أقصى).",
    failed: "حدث خطأ ما. حاول مرة أخرى.",
    call: "اتصل بـ 101",
    emergency: "تنبيه طارئ",
    free: "مجاني", plus: "بلس",
    left: (n) => n <= 0 ? "انتهى رصيد اليوم" : n === 1 ? "≈ سؤال واحد متبقٍ" : n === 2 ? "≈ سؤالان متبقيان" : `≈ ${n} أسئلة متبقية`,
    resets: (s) => `يتجدد بعد ${dur(s)}`,
    limitReset: (s) => `يتجدد رصيدك بعد ${dur(s)}، أو رقِّ حسابك لبلس لرصيد أكبر بعشر مرات.`,
    plusLimitReset: (s) => `يتجدد رصيدك بعد ${dur(s)}.`,
    h: "س", m: "د",
    today: "اليوم", yesterday: "أمس",
    you: "أنت", assistant: "MED SEARCH AI",
    savedNotes: "تم الحفظ في سجلك.", saving: "جاري الحفظ…", unchanged: "محفوظ مسبقاً، لا يوجد تغيير.",
  } : {
    newConv: "New conversation",
    online: "Claude AI · online",
    onlineTest: "Gemini · test mode",
    consentNote: "Never your name, email or account number. You can turn this off at any time.",
    consentOn: "The assistant reads your saved symptoms and your doctors' latest notes, never your name or anything that identifies you.",
    consentTest: "Not available in test mode: your record is never sent to a free provider.",
    consentFailed: "Could not save your choice. Try again.",
    testNote: "Test mode: do not type your name or any personal details. Your record notes are not sent in this mode.",
    basic: "Basic mode · AI is not available right now",
    loading: "Loading…",
    thinking: "Thinking",
    copy: "Copy", copied: "Copied", retry: "Try again", del: "Delete", confirmDel: "Delete?",
    fallback: "Basic guidance: the AI is not available right now, so this is a simple automatic reply.",
    busy: "The assistant is busy right now, so this is a simple reply. Try again shortly.",
    refused: "The assistant could not answer this question. This is a simple reply.",
    interrupted: "The answer stopped before it was complete.",
    stopped: "You stopped the answer.",
    netError: "Connection lost. Check your internet and try again.",
    tooFast: "Too many questions in a minute. Wait a little and try again.",
    tooLong: "The question is too long (2000 characters max).",
    failed: "Something went wrong. Please try again.",
    call: "Call 101",
    emergency: "Emergency alert",
    free: "Free", plus: "Plus",
    left: (n) => n <= 0 ? "Today's allowance is used up" : n === 1 ? "≈ 1 question left" : `≈ ${n} questions left`,
    resets: (s) => `resets in ${dur(s)}`,
    limitReset: (s) => `It resets in ${dur(s)}, or upgrade to Plus for ten times more.`,
    plusLimitReset: (s) => `It resets in ${dur(s)}.`,
    h: "h", m: "m",
    today: "Today", yesterday: "Yesterday",
    you: "You", assistant: "MED SEARCH AI",
    savedNotes: "Saved to your record.", saving: "Saving…", unchanged: "Already saved. Nothing changed.",
  };

  // Server errors are English; these are shown in Arabic on the Arabic page.
  const AR_ERR = {
    "You asked the most questions allowed today. Try again tomorrow.": "وصلت للحد الأقصى من الأسئلة اليوم. حاول غداً.",
    "This conversation is full. Start a new conversation.": "هذه المحادثة امتلأت. ابدأ محادثة جديدة.",
    "You have too many conversations. Delete old ones first.": "لديك محادثات كثيرة. احذف القديمة أولاً.",
    "Too many questions. Wait a minute and try again.": "أسئلة كثيرة خلال دقيقة. انتظر قليلاً ثم حاول.",
    "You are saving too fast. Wait a moment and try again.": "تحفظ بسرعة كبيرة. انتظر لحظة ثم حاول مرة أخرى.",
  };

  function dur(sec) {
    const h = Math.floor(sec / 3600), m = Math.max(1, Math.round((sec % 3600) / 60));
    return h ? `${h}${T.h} ${m}${T.m}` : `${m}${T.m}`;
  }

  // ---------------- Elements and state ----------------
  const el = {
    side: $("aiSide"), scrim: $("aiScrim"), openSide: $("aiSideOpen"), closeSide: $("aiSideClose"),
    newBtn: $("aiNew"), list: $("aiConvList"), listEmpty: $("aiConvEmpty"),
    plan: $("aiPlan"), bar: $("aiQuotaBar"), fill: $("aiQuotaFill"), meta: $("aiQuotaMeta"), quota: $("aiQuota"),
    upBtn: $("aiUpgradeBtn"), title: $("aiTitle"), status: $("aiStatus"), statusText: $("aiStatusText"), testNote: $("aiTestNote"), consent: $("aiConsent"), consentNote: $("aiConsentNote"),
    notesToggle: $("aiNotesToggle"), notes: $("aiNotes"), notesDot: $("aiNotesDot"), symptoms: $("symptoms"),
    saveNotes: $("saveSymptoms"), notesStatus: $("status"),
    msgs: $("aiMsgs"), welcome: $("aiWelcome"), thread: $("aiThread"), jump: $("aiJump"),
    limit: $("aiLimit"), limitReset: $("aiLimitReset"), limitUp: $("aiLimitUp"),
    form: $("aiForm"), input: $("aiInput"), send: $("aiSend"), stop: $("aiStop"), count: $("aiCount"),
    plusDlg: $("aiPlus"),
  };

  const state = {
    convId: null,
    convs: [],
    quota: null,
    service: "on",
    maxChars: 2000,
    busy: false,
    controller: null,
    stickToBottom: true,
  };

  // ---------------- Small helpers ----------------
  function make(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function svg(path, cls) {
    const ns = "http://www.w3.org/2000/svg";
    const s = document.createElementNS(ns, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("aria-hidden", "true");
    if (cls) s.setAttribute("class", cls);
    path.split("|").forEach((d) => {
      const p = document.createElementNS(ns, "path");
      p.setAttribute("d", d);
      s.appendChild(p);
    });
    return s;
  }
  const ICON = {
    copy: "M9 9h10v12H9z|M5 15V3h10",
    check: "M5 12l5 5 9-10",
    retry: "M4 12a8 8 0 0 1 14-5.3L20 9|M20 4v5h-5|M20 12a8 8 0 0 1-14 5.3L4 15|M4 20v-5h5",
    trash: "M4 7h16|M9 7V4h6v3|M6 7l1 13h10l1-13",
    alert: "M12 3l10 18H2z|M12 10v4|M12 17.5v.5",
    phone: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2",
    info: "M12 8v5|M12 16.5v.5|M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18",
  };

  async function call(url, body) {
    const opts = body === undefined ? {} : {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    };
    const r = await fetch(url, opts);
    if (r.status === 401) { toLogin(); throw new Error("401"); }
    const data = await r.json().catch(() => ({}));
    if (!data.ok) { const e = new Error(data.error || T.failed); e.status = r.status; e.data = data; throw e; }
    return data;
  }
  function toLogin() {
    location.href = `/auth_patient${isAR ? "_ar" : ""}?mode=login&next=${encodeURIComponent(location.pathname)}`;
  }

  // ---------------- Safe rendering of answers ----------------
  // Supports paragraphs, "- " / "* " bullets, "1. " lists and **bold**.
  // Every piece of text goes in with textContent, so no HTML from the model can run.
  function inline(parent, text) {
    const parts = text.split(/(\*\*[^*\n]+\*\*)/g);
    parts.forEach((part) => {
      if (/^\*\*[^*\n]+\*\*$/.test(part)) parent.appendChild(make("strong", "", part.slice(2, -2)));
      else if (part) parent.appendChild(document.createTextNode(part.replace(/\*\*/g, "")));
    });
  }
  function renderMarkdown(target, src) {
    const frag = document.createDocumentFragment();
    const lines = src.replace(/\r/g, "").split("\n");
    let list = null, listType = "", para = null;
    const closeAll = () => { list = null; listType = ""; para = null; };
    lines.forEach((raw) => {
      const line = raw.trimEnd();
      const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
      const num = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
      const head = line.match(/^\s*#{1,6}\s+(.*)$/);
      if (!line.trim()) { closeAll(); return; }
      if (bullet || num) {
        const type = bullet ? "ul" : "ol";
        if (!list || listType !== type) {
          list = make(type); listType = type; para = null;
          if (num && num[1] !== "1") list.setAttribute("start", num[1]);
          frag.appendChild(list);
        }
        const li = make("li");
        inline(li, bullet ? bullet[1] : num[2]);
        list.appendChild(li);
        return;
      }
      if (head) {
        closeAll();
        const h = make("p", "md-h");
        inline(h, head[1].replace(/\*\*/g, ""));
        frag.appendChild(h);
        return;
      }
      list = null; listType = "";
      if (!para) { para = make("p"); frag.appendChild(para); }
      else para.appendChild(document.createElement("br"));
      inline(para, line);
    });
    target.replaceChildren(frag);
  }

  // ---------------- Messages ----------------
  function showWelcome(show) {
    el.welcome.hidden = !show;
    app.classList.toggle("has-thread", !show);
  }

  function nearBottom() {
    return el.msgs.scrollHeight - el.msgs.scrollTop - el.msgs.clientHeight < 80;
  }
  function scrollDown(force) {
    if (force || state.stickToBottom) el.msgs.scrollTop = el.msgs.scrollHeight;
  }
  el.msgs.addEventListener("scroll", () => {
    state.stickToBottom = nearBottom();
    el.jump.hidden = state.stickToBottom;
  }, { passive: true });
  el.jump.addEventListener("click", () => {
    state.stickToBottom = true;
    el.msgs.scrollTo({ top: el.msgs.scrollHeight, behavior: "smooth" });
  });

  function userMessage(text) {
    const row = make("div", "msg msg--user");
    const bubble = make("div", "msg__bubble");
    bubble.dir = "auto";
    bubble.textContent = text;
    row.appendChild(bubble);
    el.thread.appendChild(row);
    return row;
  }

  function emergencyCard(text) {
    const card = make("div", "aiemerg");
    card.setAttribute("role", "alert");
    const icon = make("div", "aiemerg__icon");
    icon.appendChild(svg(ICON.alert));
    const body = make("div", "aiemerg__body");
    body.append(make("strong", "", T.emergency), make("p", "", text));
    const callBtn = make("a", "aiemerg__call");
    callBtn.href = "tel:101";
    callBtn.append(svg(ICON.phone), make("span", "", T.call));
    card.append(icon, body, callBtn);
    return card;
  }

  // An assistant message: avatar, body (markdown), notice and actions.
  function botMessage() {
    const row = make("div", "msg msg--bot");
    const avatar = make("div", "msg__avatar");
    avatar.setAttribute("aria-hidden", "true");
    const col = make("div", "msg__col");
    const name = make("div", "msg__name", T.assistant);
    const body = make("div", "msg__body md");
    body.dir = "auto";
    const typing = make("div", "aityping");
    typing.append(make("i"), make("i"), make("i"), make("span", "", T.thinking));
    body.appendChild(typing);
    col.append(name, body);
    row.append(avatar, col);
    el.thread.appendChild(row);
    return { row, col, body, raw: "" };
  }

  function setNotice(m, kind, text, retryFn) {
    let n = m.col.querySelector(".msg__notice");
    if (!n) { n = make("div", "msg__notice"); m.col.insertBefore(n, m.body.nextSibling); }
    n.className = `msg__notice is-${kind}`;
    n.replaceChildren(svg(ICON.info), make("span", "", text));
    if (retryFn) {
      const b = make("button", "msg__retry", T.retry);
      b.type = "button";
      b.addEventListener("click", retryFn);
      n.appendChild(b);
    }
  }

  function addActions(m) {
    if (m.col.querySelector(".msg__actions") || !m.raw) return;
    const bar = make("div", "msg__actions");
    const copy = make("button", "msg__act");
    copy.type = "button";
    copy.setAttribute("aria-label", T.copy);
    copy.title = T.copy;
    copy.append(svg(ICON.copy), make("span", "", T.copy));
    copy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(m.raw); } catch (_) { return; }
      copy.replaceChildren(svg(ICON.check), make("span", "", T.copied));
      copy.classList.add("is-done");
      setTimeout(() => { copy.replaceChildren(svg(ICON.copy), make("span", "", T.copy)); copy.classList.remove("is-done"); }, 1600);
    });
    bar.appendChild(copy);
    m.col.appendChild(bar);
  }

  function finishBot(m, msg, notice) {
    m.raw = msg.content;
    m.body.classList.remove("is-streaming");
    renderMarkdown(m.body, msg.content);
    if (msg.source === "fallback") setNotice(m, "warn", notice === "busy" ? T.busy : notice === "refused" ? T.refused : T.fallback);
    if (msg.source === "interrupted") setNotice(m, "warn", T.interrupted);
    addActions(m);
  }

  function renderThread(messages) {
    el.thread.replaceChildren();
    messages.forEach((msg) => {
      if (msg.role === "user") {
        userMessage(msg.content);
        if (msg.emergency) el.thread.appendChild(emergencyCard(isAR
          ? "قد تكون هذه حالة طارئة. اتصل بالإسعاف (101) أو توجّه إلى أقرب قسم طوارئ الآن."
          : "This may be an emergency. Call an ambulance (101) or go to the nearest emergency department now."));
      } else {
        const m = botMessage();
        finishBot(m, msg, null);
      }
    });
    showWelcome(messages.length === 0);
    state.stickToBottom = true;
    requestAnimationFrame(() => scrollDown(true));
  }

  // ---------------- Conversations list ----------------
  function when(iso) {
    const d = new Date(iso.replace(" ", "T"));
    const now = new Date();
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = (day(now) - day(d)) / 86400000;
    const loc = isAR ? "ar" : "en";
    if (diff === 0) return d.toLocaleTimeString(loc, { hour: "numeric", minute: "2-digit" });
    if (diff === 1) return T.yesterday;
    return d.toLocaleDateString(loc, { day: "numeric", month: "short" });
  }

  function renderList() {
    el.list.replaceChildren();
    el.listEmpty.hidden = state.convs.length > 0;
    state.convs.forEach((c, i) => {
      const li = make("li", "aiconv__item" + (c.id === state.convId ? " is-active" : ""));
      li.style.setProperty("--i", Math.min(i, 12));
      const open = make("button", "aiconv__open");
      open.type = "button";
      const title = make("span", "aiconv__title", c.title);
      title.dir = "auto";
      open.append(title, make("span", "aiconv__when", when(c.updated_at)));
      open.addEventListener("click", () => { openConversation(c.id); closeSide(); });
      const del = make("button", "aiconv__del");
      del.type = "button";
      del.setAttribute("aria-label", T.del);
      del.title = T.del;
      del.appendChild(svg(ICON.trash));
      del.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!del.classList.contains("is-confirm")) {
          del.classList.add("is-confirm");
          del.replaceChildren(make("span", "", T.confirmDel));
          setTimeout(() => { if (del.isConnected) { del.classList.remove("is-confirm"); del.replaceChildren(svg(ICON.trash)); } }, 3000);
          return;
        }
        deleteConversation(c.id, li);
      });
      li.append(open, del);
      el.list.appendChild(li);
    });
  }

  async function openConversation(id) {
    if (state.busy) return;
    try {
      const data = await call(`/api/ai/conversations/${id}`);
      state.convId = id;
      el.title.textContent = data.conversation.title;
      history.replaceState(null, "", `#c${id}`);
      renderThread(data.messages);
      renderList();
      el.input.focus();
    } catch (e) {
      if (e.status === 404) newConversation();
    }
  }

  async function deleteConversation(id, li) {
    li.classList.add("is-leaving");
    try {
      const data = await call(`/api/ai/conversations/${id}/delete`, {});
      state.convs = data.conversations;
      if (state.convId === id) newConversation();
      else renderList();
    } catch (_) {
      li.classList.remove("is-leaving");
    }
  }

  function newConversation() {
    if (state.busy) return;
    state.convId = null;
    el.title.textContent = T.newConv;
    history.replaceState(null, "", location.pathname);
    el.thread.replaceChildren();
    showWelcome(true);
    renderList();
    closeSide();
    el.input.focus();
  }

  // ---------------- Allowance and service status ----------------
  function renderQuota(q) {
    if (!q) return;
    state.quota = q;
    el.plan.textContent = q.plan === "plus" ? T.plus : T.free;
    el.plan.classList.toggle("is-plus", q.plan === "plus");
    el.fill.style.width = `${q.percent}%`;
    el.bar.setAttribute("aria-valuenow", String(q.percent));
    el.quota.classList.toggle("is-low", q.percent >= 80 && q.percent < 100);
    el.quota.classList.toggle("is-out", q.remaining <= 0);
    el.meta.textContent = `${T.left(q.questions_left)} · ${T.resets(q.resets_in)}`;
    el.upBtn.hidden = q.plan === "plus";
    applyLimit();
  }

  function renderService(s) {
    state.service = s;
    const on = s === "on";
    el.status.dataset.state = on ? "on" : "basic";
    el.statusText.textContent = on ? (state.testMode ? T.onlineTest : T.online) : T.basic;
    el.status.title = on && state.testMode ? T.testNote : "";
    if (el.testNote) {
      el.testNote.textContent = T.testNote;
      el.testNote.hidden = !(on && state.testMode);
    }
    applyLimit();
  }

  // The daily allowance only applies while the real AI is on.
  function applyLimit() {
    const q = state.quota;
    const out = !!q && q.remaining <= 0 && state.service === "on";
    el.limit.hidden = !out;
    el.form.classList.toggle("is-locked", out);
    el.input.disabled = out;
    document.querySelectorAll(".aisuggest__item").forEach((b) => { b.disabled = out; });
    if (out) {
      el.limitReset.textContent = q.plan === "plus" ? T.plusLimitReset(q.resets_in) : T.limitReset(q.resets_in);
      el.limitUp.hidden = q.plan === "plus";
    }
    updateSend();
  }

  // ---------------- Sending and streaming ----------------
  function updateSend() {
    const len = el.input.value.length;
    el.count.textContent = `${len} / ${state.maxChars}`;
    el.count.classList.toggle("is-near", len > state.maxChars * 0.9);
    el.send.disabled = state.busy || !el.input.value.trim() || el.input.disabled;
  }
  function autosize() {
    el.input.style.height = "auto";
    el.input.style.height = Math.min(el.input.scrollHeight, 200) + "px";
  }
  function setBusy(on) {
    state.busy = on;
    app.classList.toggle("is-busy", on);
    el.send.hidden = on;
    el.stop.hidden = !on;
    el.newBtn.disabled = on;
    updateSend();
  }

  function addConvToList(conv) {
    state.convs = [{ id: conv.id, title: conv.title, updated_at: new Date().toISOString() },
      ...state.convs.filter((c) => c.id !== conv.id)];
    renderList();
  }

  async function ask(text) {
    if (state.busy) return;
    const message = text.trim();
    if (!message) return;
    if (message.length > state.maxChars) return;

    showWelcome(false);
    const userRow = userMessage(message);
    const m = botMessage();
    state.stickToBottom = true;
    scrollDown(true);
    setBusy(true);
    el.input.value = "";
    autosize();
    updateSend();

    const controller = new AbortController();
    state.controller = controller;
    let started = false, done = false, stopped = false, frame = 0;

    const paint = () => {
      frame = 0;
      m.body.classList.add("is-streaming");
      renderMarkdown(m.body, m.raw);
      scrollDown();
    };

    function handle(ev) {
      if (ev.type === "start") {
        started = true;
        state.convId = ev.conversation.id;
        el.title.textContent = ev.conversation.title;
        history.replaceState(null, "", `#c${ev.conversation.id}`);
        addConvToList(ev.conversation);
        if (ev.emergency) el.thread.insertBefore(emergencyCard(ev.emergency_text), m.row);
      } else if (ev.type === "delta") {
        m.raw += ev.text;
        if (!frame) frame = requestAnimationFrame(paint);
      } else if (ev.type === "done") {
        done = true;
        if (frame) cancelAnimationFrame(frame);
        finishBot(m, ev.message, ev.notice);
        renderQuota(ev.quota);
        renderService(ev.service);
      }
    }

    try {
      const r = await fetch("/api/ai/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message, stream: true, lang: isAR ? "ar" : "en",
          conversation_id: state.convId, symptoms: el.symptoms.value,
        }),
        signal: controller.signal,
      });
      if (r.status === 401) { toLogin(); return; }
      const type = r.headers.get("Content-Type") || "";
      if (!type.startsWith("text/event-stream")) {
        const data = await r.json().catch(() => ({}));
        throw Object.assign(new Error(data.error || T.failed), { status: r.status, data });
      }
      const reader = r.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        buf += decoder.decode(value, { stream: true });
        let cut;
        while ((cut = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, cut);
          buf = buf.slice(cut + 2);
          const line = chunk.split("\n").find((l) => l.startsWith("data: "));
          if (line) handle(JSON.parse(line.slice(6)));
        }
      }
      if (!done) throw new Error("cut");
    } catch (e) {
      if (frame) cancelAnimationFrame(frame);
      stopped = e.name === "AbortError";
      const q = e.data && e.data.quota;
      if (e.data && e.data.code === "daily_limit") {
        // Nothing was sent to the AI: take the question back so it is not lost.
        userRow.remove(); m.row.remove();
        el.input.value = message; autosize();
        if (!el.thread.children.length) showWelcome(true);
        renderQuota(q);
      } else if (m.raw) {
        m.body.classList.remove("is-streaming");
        renderMarkdown(m.body, m.raw);
        setNotice(m, "warn", stopped ? T.stopped : T.interrupted, stopped ? null : () => retry(message, userRow, m));
        addActions(m);
      } else if (stopped) {
        m.row.remove();
      } else {
        m.body.replaceChildren();
        const known = isAR ? AR_ERR[e.message] : null;
        const msg = known ? known : e.status === 429 && e.message.startsWith("Too many questions") ? T.tooFast : e.status === 400 && message.length > state.maxChars ? T.tooLong
          : e.status ? (known || (isAR ? T.failed : (e.message || T.failed))) : T.netError;
        setNotice(m, "error", msg, () => retry(message, userRow, m));
        m.body.remove();
      }
    } finally {
      state.controller = null;
      setBusy(false);
      if (!started && !stopped) refreshState();
      el.input.focus({ preventScroll: true });
    }
  }

  function retry(message, userRow, m) {
    if (state.busy) return;
    userRow.remove();
    m.row.remove();
    ask(message);
  }

  el.stop.addEventListener("click", () => { if (state.controller) state.controller.abort(); });

  el.form.addEventListener("submit", (e) => { e.preventDefault(); ask(el.input.value); });
  el.input.addEventListener("input", () => { autosize(); updateSend(); });
  el.input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (!el.send.disabled) ask(el.input.value);
    }
  });
  document.querySelectorAll(".aisuggest__item").forEach((b) => {
    b.addEventListener("click", () => ask(b.dataset.q));
  });
  el.newBtn.addEventListener("click", newConversation);

  // ---------------- Side panel (drawer on phones) ----------------
  function openSide() {
    app.classList.add("side-open");
    el.scrim.hidden = false;
    el.openSide.setAttribute("aria-expanded", "true");
  }
  function closeSide() {
    app.classList.remove("side-open");
    el.scrim.hidden = true;
    el.openSide.setAttribute("aria-expanded", "false");
  }
  el.openSide.addEventListener("click", openSide);
  el.closeSide.addEventListener("click", closeSide);
  el.scrim.addEventListener("click", closeSide);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSide(); });

  // ---------------- Plus dialog ----------------
  function showPlus() {
    if (el.plusDlg.showModal) el.plusDlg.showModal();
    else el.plusDlg.setAttribute("open", "");
  }
  el.upBtn.addEventListener("click", showPlus);
  el.limitUp.addEventListener("click", showPlus);
  el.plusDlg.addEventListener("click", (e) => { if (e.target === el.plusDlg) el.plusDlg.close(); });

  // ---------------- Symptom notes ----------------
  function setNotesOpen(open) {
    el.notes.hidden = !open;
    el.notesToggle.setAttribute("aria-expanded", String(open));
    el.notesToggle.classList.toggle("is-on", open);
    if (open) el.symptoms.focus();
  }
  function markNotes() { el.notesDot.hidden = !el.symptoms.value.trim(); }
  el.notesToggle.addEventListener("click", () => setNotesOpen(el.notes.hidden));
  el.symptoms.addEventListener("input", markNotes);
  // One save at a time; unchanged notes are not sent; a short pause after each save.
  let notesSaving = false;
  el.saveNotes.addEventListener("click", async () => {
    const s = el.notesStatus;
    const text = el.symptoms.value.trim();
    if (notesSaving) return;
    if (text === state.savedNotes) { s.className = "status is-ok"; s.textContent = T.unchanged; return; }
    notesSaving = true;
    el.saveNotes.disabled = true;
    s.className = "status"; s.textContent = T.saving;
    try {
      await call("/api/record/symptoms", { symptoms: text });
      state.savedNotes = text;
      s.textContent = T.savedNotes; s.classList.add("is-ok");
    } catch (e) {
      s.textContent = (isAR && AR_ERR[e.message]) || e.message || T.failed; s.classList.add("is-error");
    } finally {
      setTimeout(() => { notesSaving = false; el.saveNotes.disabled = false; }, 2000);
    }
  });

  // ---------------- Record consent (step 4) ----------------
  function renderConsent(on, available) {
    if (!el.consent) return;
    el.consent.checked = on && available;
    el.consent.disabled = !available;
    el.consent.setAttribute("aria-checked", String(el.consent.checked));
    el.consentNote.classList.remove("is-error");
    el.consentNote.textContent = !available ? T.consentTest : on ? T.consentOn : T.consentNote;
  }

  if (el.consent) {
    el.consent.addEventListener("change", async () => {
      const want = el.consent.checked;
      el.consent.disabled = true;
      try {
        const data = await call("/api/ai/consent", { consent: want });
        renderConsent(data.record_consent, data.record_available);
      } catch (_) {
        renderConsent(!want, true);
        el.consentNote.textContent = T.consentFailed;
        el.consentNote.classList.add("is-error");
      }
    });
  }

  // ---------------- Start ----------------
  async function refreshState() {
    try {
      const data = await call("/api/ai/state");
      state.convs = data.conversations;
      state.maxChars = data.limits.message;
      state.testMode = !!data.test_mode;
      renderConsent(!!data.record_consent, data.record_available !== false);
      el.input.maxLength = state.maxChars;
      renderService(data.service);
      renderQuota(data.quota);
      renderList();
      return data;
    } catch (_) { return null; }
  }

  (async function start() {
    renderService("on");
    el.statusText.textContent = T.loading;
    const [data] = await Promise.all([
      refreshState(),
      call("/api/record").then((d) => {
        el.symptoms.value = (d.record && d.record.symptoms) || "";
        state.savedNotes = el.symptoms.value.trim();
        markNotes();
      }).catch(() => {}),
    ]);
    const m = location.hash.match(/^#c(\d+)$/);
    if (data && m && data.conversations.some((c) => c.id === Number(m[1]))) openConversation(Number(m[1]));
    else showWelcome(true);
    updateSend();
    el.input.focus({ preventScroll: true });
  })();
})();
