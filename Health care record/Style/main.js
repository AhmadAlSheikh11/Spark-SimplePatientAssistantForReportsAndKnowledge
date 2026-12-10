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
      window.location.href = `/auth_patient?mode=login&next=${encodeURIComponent(location.pathname)}`;
      throw new Error(isAR ? "يرجى تسجيل الدخول." : "Please sign in.");
    }
    const data = await r.json().catch(() => ({}));
    if (!data.ok) throw new Error(data.error || t.failed);
    return data;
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
        card.style.transform = "perspective(900px) rotateX(0deg) rotateY(0deg) scale(1)";
      }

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

    function setStatus(text) {
      if (!statusEl) return;
      statusEl.textContent = text || "";
    }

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
        setStatus(String(e.message || e));
      }
    }

    async function saveSymptoms() {
      try {
        setStatus(t.saving);
        await api("/api/record/symptoms", { symptoms: (symptomsEl ? symptomsEl.value : "") });
        setStatus(t.saved);
      } catch (e) {
        setStatus(String(e.message || e));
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
        setStatus(t.saved);
      } catch (e) {
        setStatus(String(e.message || e));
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

    function setStatus(text) { if (statusEl) statusEl.textContent = text || ""; }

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
        setStatus(String(e.message || e));
      }
    }

    async function saveSymptoms() {
      try {
        setStatus(t.saving);
        await api("/api/record/symptoms", { symptoms: (symptomsEl ? symptomsEl.value : "") });
        setStatus(t.saved);
      } catch (e) {
        setStatus(String(e.message || e));
      }
    }

    async function sendChat(message) {
      addBubble(message, "user");
      const typing = addBubble(t.thinking, "bot");

      try {
        const data = await api("/api/ask", {
          message,
          symptoms: (symptomsEl ? symptomsEl.value : "")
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
        chip.textContent = isAR ? "سجلي" : "My record";
        chip.href = isAR ? "/record_ar" : "/record";
      }
    }).catch(() => {});
  })();

  // ---------------- Patient sign up / sign in ----------------
  (function patientAuth() {
    const form = document.getElementById("patientForm");
    if (!form) return;

    const isLogin = qs("mode") === "login";
    const next = qs("next") || "";
    const safeNext = /^\/[A-Za-z0-9_\-\/]*$/.test(next) && !next.startsWith("//") ? next : "/record";

    const statusEl = document.getElementById("status");
    const setStatus = (text) => { if (statusEl) statusEl.textContent = text || ""; };

    if (isLogin) {
      document.title = "SPARK • Patient Sign In";
      const title = document.getElementById("title");
      const subtitle = document.getElementById("subtitle");
      if (title) title.textContent = "Patient • Sign In";
      if (subtitle) subtitle.textContent = "Sign in to open your medical record.";
      form.querySelectorAll("[data-signup-only]").forEach((el) => { el.hidden = true; });
      const pass = document.getElementById("pPass");
      if (pass) { pass.autocomplete = "current-password"; pass.placeholder = "Your password"; }
      const submit = document.getElementById("submitBtn");
      if (submit) submit.textContent = "Sign In";
      const swap = document.getElementById("swapMode");
      if (swap) { swap.textContent = "Create a new account"; swap.href = `/auth_patient${next ? `?next=${encodeURIComponent(safeNext)}` : ""}`; }
    } else {
      const swap = document.getElementById("swapMode");
      if (swap && next) swap.href = `/auth_patient?mode=login&next=${encodeURIComponent(safeNext)}`;
    }

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = (document.getElementById("pEmail")?.value || "").trim();
      const password = document.getElementById("pPass")?.value || "";
      try {
        setStatus(isLogin ? "Signing in..." : "Creating account...");
        if (isLogin) {
          await api("/api/auth/login", { email, password });
        } else {
          const name = (document.getElementById("pName")?.value || "").trim();
          const plan = form.querySelector("input[name='plan']:checked")?.value || "free";
          await api("/api/auth/signup", { name, email, password, plan });
        }
        window.location.href = safeNext;
      } catch (err) {
        setStatus(String(err.message || err));
      }
    });
  })();

})();
