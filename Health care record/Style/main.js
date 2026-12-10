/* Style/main.js (FULL) */
(function () {
  "use strict";

  const lang = (document.documentElement.getAttribute("lang") || "en").toLowerCase();
  const isAR = lang.startsWith("ar");

  const TXT = {
    en: {
      openSoon: "This tool is coming soon (demo).",
      loading: "Loading...",
      saving: "Saving...",
      saved: "Saved.",
      uploading: "Uploading...",
      failed: "Something went wrong.",
      thinking: "Thinking...",
    },
    ar: {
      openSoon: "هذه الأداة قريبًا (تجريبي).",
      loading: "جاري التحميل...",
      saving: "جاري الحفظ...",
      saved: "تم الحفظ.",
      uploading: "جاري الرفع...",
      failed: "حدث خطأ ما.",
      thinking: "جاري التفكير...",
    }
  };
  const t = isAR ? TXT.ar : TXT.en;

  // ---------------- Smooth scroll ----------------
  document.querySelectorAll("[data-scroll]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sel = btn.getAttribute("data-scroll");
      const target = document.querySelector(sel);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  // ---------------- Helpers ----------------
  // Shows a status message; kind "ok" or "error" colors it.
  function flash(el, text, kind) {
    if (!el) return;
    el.classList.remove("is-ok", "is-error");
    el.textContent = text || "";
    if (text && kind) { void el.offsetWidth; el.classList.add(kind === "ok" ? "is-ok" : "is-error"); }
  }

  // Calls the API. body: undefined = GET, FormData = upload, object = JSON POST.
  // A 401 means the session ended, so go to the login page.
  async function api(url, body) {
    const opts = {};
    if (body instanceof FormData) {
      opts.method = "POST";
      opts.body = body;
    } else if (body !== undefined) {
      opts.method = "POST";
      opts.headers = { "Content-Type": "application/json" };
      opts.body = JSON.stringify(body);
    }
    const r = await fetch(url, opts);
    if (r.status === 401 && !url.startsWith("/api/auth/")) {
      const login = location.pathname.startsWith("/doctor") ? "/auth_doctor"
        : location.pathname.startsWith("/institution") ? "/auth_institution" : "/auth_patient";
      window.location.href = `${login}${isAR ? "_ar" : ""}?mode=login&next=${encodeURIComponent(location.pathname)}`;
      throw new Error(isAR ? "يرجى تسجيل الدخول." : "Please sign in.");
    }
    const data = await r.json().catch(() => ({}));
    if (!data.ok) throw new Error(translateError(data.error) || t.failed);
    return data;
  }

  // Server errors are English; show them in Arabic on Arabic pages.
  const AR_ERRORS = {
    "Please sign in.": "يرجى تسجيل الدخول.",
    "Please enter your name.": "يرجى إدخال اسمك.",
    "Please enter a valid email.": "يرجى إدخال بريد إلكتروني صحيح.",
    "Password must be at least 8 characters.": "كلمة السر يجب أن تكون 8 أحرف على الأقل.",
    "An account with this email already exists.": "يوجد حساب بهذا البريد الإلكتروني بالفعل.",
    "Wrong email or password.": "البريد الإلكتروني أو كلمة السر غير صحيحة.",
    "No files uploaded.": "لم يتم اختيار أي ملف.",
    "Empty message.": "اكتب سؤالك أولاً.",
    "File too large. Max is 20MB.": "الملف كبير جداً. الحد الأقصى 20 ميغابايت.",
    "Not found.": "غير موجود.",
    "Please enter a valid phone number.": "يرجى إدخال رقم هاتف صحيح.",
    "Please fill in all required fields.": "يرجى تعبئة كل الحقول المطلوبة.",
    "Years of experience must be a number from 0 to 70.": "سنوات الخبرة يجب أن تكون رقماً من 0 إلى 70.",
    "Please confirm that the information is correct.": "يرجى تأكيد صحة المعلومات.",
    "Passwords do not match.": "كلمتا السر غير متطابقتين.",
    "Please give a reason for rejecting.": "يرجى كتابة سبب الرفض.",
    "Doctor not found.": "الطبيب غير موجود.",
    "You do not have access to this.": "لا تملك صلاحية الوصول لهذا.",
    "Cross-site request blocked.": "تم حظر الطلب.",
    "Too many new accounts from this network. Try again later.": "تم إنشاء حسابات كثيرة من هذه الشبكة. حاول لاحقاً.",
    "Choose 7, 30 or 90 days.": "اختر 7 أو 30 أو 90 يوماً.",
    "Nothing to revoke.": "لا يوجد إذن لسحبه.",
    "No access to this patient.": "لا تملك إذناً لهذا المريض.",
    "Write the note first.": "اكتب الملاحظة أولاً.",
    "Note is too long (max 2000 characters).": "الملاحظة طويلة جداً (2000 حرف كحد أقصى).",
    "Your account is not verified yet.": "حسابك لم يُوثّق بعد.",
    "Your institution is not approved yet.": "لم تتم الموافقة على مؤسستك بعد.",
    "No verified doctor has this account ID.": "لا يوجد طبيب موثّق بهذا الرقم.",
    "This doctor is already invited or on your team.": "هذا الطبيب مدعو بالفعل أو ضمن فريقك.",
    "Too many invitations today. Try again tomorrow.": "دعوات كثيرة اليوم. حاول غداً.",
    "Institution not found.": "المؤسسة غير موجودة.",
  };
  function translateError(msg) {
    if (!isAR || !msg) return msg;
    if (AR_ERRORS[msg]) return AR_ERRORS[msg];
    if (msg.startsWith("Too many failed attempts")) return "محاولات خاطئة كثيرة. حاول مرة أخرى بعد 10 دقائق.";
    if (msg.startsWith("File type not allowed:")) return "نوع الملف غير مسموح:" + msg.slice("File type not allowed:".length);
    return msg;
  }

  // Where a signed-in user belongs (server gives the English path).
  function roleHome(user) {
    const home = (user && user.home) || "/";
    if (!isAR) return home;
    return home === "/" ? "/ar" : home + "_ar";
  }

  // Only same-site paths are allowed as ?next= targets.
  function safePath(p) {
    return p && /^\/[A-Za-z0-9_\-\/]*$/.test(p) && !p.startsWith("//") ? p : "";
  }

  // Builds an element with text (never HTML), so user data cannot inject markup.
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }

  // Renders doctor notes as a timeline (text only, never HTML).
  function renderNotes(box, notes, newestIsNew) {
    if (!box) return;
    box.replaceChildren(...(notes || []).map((n, i) => {
      const item = el("article", "tl" + (newestIsNew && i === 0 ? " is-new" : ""));
      item.style.setProperty("--i", i);
      const who = [n.doctor, n.specialty].filter(Boolean).join(" • ");
      item.append(el("div", "tl__meta", `${who} — ${n.created_at.replace("T", " ")}`), el("div", "tl__text", n.text));
      return item;
    }));
  }

  // Small celebration: dots fly out from an element (skipped for reduced motion).
  function burstAt(node) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !node) return;
    const r = node.getBoundingClientRect();
    const colors = ["#2E6BFF", "#18BFA7", "#FFB020"];
    for (let i = 0; i < 14; i++) {
      const b = el("span", "burst");
      const a = (Math.PI * 2 * i) / 14;
      b.style.left = `${r.left + r.width / 2}px`; b.style.top = `${r.top + r.height / 2}px`;
      b.style.background = colors[i % 3];
      b.style.setProperty("--dx", `${Math.cos(a) * 60}px`); b.style.setProperty("--dy", `${Math.sin(a) * 60}px`);
      document.body.append(b);
      setTimeout(() => b.remove(), 850);
    }
  }

  function shakeInputs(form) {
    form.querySelectorAll(".input").forEach((x) => {
      x.classList.remove("shake"); void x.offsetWidth; x.classList.add("shake");
    });
  }

  function qs(name) {
    return new URLSearchParams(window.location.search).get(name);
  }

  function formatSize(bytes) {
    const units = ["B", "KB", "MB", "GB"];
    let v = bytes || 0, i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
  }

  // ---------------- 3D Tilt Cards ----------------
  (function tiltCards() {
    const cards = document.querySelectorAll("[data-tilt]");
    if (!cards.length) return;

    cards.forEach((card) => {
      const maxTilt = 10;
      const scale = 1.02;

      function reset() {
        card.style.transform = "";  // let CSS (reveal/hover) control it again
      }

      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      card.addEventListener("mousemove", (e) => {
        const r = card.getBoundingClientRect();
        const x = e.clientX - r.left;
        const y = e.clientY - r.top;
        const midX = r.width / 2;
        const midY = r.height / 2;

        const rotY = ((x - midX) / midX) * maxTilt;
        const rotX = -((y - midY) / midY) * maxTilt;

        card.style.transform = `perspective(900px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) scale(${scale})`;
      });

      card.addEventListener("mouseleave", reset);
      reset();
    });
  })();

  // ---------------- Home: tool-card click opens directly ----------------
  (function toolOpen() {
    document.querySelectorAll("[data-open]").forEach((card) => {
      card.addEventListener("click", (e) => {
        e.preventDefault();
        const what = card.getAttribute("data-open");

        if (what === "cloud") window.location.href = isAR ? "/record_ar" : "/record";
        if (what === "ai") window.location.href = isAR ? "/med_search_ar" : "/med_search";
        if (what === "pain") window.location.href = isAR ? "/pain_3d_ar" : "/pain_3d";
      });
    });
  })();

  // ---------------- Record Page (MED CLOUD) ----------------
  (function recordPage() {
    const patientIdEl = document.getElementById("patientId");
    const reportFiles = document.getElementById("reportFiles");
    const symptomsEl = document.getElementById("symptoms");
    const previewEl = document.getElementById("preview");
    const filesListEl = document.getElementById("filesList");
    const statusEl = document.getElementById("status");
    const saveBtn = document.getElementById("saveSymptoms");
    const loadBtn = document.getElementById("loadRecord");
    const goAI = document.getElementById("goAI");
    const goAI2 = document.getElementById("goAI2");
    const goCloud = document.getElementById("goCloud"); // exists on AI page

    if (!patientIdEl) return;

    if (goAI) goAI.href = isAR ? "/med_search_ar" : "/med_search";
    if (goAI2) goAI2.href = isAR ? "/med_search_ar" : "/med_search";
    if (goCloud) goCloud.href = isAR ? "/record_ar" : "/record";

    const setStatus = (text, kind) => flash(statusEl, text, kind);

    function renderFiles(files) {
      if (filesListEl) filesListEl.innerHTML = "";
      if (previewEl) previewEl.innerHTML = "";

      (files || []).forEach((f) => {
        if (filesListEl) {
          const row = document.createElement("div");
          row.className = "file-item";
          const left = document.createElement("span");
          left.textContent = f.original || f.name || "file";
          const right = document.createElement("span");
          right.textContent = f.size ? formatSize(f.size) : "";
          row.appendChild(left);
          row.appendChild(right);
          filesListEl.appendChild(row);
        }

        const url = f.stored || f.preview || "";
        const type = (f.type || "").toLowerCase();
        const looksImage = type.startsWith("image/") || /\.(png|jpg|jpeg|webp|gif)$/i.test(url);

        if (looksImage && url && previewEl) {
          const wrap = document.createElement("div");
          wrap.className = "thumb";
          const img = document.createElement("img");
          img.src = url;
          img.alt = "uploaded";
          wrap.appendChild(img);
          previewEl.appendChild(wrap);
        }
      });
    }

    async function loadRecord() {
      try {
        setStatus(t.loading);
        const data = await api("/api/record");
        const rec = data.record || {};
        patientIdEl.textContent = rec.patient_id || "—";
        if (symptomsEl) symptomsEl.value = rec.symptoms || "";
        renderFiles(rec.files || []);
        renderNotes(document.getElementById("myNotes"), rec.notes);
        setStatus("");
      } catch (e) {
        setStatus(String(e.message || e), "error");
      }
    }

    async function saveSymptoms() {
      try {
        setStatus(t.saving);
        await api("/api/record/symptoms", { symptoms: (symptomsEl ? symptomsEl.value : "") });
        setStatus(t.saved, "ok");
      } catch (e) {
        setStatus(String(e.message || e), "error");
      }
    }

    async function uploadFiles(files) {
      if (!files || !files.length) return;
      try {
        setStatus(t.uploading);
        const fd = new FormData();
        Array.from(files).forEach((f) => fd.append("files", f));
        fd.append("symptoms", (symptomsEl ? symptomsEl.value : ""));

        const data = await api("/api/record/upload", fd);

        const rec = data.record || {};
        renderFiles(rec.files || []);
        setStatus(t.saved, "ok");
      } catch (e) {
        setStatus(String(e.message || e), "error");
      }
    }

    if (saveBtn) saveBtn.addEventListener("click", saveSymptoms);
    if (loadBtn) loadBtn.addEventListener("click", loadRecord);
    if (reportFiles) reportFiles.addEventListener("change", () => uploadFiles(reportFiles.files));

    document.querySelectorAll("[data-action='clear-ui']").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (symptomsEl) symptomsEl.value = "";
        if (previewEl) previewEl.innerHTML = "";
        if (filesListEl) filesListEl.innerHTML = "";
        setStatus("");
      });
    });

    loadRecord();
  })();

  // ---------------- AI Page Chat ----------------
  (function aiChat() {
    const chatLog = document.getElementById("chatLog");
    const chatForm = document.getElementById("chatForm");
    const chatInput = document.getElementById("chatInput");
    const symptomsEl = document.getElementById("symptoms");
    const patientIdEl = document.getElementById("patientId");
    const saveBtn = document.getElementById("saveSymptoms");
    const loadBtn = document.getElementById("loadSymptoms");
    const statusEl = document.getElementById("status");

    if (!chatLog || !chatForm || !chatInput || !patientIdEl) return;

    const goCloud = document.getElementById("goCloud");
    if (goCloud) goCloud.href = isAR ? "/record_ar" : "/record";

    const setStatus = (text, kind) => flash(statusEl, text, kind);

    function addBubble(text, who) {
      const b = document.createElement("div");
      b.className = `bubble ${who === "user" ? "user" : "bot"}`;
      b.textContent = text;
      chatLog.appendChild(b);
      chatLog.scrollTop = chatLog.scrollHeight;
      return b;
    }

    async function loadSymptoms() {
      try {
        setStatus(t.loading);
        const data = await api("/api/record");
        patientIdEl.textContent = data.record?.patient_id || "—";
        if (symptomsEl) symptomsEl.value = (data.record?.symptoms || "");
        setStatus("");
      } catch (e) {
        setStatus(String(e.message || e), "error");
      }
    }

    async function saveSymptoms() {
      try {
        setStatus(t.saving);
        await api("/api/record/symptoms", { symptoms: (symptomsEl ? symptomsEl.value : "") });
        setStatus(t.saved, "ok");
      } catch (e) {
        setStatus(String(e.message || e), "error");
      }
    }

    async function sendChat(message) {
      addBubble(message, "user");
      const typing = addBubble("", "bot");
      typing.innerHTML = '<span class="typing" aria-label="' + t.thinking + '"><i></i><i></i><i></i></span>';

      try {
        const data = await api("/api/ask", {
          message,
          symptoms: (symptomsEl ? symptomsEl.value : ""),
          lang: isAR ? "ar" : "en"
        });
        typing.textContent = data.answer || t.failed;
      } catch (e) {
        typing.textContent = String(e.message || e);
      }
    }

    if (saveBtn) saveBtn.addEventListener("click", saveSymptoms);
    if (loadBtn) loadBtn.addEventListener("click", loadSymptoms);

    chatForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = (chatInput.value || "").trim();
      if (!text) return;
      chatInput.value = "";
      sendChat(text);
    });

    loadSymptoms();
    addBubble(isAR ? "مرحباً! اكتب سؤالك عن الأعراض." : "Hi! Ask about symptoms or reports.", "bot");
  })();

  // ---------------- Language switch (EN <-> AR counterpart of this page) ----------------
  (function langSwitch() {
    const pairs = { "/": "/ar" };
    ["record", "med_search", "pain_3d", "auth_patient", "auth_doctor", "auth_institution", "doctor", "admin", "sharing", "institution"]
      .forEach((p) => { pairs[`/${p}`] = `/${p}_ar`; });
    const toAR = pairs[location.pathname];
    const toEN = Object.keys(pairs).find((k) => pairs[k] === location.pathname);
    document.querySelectorAll("[data-lang-switch]").forEach((a) => {
      const target = isAR ? toEN : toAR;
      if (target) a.href = target + location.search;
    });
  })();

  // ---------------- Account: nav chip + logout ----------------
  (function account() {
    const chip = document.getElementById("accountChip");
    document.querySelectorAll("[data-action='logout']").forEach((btn) => {
      btn.addEventListener("click", async (e) => {
        e.preventDefault();
        await fetch("/api/auth/logout", { method: "POST" });
        window.location.href = isAR ? "/ar" : "/";
      });
    });
    if (!chip) return;
    api("/api/auth/me").then((data) => {
      if (data.user) {
        const names = isAR
          ? { patient: "سجلي الطبي", doctor: "لوحة الطبيب", admin: "لوحة الإدارة", institution: "لوحة المؤسسة" }
          : { patient: "My record", doctor: "Doctor dashboard", admin: "Admin panel", institution: "Institution dashboard" };
        chip.textContent = names[data.user.role] || (isAR ? "حسابي" : "My account");
        chip.href = roleHome(data.user);
      }
    }).catch(() => {});
  })();

  // ---------------- Patient sign up / sign in ----------------
  (function patientAuth() {
    const form = document.getElementById("patientForm");
    if (!form) return;

    const L = isAR ? {
      docTitle: "SPARK • تسجيل دخول المريض", title: "المريض • تسجيل الدخول",
      subtitle: "سجّل دخولك لفتح سجلك الطبي.", submit: "تسجيل الدخول", swap: "إنشاء حساب جديد",
      pass: "كلمة السر", signingIn: "جاري تسجيل الدخول...", creating: "جاري إنشاء الحساب...", ok: "تم! جاري التحويل...",
      base: "/auth_patient_ar", home: "/record_ar",
    } : {
      docTitle: "SPARK • Patient Sign In", title: "Patient • Sign In",
      subtitle: "Sign in to open your medical record.", submit: "Sign In", swap: "Create a new account",
      pass: "Your password", signingIn: "Signing in...", creating: "Creating account...", ok: "Done! Redirecting...",
      base: "/auth_patient", home: "/record",
    };

    const isLogin = qs("mode") === "login";
    const next = qs("next") || "";
    const safeNext = safePath(next);
    const statusEl = document.getElementById("status");
    const setStatus = (text, kind) => flash(statusEl, text, kind);
    const swap = document.getElementById("swapMode");

    if (isLogin) {
      document.title = L.docTitle;
      const title = document.getElementById("title");
      const subtitle = document.getElementById("subtitle");
      if (title) title.textContent = L.title;
      if (subtitle) subtitle.textContent = L.subtitle;
      form.querySelectorAll("[data-signup-only]").forEach((el) => { el.hidden = true; });
      const pass = document.getElementById("pPass");
      if (pass) { pass.autocomplete = "current-password"; pass.placeholder = L.pass; }
      const submit = document.getElementById("submitBtn");
      if (submit) submit.textContent = L.submit;
      if (swap) { swap.textContent = L.swap; swap.href = L.base + (safeNext ? `?next=${encodeURIComponent(safeNext)}` : ""); }
    } else if (swap && safeNext) {
      swap.href = `${L.base}?mode=login&next=${encodeURIComponent(safeNext)}`;
    }

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const submit = document.getElementById("submitBtn");
      const email = (document.getElementById("pEmail")?.value || "").trim();
      const password = document.getElementById("pPass")?.value || "";
      try {
        submit?.classList.add("is-loading");
        setStatus(isLogin ? L.signingIn : L.creating);
        let data;
        if (isLogin) {
          data = await api("/api/auth/login", { email, password });
        } else {
          const name = (document.getElementById("pName")?.value || "").trim();
          const plan = form.querySelector("input[name='plan']:checked")?.value || "free";
          data = await api("/api/auth/signup", { name, email, password, plan });
        }
        setStatus(L.ok, "ok");
        window.location.href = safeNext || roleHome(data.user);
      } catch (err) {
        submit?.classList.remove("is-loading");
        setStatus(String(err.message || err), "error");
        shakeInputs(form);
      }
    });
  })();

  // ---------------- Institution sign up / sign in ----------------
  (function institutionAuth() {
    const form = document.getElementById("instForm");
    if (!form) return;
    const L = isAR ? {
      docTitle: "SPARK • دخول المؤسسة", title: "المؤسسة • تسجيل الدخول", subtitle: "ادخل إلى لوحة المؤسسة.",
      submit: "تسجيل الدخول", swap: "إنشاء حساب مؤسسة", pass: "كلمة السر", base: "/auth_institution_ar",
      signingIn: "جاري تسجيل الدخول...", sending: "جاري إرسال الطلب...", ok: "تم! جاري التحويل...",
    } : {
      docTitle: "SPARK • Institution Sign In", title: "Institution • Sign In", subtitle: "Open your institution dashboard.",
      submit: "Sign In", swap: "Create an institution account", pass: "Your password", base: "/auth_institution",
      signingIn: "Signing in...", sending: "Sending your application...", ok: "Done! Redirecting...",
    };
    const isLogin = qs("mode") === "login";
    const next = safePath(qs("next"));
    const statusEl = document.getElementById("status");
    const val = (id) => (document.getElementById(id)?.value || "").trim();
    if (isLogin) {
      document.title = L.docTitle;
      document.getElementById("title").textContent = L.title;
      document.getElementById("subtitle").textContent = L.subtitle;
      form.querySelectorAll("[data-signup-only]").forEach((x) => { x.hidden = true; });
      const pass = document.getElementById("iPass");
      pass.autocomplete = "current-password"; pass.placeholder = L.pass;
      document.getElementById("submitBtn").textContent = L.submit;
      const swap = document.getElementById("swapMode");
      swap.textContent = L.swap; swap.href = L.base;
    }
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const submit = document.getElementById("submitBtn");
      try {
        let data;
        if (isLogin) {
          submit.classList.add("is-loading"); flash(statusEl, L.signingIn);
          data = await api("/api/auth/login", { email: val("iEmail"), password: document.getElementById("iPass").value });
        } else {
          if (document.getElementById("iPass").value !== document.getElementById("iPass2").value) {
            throw new Error(translateError("Passwords do not match."));
          }
          submit.classList.add("is-loading"); flash(statusEl, L.sending);
          data = await api("/api/institution/signup", {
            name: val("iName"), kind: val("iKind"), location: val("iLoc"), registration: val("iReg"), phone: val("iPhone"),
            contact: val("iContact"), email: val("iEmail"), password: document.getElementById("iPass").value,
            agree: document.getElementById("iAgree").checked,
          });
        }
        flash(statusEl, L.ok, "ok");
        window.location.href = next || roleHome(data.user);
      } catch (err) {
        submit.classList.remove("is-loading");
        flash(statusEl, String(err.message || err), "error");
        shakeInputs(form);
      }
    });
  })();

  // ---------------- Institution dashboard: status + doctor team ----------------
  (function institutionHome() {
    const card = document.getElementById("instStatus");
    if (!card) return;
    const S = isAR ? {
      pending: ["طلبكم قيد المراجعة", "فريق SPARK يراجع بيانات المؤسسة ورقم التسجيل. ستظهر النتيجة هنا."],
      approved: ["تمت الموافقة على المؤسسة ✓", "يمكنكم الآن دعوة الأطباء الموثّقين إلى فريقكم."],
      rejected: ["لم تتم الموافقة على الطلب", "يمكنكم التواصل مع إدارة SPARK لتصحيح البيانات."],
      reason: "السبب: ", invited: "مدعو", active: "في الفريق", remove: "إزالة", confirm: "تأكيد الإزالة",
      sent: "تم إرسال الدعوة.", removed: "تمت الإزالة.", empty: "لا يوجد أطباء في الفريق بعد.",
      kinds: { hospital: "مستشفى", clinic: "عيادة", lab: "مختبر", center: "مركز طبي" },
      keys: { name: "الاسم", kind: "النوع", location: "الموقع", registration: "رقم التسجيل", phone: "الهاتف", submitted_at: "تاريخ الطلب" },
    } : {
      pending: ["Your application is under review", "The SPARK team is checking your institution and registration number. The result will appear here."],
      approved: ["Your institution is approved ✓", "You can now invite verified doctors to your team."],
      rejected: ["Your application was not approved", "You can contact the SPARK team to correct your details."],
      reason: "Reason: ", invited: "Invited", active: "On the team", remove: "Remove", confirm: "Confirm remove",
      sent: "Invitation sent.", removed: "Removed.", empty: "No doctors on your team yet.",
      kinds: { hospital: "Hospital", clinic: "Clinic", lab: "Laboratory", center: "Medical center" },
      keys: { name: "Name", kind: "Type", location: "Location", registration: "Registration", phone: "Phone", submitted_at: "Applied on" },
    };
    const list = document.getElementById("teamList");
    list.dataset.empty = S.empty;

    async function loadTeam() {
      const { items } = await api("/api/institution/members");
      document.getElementById("teamCount").textContent = items.filter((m) => m.status === "active").length;
      list.replaceChildren(...items.map((m, i) => {
        const tile = el("article", "doc-tile");
        tile.style.setProperty("--i", i);
        const top = el("div", "doc-tile__top");
        const who = el("div");
        who.append(el("div", "doc__name", m.name), el("span", "tiny muted", `${m.account_id} • ${m.specialty}`));
        top.append(el("div", "avatar", (m.name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase()), who);
        const badge = el("span", `pill member-status is-${m.status}`, S[m.status]);
        const btn = el("button", "btn btn--outline btn--danger", S.remove);
        let armed = false;
        btn.addEventListener("click", async () => {
          if (!armed) { armed = true; btn.textContent = S.confirm; btn.classList.add("is-confirm");
            setTimeout(() => { armed = false; btn.textContent = S.remove; btn.classList.remove("is-confirm"); }, 4000); return; }
          try {
            btn.classList.add("is-loading");
            await api(`/api/institution/members/${m.id}/remove`, {});
            flash(document.getElementById("inviteStatus"), S.removed, "ok");
            tile.classList.add("is-leaving"); setTimeout(loadTeam, 400);
          } catch (err) { btn.classList.remove("is-loading"); flash(document.getElementById("inviteStatus"), String(err.message || err), "error"); }
        });
        tile.append(top, badge, btn);
        return tile;
      }));
    }

    document.getElementById("inviteForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = document.getElementById("inviteId");
      const btn = document.getElementById("inviteBtn");
      const status = document.getElementById("inviteStatus");
      try {
        btn.classList.add("is-loading");
        await api("/api/institution/members", { account_id: input.value.trim() });
        input.value = "";
        flash(status, S.sent, "ok");
        loadTeam();
      } catch (err) {
        flash(status, String(err.message || err), "error");
        input.classList.remove("shake"); void input.offsetWidth; input.classList.add("shake");
      } finally { btn.classList.remove("is-loading"); }
    });

    api("/api/institution/me").then(({ user, institution }) => {
      document.getElementById("instId").textContent = user.patient_id;
      if (!institution) return;
      document.getElementById("instName").textContent = "• " + institution.name;
      const [title, text] = S[institution.status];
      card.dataset.state = institution.status;
      document.getElementById("statusTitle").textContent = title;
      document.getElementById("statusText").textContent = text;
      if (institution.status === "rejected" && institution.reject_reason) {
        const r = document.getElementById("statusReason"); r.textContent = S.reason + institution.reject_reason; r.hidden = false;
      }
      const dl = document.getElementById("instDetails");
      Object.entries(S.keys).forEach(([k, label]) => {
        let v = institution[k];
        if (k === "kind") v = S.kinds[v] || v;
        if (k === "submitted_at") v = v.replace("T", " ");
        dl.append(el("dt", "", label), el("dd", "", v));
      });
      if (institution.status === "approved") { document.getElementById("teamCard").hidden = false; loadTeam(); }
    }).catch((err) => { document.getElementById("statusTitle").textContent = String(err.message || err); });
  })();

  // ---------------- Doctor sign up / sign in ----------------
  (function doctorAuth() {
    const form = document.getElementById("doctorForm");
    if (!form) return;
    const L = isAR ? {
      docTitle: "SPARK • تسجيل دخول الطبيب", title: "الطبيب • تسجيل الدخول", subtitle: "ادخل إلى لوحة الطبيب.",
      submit: "تسجيل الدخول", swap: "إنشاء حساب طبيب", pass: "كلمة السر", base: "/auth_doctor_ar",
      signingIn: "جاري تسجيل الدخول...", sending: "جاري إرسال الطلب...", ok: "تم! جاري التحويل...",
    } : {
      docTitle: "SPARK • Doctor Sign In", title: "Doctor • Sign In", subtitle: "Open your doctor dashboard.",
      submit: "Sign In", swap: "Create a doctor account", pass: "Your password", base: "/auth_doctor",
      signingIn: "Signing in...", sending: "Sending your application...", ok: "Done! Redirecting...",
    };
    const isLogin = qs("mode") === "login";
    const next = safePath(qs("next"));
    const statusEl = document.getElementById("status");
    const val = (id) => (document.getElementById(id)?.value || "").trim();

    if (isLogin) {
      document.title = L.docTitle;
      document.getElementById("title").textContent = L.title;
      document.getElementById("subtitle").textContent = L.subtitle;
      form.querySelectorAll("[data-signup-only]").forEach((x) => { x.hidden = true; });
      const pass = document.getElementById("dPass");
      pass.autocomplete = "current-password"; pass.placeholder = L.pass;
      document.getElementById("submitBtn").textContent = L.submit;
      const swap = document.getElementById("swapMode");
      swap.textContent = L.swap; swap.href = L.base;
    }

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const submit = document.getElementById("submitBtn");
      try {
        let data;
        if (isLogin) {
          submit.classList.add("is-loading"); flash(statusEl, L.signingIn);
          data = await api("/api/auth/login", { email: val("dEmail"), password: document.getElementById("dPass").value });
        } else {
          if (document.getElementById("dPass").value !== document.getElementById("dPass2").value) {
            throw new Error(translateError("Passwords do not match.") );
          }
          submit.classList.add("is-loading"); flash(statusEl, L.sending);
          data = await api("/api/doctor/signup", {
            name: val("dName"), email: val("dEmail"), password: document.getElementById("dPass").value,
            phone: val("dPhone"), license_no: val("dLicense"), authority: val("dAuthority"),
            location: val("dLocation"), specialty: val("dSpec"), years: val("dYears"),
            workplace: val("dWork"), note: val("dNote"), agree: document.getElementById("dAgree").checked,
          });
        }
        flash(statusEl, L.ok, "ok");
        window.location.href = next || roleHome(data.user);
      } catch (err) {
        submit.classList.remove("is-loading");
        flash(statusEl, String(err.message || err), "error");
        shakeInputs(form);
      }
    });
  })();

  // ---------------- Doctor dashboard: verification status ----------------
  (function doctorHome() {
    const card = document.getElementById("docStatus");
    if (!card) return;
    const S = isAR ? {
      pending: ["طلبك قيد المراجعة", "شكراً لتسجيلك! فريق SPARK يراجع بياناتك ورقم الترخيص. ستظهر النتيجة هنا."],
      approved: ["تم توثيق حسابك ✓", "أصبحت طبيباً موثّقاً على SPARK. عندما يمنحك المرضى إذن الوصول ستظهر سجلاتهم هنا."],
      rejected: ["لم تتم الموافقة على طلبك", "يمكنك التواصل مع إدارة SPARK لتصحيح البيانات."],
      reason: "السبب: ",
      keys: { phone: "الهاتف", license_no: "رقم الترخيص", authority: "الجهة المانحة", location: "الموقع",
              specialty: "التخصص", years: "سنوات الخبرة", workplace: "مكان العمل", submitted_at: "تاريخ الطلب" },
    } : {
      pending: ["Your application is under review", "Thanks for signing up! The SPARK team is checking your details and license number. The result will appear here."],
      approved: ["Your account is verified ✓", "You are now a verified doctor on SPARK. When patients grant you access, their records will appear here."],
      rejected: ["Your application was not approved", "You can contact the SPARK team to correct your details."],
      reason: "Reason: ",
      keys: { phone: "Phone", license_no: "License number", authority: "Issuing authority", location: "Location",
              specialty: "Specialty", years: "Years of experience", workplace: "Workplace", submitted_at: "Applied on" },
    };
    api("/api/doctor/me").then(({ user, profile }) => {
      document.getElementById("docName").textContent = user.name;
      document.getElementById("docId").textContent = user.patient_id;
      if (!profile) return;
      const [title, text] = S[profile.status];
      card.dataset.state = profile.status;
      document.getElementById("statusTitle").textContent = title;
      document.getElementById("statusText").textContent = text;
      const reason = document.getElementById("statusReason");
      if (profile.status === "rejected" && profile.reject_reason) {
        reason.textContent = S.reason + profile.reject_reason; reason.hidden = false;
      }
      if (profile.status === "approved") { patients(); teams(); }
      const dl = document.getElementById("docDetails");
      Object.entries(S.keys).forEach(([k, label]) => {
        if (!profile[k] && profile[k] !== 0) return;
        dl.append(el("dt", "", label), el("dd", "", k === "submitted_at" ? profile[k].replace("T", " ") : profile[k]));
      });
    }).catch((err) => { document.getElementById("statusTitle").textContent = String(err.message || err); });

    // ---- Verified doctors: institution invitations and teams ----
    function teams() {
      const T = isAR ? { accept: "قبول", decline: "رفض", leave: "مغادرة الفريق", confirm: "اضغط للتأكيد",
                         invited: "دعوة جديدة", active: "عضو في الفريق",
                         kinds: { hospital: "مستشفى", clinic: "عيادة", lab: "مختبر", center: "مركز طبي" } }
                     : { accept: "Accept", decline: "Decline", leave: "Leave team", confirm: "Tap to confirm",
                         invited: "New invitation", active: "Team member",
                         kinds: { hospital: "Hospital", clinic: "Clinic", lab: "Laboratory", center: "Medical center" } };
      const card = document.getElementById("teamsCard");
      const list = document.getElementById("teamsList");
      card.hidden = false;
      async function load() {
        const { items } = await api("/api/doctor/institutions");
        list.replaceChildren(...items.map((t, i) => {
          const tile = el("article", "doc-tile");
          tile.style.setProperty("--i", i);
          const top = el("div", "doc-tile__top");
          const who = el("div");
          who.append(el("div", "doc__name", t.name), el("span", "tiny muted", `${T.kinds[t.kind] || t.kind} • ${t.location}`));
          top.append(el("div", "avatar", (t.name || "?").trim()[0].toUpperCase()), who);
          tile.append(top, el("span", `pill member-status is-${t.status}`, T[t.status]));
          const act = async (action, btn) => {
            try { btn.classList.add("is-loading"); await api(`/api/doctor/institutions/${t.id}/${action}`, {});
              if (action === "accept") burstAt(btn);
              tile.classList.add("is-leaving"); setTimeout(load, 400);
            } catch (err) { btn.classList.remove("is-loading"); alert(String(err.message || err)); }
          };
          if (t.status === "invited") {
            const row = el("div", "row");
            const ok = el("button", "btn btn--primary", T.accept); ok.onclick = () => act("accept", ok);
            const no = el("button", "btn btn--outline btn--danger", T.decline); no.onclick = () => act("decline", no);
            row.append(ok, no); tile.append(row);
          } else {
            const leave = el("button", "btn btn--outline btn--danger", T.leave);
            let armed = false;
            leave.onclick = () => {
              if (!armed) { armed = true; leave.textContent = T.confirm; leave.classList.add("is-confirm");
                setTimeout(() => { armed = false; leave.textContent = T.leave; leave.classList.remove("is-confirm"); }, 4000); return; }
              act("leave", leave);
            };
            tile.append(leave);
          }
          return tile;
        }));
      }
      load();
    }

    // ---- Verified doctors: patients who shared their record ----
    function patients() {
      const P = isAR ? {
        until: "الإذن حتى ", files: "ملفات", notes: "ملاحظات", updated: "آخر تحديث: ", none: "لم يشارك أي مريض سجله معك بعد.",
        noSym: "لم يكتب المريض أعراضاً بعد.", noFiles: "لا توجد ملفات.", noNotes: "لا توجد ملاحظات بعد.", added: "تمت إضافة الملاحظة.",
        page: (p, n) => `صفحة ${p} من ${n}`,
      } : {
        until: "Access until ", files: "files", notes: "notes", updated: "Updated: ", none: "No patient has shared their record with you yet.",
        noSym: "The patient has not written symptoms yet.", noFiles: "No files.", noNotes: "No notes yet.", added: "Note added.",
        page: (p, n) => `Page ${p} of ${n}`,
      };
      const listCard = document.getElementById("patientsCard");
      const view = document.getElementById("patientView");
      const list = document.getElementById("patientList");
      let current = null;
      listCard.hidden = false;
      document.getElementById("pvNotes").dataset.empty = P.noNotes;

      async function loadList(pg = 1) {
        const data = await api(`/api/doctor/patients?page=${pg}`);
        document.getElementById("patientCount").textContent = data.total;
        list.replaceChildren(...(data.items.length ? data.items.map((p, i) => {
          const tile = el("button", "doc-tile patient-tile");
          tile.type = "button";
          tile.style.setProperty("--i", i);
          const top = el("div", "doc-tile__top");
          const who = el("div");
          who.append(el("div", "doc__name", p.name), el("span", "tiny muted", p.account_id));
          top.append(el("div", "avatar", (p.name || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase()), who);
          const counts = el("div", "counts");
          counts.append(el("span", "pill", `${p.files} ${P.files}`), el("span", "pill", `${p.notes} ${P.notes}`));
          tile.append(top, counts, el("div", "tiny muted", P.until + p.expires_at.slice(0, 10)));
          if (p.updated_at) tile.append(el("div", "tiny muted", P.updated + p.updated_at.replace("T", " ")));
          tile.addEventListener("click", () => open(p.account_id));
          return tile;
        }) : [el("div", "empty", P.none)]));
        const pager = document.getElementById("patientPager");
        pager.hidden = data.pages <= 1;
        pager.querySelector("[data-page-label]").textContent = P.page(data.page, data.pages);
        pager.querySelector("[data-page='prev']").onclick = () => loadList(data.page - 1);
        pager.querySelector("[data-page='next']").onclick = () => loadList(data.page + 1);
        pager.querySelector("[data-page='prev']").disabled = data.page <= 1;
        pager.querySelector("[data-page='next']").disabled = data.page >= data.pages;
      }

      async function open(accountId) {
        try {
          const { patient } = await api(`/api/doctor/patients/${encodeURIComponent(accountId)}`);
          current = accountId;
          document.getElementById("pvName").textContent = patient.name;
          document.getElementById("pvId").textContent = patient.account_id;
          document.getElementById("pvUntil").textContent = P.until + patient.access_until.slice(0, 10);
          document.getElementById("pvSymptoms").textContent = patient.symptoms || P.noSym;
          const files = document.getElementById("pvFiles");
          files.replaceChildren(...(patient.files.length ? patient.files.map((f) => {
            const a = el("a", "file-item");
            a.href = f.url; a.target = "_blank"; a.rel = "noopener";
            a.append(el("span", "", f.original), el("span", "", formatSize(f.size)));
            return a;
          }) : [el("div", "tiny muted", P.noFiles)]));
          renderNotes(document.getElementById("pvNotes"), patient.notes);
          listCard.hidden = true; view.hidden = false;
          view.style.animation = "none"; void view.offsetWidth; view.style.animation = "";
          view.scrollIntoView({ behavior: "smooth", block: "start" });
        } catch (err) {
          alert(String(err.message || err));
          loadList();
        }
      }

      document.getElementById("pvBack").addEventListener("click", () => {
        view.hidden = true; listCard.hidden = false; current = null; loadList();
      });

      document.getElementById("noteForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = document.getElementById("noteBtn");
        const box = document.getElementById("noteText");
        const status = document.getElementById("noteStatus");
        try {
          btn.classList.add("is-loading");
          const { notes } = await api(`/api/doctor/patients/${encodeURIComponent(current)}/notes`, { text: box.value.trim() });
          box.value = "";
          renderNotes(document.getElementById("pvNotes"), notes, true);
          flash(status, P.added, "ok");
        } catch (err) {
          flash(status, String(err.message || err), "error");
          box.classList.remove("shake"); void box.offsetWidth; box.classList.add("shake");
        } finally {
          btn.classList.remove("is-loading");
        }
      });

      loadList();
    }
  })();

  // ---------------- Admin panel: doctor review + audit log ----------------
  (function adminPanel() {
    const list = document.getElementById("docList");
    if (!list) return;
    const A = isAR ? {
      approve: "موافقة", reject: "رفض", reasonPh: "سبب الرفض (مطلوب للرفض)", revoke: "سحب التوثيق",
      empty: "لا توجد طلبات هنا.", page: (p, n) => `صفحة ${p} من ${n}`, approved: "تمت الموافقة ✓", rejected: "تم الرفض",
      keys: { email: "البريد", phone: "الهاتف", license_no: "الترخيص", authority: "الجهة", location: "الموقع",
              specialty: "التخصص", years: "الخبرة (سنوات)", workplace: "مكان العمل", note: "ملاحظة", reject_reason: "سبب الرفض" },
    } : {
      approve: "Approve", reject: "Reject", reasonPh: "Reason (required to reject)", revoke: "Revoke verification",
      empty: "Nothing here.", page: (p, n) => `Page ${p} of ${n}`, approved: "Approved ✓", rejected: "Rejected",
      keys: { email: "Email", phone: "Phone", license_no: "License", authority: "Authority", location: "Location",
              specialty: "Specialty", years: "Experience (years)", workplace: "Workplace", note: "Note", reject_reason: "Reject reason" },
    };
    let status = "pending", docPage = 1, auditPage = 1;

    function countUp(id, to) {
      const node = document.getElementById(id);
      const run = (node._run = (node._run || 0) + 1);  // a newer count cancels an older one
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduce || !to) { node.textContent = to; return; }
      const start = performance.now();
      const step = (now) => {
        if (node._run !== run) return;
        const k = Math.min(1, (now - start) / 700);
        node.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }

    async function loadSummary() {
      const { users, doctors, institutions } = await api("/api/admin/summary");
      if (document.getElementById("sumInst")) countUp("sumInst", (institutions || {}).approved || 0);
      countUp("sumPatients", users.patient || 0);
      countUp("sumDoctors", doctors.approved || 0);
      countUp("sumPending", (doctors.pending || 0) + ((institutions || {}).pending || 0));
    }

    function setPager(id, pg, pages, onGo) {
      const pager = document.getElementById(id);
      pager.hidden = pages <= 1;
      pager.querySelector("[data-page-label]").textContent = A.page(pg, pages);
      const prev = pager.querySelector("[data-page='prev']"), next = pager.querySelector("[data-page='next']");
      prev.disabled = pg <= 1; next.disabled = pg >= pages;
      prev.onclick = () => onGo(pg - 1); next.onclick = () => onGo(pg + 1);
    }

    function docCard(d, i) {
      const card = el("article", "doc");
      card.style.setProperty("--i", i);
      const head = el("div", "doc__head");
      const who = el("div");
      who.append(el("div", "doc__name", d.name), el("div", "tiny muted", `${d.account_id} • ${d.submitted_at.replace("T", " ")}`));
      head.append(who, el("span", "pill", d.specialty));
      const dl = el("dl", "kv");
      Object.entries(A.keys).forEach(([k, label]) => {
        if (d[k] === "" || d[k] === null || d[k] === undefined) return;
        dl.append(el("dt", "", label), el("dd", "", d[k]));
      });
      const actions = el("div", "doc__actions");
      const reason = el("input", "input");
      reason.placeholder = A.reasonPh; reason.maxLength = 500;
      const out = el("div", "status");
      const decide = async (decision, btn) => {
        try {
          btn.classList.add("is-loading");
          await api(`/api/admin/doctors/${d.id}/decision`, { decision, reason: reason.value.trim() });
          flash(out, decision === "approve" ? A.approved : A.rejected, "ok");
          card.classList.add("is-leaving");
          setTimeout(() => { loadDoctors(); loadSummary(); loadAudit(); }, 450);
        } catch (err) {
          btn.classList.remove("is-loading");
          flash(out, String(err.message || err), "error");
          reason.classList.remove("shake"); void reason.offsetWidth; reason.classList.add("shake");
        }
      };
      if (status !== "approved") {
        const ok = el("button", "btn btn--primary", A.approve);
        ok.onclick = () => decide("approve", ok);
        actions.append(ok);
      }
      if (status !== "rejected") {
        const no = el("button", "btn btn--outline btn--danger", status === "approved" ? A.revoke : A.reject);
        no.onclick = () => decide("reject", no);
        actions.append(reason, no);
      }
      card.append(head, dl, actions, out);
      return card;
    }

    async function loadDoctors(pg = docPage) {
      const data = await api(`/api/admin/doctors?status=${status}&page=${pg}`);
      docPage = data.page;
      list.replaceChildren(...(data.items.length ? data.items.map(docCard) : [el("div", "empty", A.empty)]));
      setPager("docPager", data.page, data.pages, loadDoctors);
    }

    async function loadAudit(pg = auditPage) {
      const data = await api(`/api/admin/audit?page=${pg}`);
      auditPage = data.page;
      const body = document.getElementById("auditBody");
      body.replaceChildren(...data.items.map((r) => {
        const tr = el("tr");
        [r.at.replace("T", " "), r.action, r.actor || "—", r.target || "—", r.ip || "—", r.detail || ""]
          .forEach((v, i) => tr.append(el("td", i === 5 ? "wrap" : "", v)));
        return tr;
      }));
      setPager("auditPager", data.page, data.pages, loadAudit);
    }

    document.querySelectorAll(".tab[data-status]").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll(".tab[data-status]").forEach((x) => x.classList.toggle("is-active", x === tab));
        status = tab.dataset.status; docPage = 1;
        loadDoctors();
      });
    });

    // ---- Institution applications ----
    const instList = document.getElementById("instList");
    let iStatus = "pending";
    const IK = isAR ? { kinds: { hospital: "مستشفى", clinic: "عيادة", lab: "مختبر", center: "مركز طبي" },
                        keys: { contact: "المسؤول", email: "البريد", phone: "الهاتف", registration: "رقم التسجيل", location: "الموقع", doctors: "أطباء الفريق", reject_reason: "سبب الرفض" } }
                    : { kinds: { hospital: "Hospital", clinic: "Clinic", lab: "Laboratory", center: "Medical center" },
                        keys: { contact: "Contact", email: "Email", phone: "Phone", registration: "Registration", location: "Location", doctors: "Team doctors", reject_reason: "Reject reason" } };
    function instCard(x, i) {
      const card = el("article", "doc");
      card.style.setProperty("--i", i);
      const head = el("div", "doc__head");
      const who = el("div");
      who.append(el("div", "doc__name", x.name), el("div", "tiny muted", `${x.account_id} • ${x.submitted_at.replace("T", " ")}`));
      head.append(who, el("span", "pill", IK.kinds[x.kind] || x.kind));
      const dl = el("dl", "kv");
      Object.entries(IK.keys).forEach(([k, label]) => {
        if (x[k] === "" || x[k] === null || x[k] === undefined) return;
        dl.append(el("dt", "", label), el("dd", "", x[k]));
      });
      const actions = el("div", "doc__actions");
      const reason = el("input", "input"); reason.placeholder = A.reasonPh; reason.maxLength = 500;
      const out = el("div", "status");
      const decide = async (decision, btn) => {
        try {
          btn.classList.add("is-loading");
          await api(`/api/admin/institutions/${x.id}/decision`, { decision, reason: reason.value.trim() });
          flash(out, decision === "approve" ? A.approved : A.rejected, "ok");
          card.classList.add("is-leaving");
          setTimeout(() => { loadInst(); loadSummary(); loadAudit(); }, 450);
        } catch (err) {
          btn.classList.remove("is-loading"); flash(out, String(err.message || err), "error");
          reason.classList.remove("shake"); void reason.offsetWidth; reason.classList.add("shake");
        }
      };
      if (iStatus !== "approved") { const ok = el("button", "btn btn--primary", A.approve); ok.onclick = () => decide("approve", ok); actions.append(ok); }
      if (iStatus !== "rejected") {
        const no = el("button", "btn btn--outline btn--danger", iStatus === "approved" ? A.revoke : A.reject);
        no.onclick = () => decide("reject", no); actions.append(reason, no);
      }
      card.append(head, dl, actions, out);
      return card;
    }
    async function loadInst(pg = 1) {
      if (!instList) return;
      const data = await api(`/api/admin/institutions?status=${iStatus}&page=${pg}`);
      instList.replaceChildren(...(data.items.length ? data.items.map(instCard) : [el("div", "empty", A.empty)]));
      setPager("instPager", data.page, data.pages, loadInst);
    }
    document.querySelectorAll(".tab[data-istatus]").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll(".tab[data-istatus]").forEach((x) => x.classList.toggle("is-active", x === tab));
        iStatus = tab.dataset.istatus; loadInst();
      });
    });

    loadSummary(); loadDoctors(); loadInst(); loadAudit();
  })();

  // ---------------- Record sharing: grant / revoke doctor access ----------------
  (function sharingPage() {
    const results = document.getElementById("doctorResults");
    if (!results) return;
    const S = isAR ? {
      grant: "منح الإذن", confirm: "اضغط للتأكيد", revoke: "سحب الإذن", confirmRevoke: "تأكيد السحب",
      granted: "لديه إذن ✓", renew: "تجديد الإذن", left: "يوم", until: "حتى ", years: "سنوات خبرة",
      verified: "موثّق", noGrants: "لم تمنح أي طبيب إذناً بعد.", noDocs: "لا يوجد أطباء مطابقون.",
      grantedOk: "تم منح الإذن.", revokedOk: "تم سحب الإذن.", page: (p, n) => `صفحة ${p} من ${n}`, noLog: "لا يوجد نشاط بعد.",
      actions: { access_granted: "منحت إذناً", access_revoked: "سحبت الإذن", record_viewed: "فتح سجلك",
                 file_viewed: "فتح ملفاً", note_added: "أضاف ملاحظة" },
    } : {
      grant: "Grant access", confirm: "Tap to confirm", revoke: "Revoke", confirmRevoke: "Confirm revoke",
      granted: "Has access ✓", renew: "Renew access", left: "days", until: "Until ", years: "yrs experience",
      verified: "Verified", noGrants: "You have not given any doctor access yet.", noDocs: "No matching doctors.",
      grantedOk: "Access granted.", revokedOk: "Access revoked.", page: (p, n) => `Page ${p} of ${n}`, noLog: "No activity yet.",
      actions: { access_granted: "You granted access", access_revoked: "You revoked access", record_viewed: "Opened your record",
                 file_viewed: "Opened a file", note_added: "Added a note" },
    };
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let days = 30, q = "", docPage = 1, logPage = 1, grantedIds = new Set();

    // One shared gradient for every countdown ring.
    document.body.insertAdjacentHTML("beforeend",
      '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><linearGradient id="ringGrad" x1="0" x2="1">' +
      '<stop offset="0" stop-color="#2E6BFF"/><stop offset="1" stop-color="#18BFA7"/></linearGradient></defs></svg>');

    function burst(node) {
      if (reduce) return;
      const r = node.getBoundingClientRect();
      const colors = ["#2E6BFF", "#18BFA7", "#FFB020"];
      for (let i = 0; i < 14; i++) {
        const b = el("span", "burst");
        const a = (Math.PI * 2 * i) / 14;
        b.style.left = `${r.left + r.width / 2}px`; b.style.top = `${r.top + r.height / 2}px`;
        b.style.background = colors[i % 3];
        b.style.setProperty("--dx", `${Math.cos(a) * 60}px`); b.style.setProperty("--dy", `${Math.sin(a) * 60}px`);
        document.body.append(b);
        setTimeout(() => b.remove(), 850);
      }
    }

    // Two-step button: first tap arms it, second tap (within 4 s) runs the action.
    function confirmButton(btn, armedText, action) {
      const original = btn.textContent;
      let timer = null;
      btn.addEventListener("click", async () => {
        if (!btn.classList.contains("is-confirm")) {
          btn.classList.add("is-confirm"); btn.textContent = armedText;
          timer = setTimeout(() => { btn.classList.remove("is-confirm"); btn.textContent = original; }, 4000);
          return;
        }
        clearTimeout(timer);
        btn.classList.remove("is-confirm"); btn.classList.add("is-loading");
        try { await action(); } catch (err) {
          btn.classList.remove("is-loading"); btn.textContent = original;
          alertStatus(String(err.message || err));
        }
      });
    }

    function alertStatus(text, kind = "error") {
      let box = document.getElementById("shareStatus");
      if (!box) {
        box = el("div", "status"); box.id = "shareStatus"; box.setAttribute("aria-live", "polite");
        results.parentNode.insertBefore(box, results);
      }
      flash(box, text, kind);
    }

    function setPager(id, pg, pages, onGo) {
      const pager = document.getElementById(id);
      pager.hidden = pages <= 1;
      pager.querySelector("[data-page-label]").textContent = S.page(pg, pages);
      const prev = pager.querySelector("[data-page='prev']"), next = pager.querySelector("[data-page='next']");
      prev.disabled = pg <= 1; next.disabled = pg >= pages;
      prev.onclick = () => onGo(pg - 1); next.onclick = () => onGo(pg + 1);
    }

    function initials(name) {
      return (name || "?").replace(/^(dr\.?|د\.)\s*/i, "").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
    }

    function ring(grantedAt, expiresAt) {
      const total = new Date(expiresAt) - new Date(grantedAt);
      const left = Math.max(0, new Date(expiresAt) - Date.now());
      const daysLeft = Math.ceil(left / 86400000);
      const wrap = el("div", "ring");
      wrap.innerHTML = '<svg viewBox="0 0 58 58" aria-hidden="true"><circle class="ring__bg" cx="29" cy="29" r="24"/><circle class="ring__fg" cx="29" cy="29" r="24"/></svg>';
      const txt = el("div", "ring__txt", daysLeft);
      txt.append(el("small", "", S.left));
      wrap.append(txt);
      const fg = wrap.querySelector(".ring__fg");
      requestAnimationFrame(() => requestAnimationFrame(() => { fg.style.strokeDashoffset = 151 * (1 - left / total); }));
      return wrap;
    }

    async function loadGrants() {
      const { items } = await api("/api/patient/grants");
      grantedIds = new Set(items.map((g) => g.id));
      document.getElementById("grantCount").textContent = items.length;
      const list = document.getElementById("grantList");
      list.replaceChildren(...(items.length ? items.map((g, i) => {
        const card = el("article", "grant");
        card.style.setProperty("--i", i);
        const info = el("div", "grant__info");
        info.append(el("div", "grant__name", g.name),
          el("div", "tiny muted", `${g.specialty} • ${g.location}`),
          el("div", "tiny muted", S.until + g.expires_at.slice(0, 10)));
        const btn = el("button", "btn btn--outline btn--danger", S.revoke);
        confirmButton(btn, S.confirmRevoke, async () => {
          await api(`/api/patient/grants/${g.id}/revoke`, {});
          card.classList.add("is-leaving");
          alertStatus(S.revokedOk, "ok");
          setTimeout(() => { loadGrants(); loadDoctors(); loadLog(); }, 450);
        });
        card.append(ring(g.granted_at, g.expires_at), info, btn);
        return card;
      }) : [el("div", "empty", S.noGrants)]));
    }

    async function loadDoctors(pg = docPage) {
      const data = await api(`/api/patient/doctors?page=${pg}&q=${encodeURIComponent(q)}`);
      docPage = data.page;
      results.replaceChildren(...(data.items.length ? data.items.map((d, i) => {
        const has = grantedIds.has(d.id);
        const tile = el("article", "doc-tile" + (has ? " is-granted" : ""));
        tile.style.setProperty("--i", i);
        const top = el("div", "doc-tile__top");
        const who = el("div");
        who.append(el("div", "doc__name", d.name), el("span", "verified", S.verified));
        top.append(el("div", "avatar", initials(d.name)), who);
        const meta = el("div", "tiny muted", [d.specialty, d.location, `${d.years} ${S.years}`].filter(Boolean).join(" • "));
        tile.append(top, meta);
        if (d.workplace) tile.append(el("div", "tiny muted", d.workplace));
        (d.institutions || []).forEach((name) => tile.append(el("div", "inst-line", "🏥 " + name)));
        const btn = el("button", "btn " + (has ? "btn--outline" : "btn--primary"), has ? S.renew : S.grant);
        confirmButton(btn, S.confirm, async () => {
          await api("/api/patient/grants", { doctor_id: d.id, days });
          burst(btn);
          alertStatus(S.grantedOk, "ok");
          await loadGrants(); await loadDoctors(); loadLog();
        });
        tile.append(btn);
        return tile;
      }) : [el("div", "empty", S.noDocs)]));
      setPager("doctorPager", data.page, data.pages, loadDoctors);
    }

    async function loadLog(pg = logPage) {
      const data = await api(`/api/patient/access-log?page=${pg}`);
      logPage = data.page;
      const body = document.getElementById("logBody");
      body.replaceChildren(...(data.items.length ? data.items.map((r) => {
        const tr = el("tr");
        const detail = r.detail && /^\d+ days$/.test(r.detail) ? (isAR ? `${parseInt(r.detail, 10)} يوماً` : r.detail) : (r.detail || "");
        [r.at.replace("T", " "), S.actions[r.action] || r.action, r.doctor || "—", detail]
          .forEach((v, i) => tr.append(el("td", i === 3 ? "wrap" : "", v)));
        return tr;
      }) : [(() => { const tr = el("tr"); const td = el("td", "empty", S.noLog); td.colSpan = 4; tr.append(td); return tr; })()]));
      setPager("logPager", data.page, data.pages, loadLog);
    }

    document.querySelectorAll("#days .tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll("#days .tab").forEach((x) => {
          x.classList.toggle("is-active", x === tab); x.setAttribute("aria-checked", x === tab);
        });
        days = Number(tab.dataset.days);
      });
    });
    let typing = null;
    document.getElementById("docSearch").addEventListener("input", (e) => {
      clearTimeout(typing);
      typing = setTimeout(() => { q = e.target.value.trim(); docPage = 1; loadDoctors(); }, 250);
    });

    loadGrants().then(() => loadDoctors()).catch((err) => alertStatus(String(err.message || err)));
    loadLog().catch(() => {});
  })();

  // ---------------- Mobile menu: the nav links fold into a ☰ button on small screens ----------------
  (function navMenu() {
    document.querySelectorAll(".nav").forEach((nav) => {
      const actions = nav.querySelector(".nav__actions");
      if (!actions) return;
      if (!actions.id) actions.id = "navMenu";
      const btn = document.createElement("button");
      btn.className = "nav__toggle";
      btn.type = "button";
      btn.setAttribute("aria-controls", actions.id);
      btn.setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-label", isAR ? "القائمة" : "Menu");
      btn.innerHTML = "<span></span><span></span><span></span>";
      nav.append(btn);
      const set = (open) => { nav.classList.toggle("is-open", open); btn.setAttribute("aria-expanded", String(open)); };
      btn.addEventListener("click", (e) => { e.stopPropagation(); set(!nav.classList.contains("is-open")); });
      actions.addEventListener("click", (e) => { if (e.target.closest("a")) set(false); });
      document.addEventListener("click", (e) => { if (!nav.contains(e.target)) set(false); });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") { set(false); btn.focus(); } });
      let y0 = 0;
      window.addEventListener("scroll", () => {
        if (!nav.classList.contains("is-open")) { y0 = scrollY; return; }
        if (Math.abs(scrollY - y0) > 60) set(false);
      }, { passive: true });
      window.matchMedia("(min-width: 821px)").addEventListener("change", (m) => { if (m.matches) set(false); });
    });
  })();

  // ---------------- MED PAIN VISUALS: body map + details ----------------
  (function painPage() {
    const area = document.getElementById("area");
    if (!area) return;
    const intensity = document.getElementById("intensity");
    const intensityVal = document.getElementById("intensityVal");
    const type = document.getElementById("type");
    const duration = document.getElementById("duration");
    const notes = document.getElementById("notes");
    const preview = document.getElementById("preview");
    const statusEl = document.getElementById("status");
    const label = document.getElementById("bodyLabel");
    const parts = document.querySelectorAll(".part[data-area]");
    const KEY = "spark_pain3d";
    const W = isAR
      ? { area: "المنطقة", intensity: "الشدة", type: "النوع", duration: "المدة", notes: "ملاحظات", saved: "تم الحفظ على هذا الجهاز." }
      : { area: "Area", intensity: "Intensity", type: "Type", duration: "Duration", notes: "Notes", saved: "Saved on this device." };
    const txt = (sel) => sel.selectedOptions[0]?.text || sel.value;

    function esc(s) {
      const d = document.createElement("div"); d.textContent = s; return d.innerHTML;
    }

    function render() {
      parts.forEach((p) => p.classList.toggle("is-active", p.dataset.area === area.value));
      if (label) label.innerHTML = `<span>${esc(txt(area))} • ${esc(intensity.value)}/10</span>`;
      if (intensityVal) {
        intensityVal.textContent = intensity.value;
        intensityVal.classList.remove("bump"); void intensityVal.offsetWidth; intensityVal.classList.add("bump");
      }
      const n = notes.value.trim();
      preview.innerHTML = '<span class="note__spark"></span>' +
        `${W.area}: <b>${esc(txt(area))}</b> • ${W.intensity}: <b>${esc(intensity.value)}</b> • ` +
        `${W.type}: <b>${esc(txt(type))}</b> • ${W.duration}: <b>${esc(txt(duration))}</b>` +
        (n ? `<br><span class="muted tiny">${W.notes}:</span> ${esc(n)}` : "");
    }

    parts.forEach((p) => p.addEventListener("click", () => { area.value = p.dataset.area; render(); }));
    [area, intensity, type, duration, notes].forEach((el) => el.addEventListener("input", render));

    document.getElementById("save")?.addEventListener("click", () => {
      localStorage.setItem(KEY, JSON.stringify({
        area: area.value, intensity: intensity.value, type: type.value, duration: duration.value, notes: notes.value,
      }));
      flash(statusEl, W.saved, "ok");
    });
    document.getElementById("clear")?.addEventListener("click", () => {
      localStorage.removeItem(KEY);
      area.selectedIndex = 0; type.selectedIndex = 0; duration.selectedIndex = 0;
      intensity.value = 5; notes.value = "";
      flash(statusEl, "");
      render();
    });

    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "null");
      if (saved) {
        if (saved.area) area.value = saved.area;
        if (saved.intensity) intensity.value = saved.intensity;
        if (saved.type) type.value = saved.type;
        if (saved.duration) duration.value = saved.duration;
        notes.value = saved.notes || "";
      }
    } catch (e) { /* ignore broken saved data */ }
    render();
  })();

  // =====================================================================
  // MOTION: progress bar, sticky nav, reveals, spotlight, ripples, hero
  // =====================================================================
  (function motion() {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Scroll progress bar + nav shadow
    const bar = document.createElement("div");
    bar.className = "progress";
    document.body.prepend(bar);
    const nav = document.querySelector(".nav");
    let ticking = false;
    function onScroll() {
      const max = document.documentElement.scrollHeight - innerHeight;
      bar.style.setProperty("--p", max > 0 ? (scrollY / max).toFixed(4) : 0);
      if (nav) nav.classList.toggle("is-scrolled", scrollY > 12);
      ticking = false;
    }
    addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
    onScroll();

    // Hero title: split letters so they fly in one by one
    document.querySelectorAll("[data-split]").forEach((el) => {
      let i = 0;
      el.querySelectorAll(":scope > .ch").forEach((ch) => ch.style.setProperty("--i", i++));
    });

    // Reveal cards and headings as they enter the screen (staggered)
    const targets = document.querySelectorAll(
      ".section__head, .card, .hero__badge, .hero__subtitle, .hero__cta, .hero__features, .scroll, .ecg, .footer__inner"
    );
    if (!reduce && "IntersectionObserver" in window) {
      const io = new IntersectionObserver((entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
        });
      }, { threshold: 0.08, rootMargin: "0px 0px -30px 0px" });
      const groups = new Map();
      targets.forEach((el) => {
        const parent = el.parentElement;
        const n = groups.get(parent) || 0;
        groups.set(parent, n + 1);
        el.style.setProperty("--d", `${Math.min(n, 6) * 90}ms`);
        el.classList.add("reveal");
        io.observe(el);
      });
    }

    // Cursor spotlight + shine on cards
    document.querySelectorAll(".card").forEach((card) => {
      card.classList.add("spot");
      if (card.classList.contains("tool")) {
        const shine = document.createElement("span");
        shine.className = "tool__shine";
        card.appendChild(shine);
      }
      card.addEventListener("pointermove", (e) => {
        const r = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${e.clientX - r.left}px`);
        card.style.setProperty("--my", `${e.clientY - r.top}px`);
      });
    });

    // Ripple on buttons and chips
    document.addEventListener("pointerdown", (e) => {
      const btn = e.target.closest(".btn, .chip");
      if (!btn || reduce) return;
      const r = btn.getBoundingClientRect();
      const size = Math.max(r.width, r.height);
      const s = document.createElement("span");
      s.className = "ripple";
      s.style.width = s.style.height = `${size}px`;
      s.style.left = `${e.clientX - r.left - size / 2}px`;
      s.style.top = `${e.clientY - r.top - size / 2}px`;
      btn.appendChild(s);
      setTimeout(() => s.remove(), 650);
    });

    // Uploader: highlight while dragging files over it
    document.querySelectorAll(".uploader").forEach((up) => {
      const input = up.querySelector("input[type=file]");
      ["dragenter", "dragover"].forEach((ev) => up.addEventListener(ev, (e) => { e.preventDefault(); up.classList.add("is-drag"); }));
      ["dragleave", "drop"].forEach((ev) => up.addEventListener(ev, () => up.classList.remove("is-drag")));
      up.addEventListener("drop", (e) => {
        e.preventDefault();
        if (input && e.dataTransfer?.files?.length) {
          input.files = e.dataTransfer.files;
          input.dispatchEvent(new Event("change"));
        }
      });
    });

    // Hero: soft "neural network" particles in SPARK colors
    const canvas = document.querySelector(".hero__canvas");
    if (!canvas || reduce) return;
    const ctx = canvas.getContext("2d");
    const colors = ["46,107,255", "24,191,167", "255,176,32"];
    let w = 0, h = 0, dots = [], raf = 0;
    const mouse = { x: -999, y: -999 };
    function resize() {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(Math.min(60, (w * h) / 16000));
      dots = Array.from({ length: count }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.35, vy: (Math.random() - 0.5) * 0.35,
        r: Math.random() * 2 + 1.2, c: colors[Math.floor(Math.random() * 3)],
      }));
    }
    function frame() {
      ctx.clearRect(0, 0, w, h);
      for (const d of dots) {
        d.x += d.vx; d.y += d.vy;
        if (d.x < 0 || d.x > w) d.vx *= -1;
        if (d.y < 0 || d.y > h) d.vy *= -1;
        const dx = d.x - mouse.x, dy = d.y - mouse.y, dist = Math.hypot(dx, dy);
        if (dist < 120) { d.x += dx / dist; d.y += dy / dist; }
      }
      for (let i = 0; i < dots.length; i++) {
        for (let j = i + 1; j < dots.length; j++) {
          const a = dots[i], b = dots[j];
          const dd = Math.hypot(a.x - b.x, a.y - b.y);
          if (dd < 130) {
            ctx.strokeStyle = `rgba(${a.c},${(1 - dd / 130) * 0.22})`;
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        }
      }
      for (const d of dots) {
        ctx.fillStyle = `rgba(${d.c},0.55)`;
        ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2); ctx.fill();
      }
      raf = requestAnimationFrame(frame);
    }
    const hero = canvas.parentElement;
    hero.addEventListener("pointermove", (e) => {
      const r = canvas.getBoundingClientRect();
      mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top;
    });
    hero.addEventListener("pointerleave", () => { mouse.x = mouse.y = -999; });
    addEventListener("resize", resize);
    // Pause when the hero is off screen or the tab is hidden (saves battery)
    const vis = new IntersectionObserver(([en]) => {
      cancelAnimationFrame(raf);
      if (en.isIntersecting && !document.hidden) raf = requestAnimationFrame(frame);
    });
    vis.observe(hero);
    document.addEventListener("visibilitychange", () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(frame);
    });
    resize();
  })();

})();
