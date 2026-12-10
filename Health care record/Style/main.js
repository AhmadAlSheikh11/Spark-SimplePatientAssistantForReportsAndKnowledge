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
      window.location.href = `${isAR ? "/auth_patient_ar" : "/auth_patient"}?mode=login&next=${encodeURIComponent(location.pathname)}`;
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
  };
  function translateError(msg) {
    if (!isAR || !msg) return msg;
    if (AR_ERRORS[msg]) return AR_ERRORS[msg];
    if (msg.startsWith("Too many failed attempts")) return "محاولات خاطئة كثيرة. حاول مرة أخرى بعد 10 دقائق.";
    if (msg.startsWith("File type not allowed:")) return "نوع الملف غير مسموح:" + msg.slice("File type not allowed:".length);
    return msg;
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
    ["record", "med_search", "pain_3d", "auth_patient", "auth_doctor", "auth_institution"]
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
        chip.textContent = isAR ? "سجلي الطبي" : "My record";
        chip.href = isAR ? "/record_ar" : "/record";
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
    const safeNext = /^\/[A-Za-z0-9_\-\/]*$/.test(next) && !next.startsWith("//") ? next : L.home;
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
      if (swap) { swap.textContent = L.swap; swap.href = L.base + (next ? `?next=${encodeURIComponent(safeNext)}` : ""); }
    } else if (swap && next) {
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
        if (isLogin) {
          await api("/api/auth/login", { email, password });
        } else {
          const name = (document.getElementById("pName")?.value || "").trim();
          const plan = form.querySelector("input[name='plan']:checked")?.value || "free";
          await api("/api/auth/signup", { name, email, password, plan });
        }
        setStatus(L.ok, "ok");
        window.location.href = safeNext;
      } catch (err) {
        submit?.classList.remove("is-loading");
        setStatus(String(err.message || err), "error");
        form.querySelectorAll(".input").forEach((el) => {
          el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake");
        });
      }
    });
  })();

  // ---------------- Doctor / institution forms (accounts arrive in phase 2) ----------------
  (function comingSoonForms() {
    ["doctorForm", "instForm"].forEach((id) => {
      const form = document.getElementById(id);
      if (!form) return;
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        flash(form.querySelector(".status"),
          isAR ? "شكراً! حسابات الأطباء والمؤسسات قيد التطوير وستتوفر قريباً."
               : "Thanks! Doctor and institution accounts are being built and will open soon.", "ok");
      });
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
