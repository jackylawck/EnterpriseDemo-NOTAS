(function () {
  "use strict";

  const I18N = window.NOTAS_I18N;
  if (!I18N) {
    return;
  }

  const ALLOWED_LANGS = new Set(I18N.allowedLangs);
  const ALLOWED_CASES = new Set(I18N.allowedCases);

  // Pure DOM element helper (zero innerHTML across entire codebase)
  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs && typeof attrs === "object") {
      Object.keys(attrs).forEach((key) => {
        const val = attrs[key];
        if (val === undefined || val === null || val === false) return;
        if (key === "className") {
          node.className = String(val);
        } else if (key === "text") {
          node.textContent = String(val);
        } else if (key === "value") {
          node.value = String(val);
        } else if (key === "checked") {
          node.checked = Boolean(val);
        } else if (key === "selected") {
          node.selected = Boolean(val);
        } else if (key === "open") {
          node.open = Boolean(val);
        } else if (key === "dataset" && typeof val === "object") {
          Object.keys(val).forEach((dk) => {
            node.dataset[dk] = String(val[dk]);
          });
        } else if (key === "on" && typeof val === "object") {
          Object.keys(val).forEach((ev) => {
            node.addEventListener(ev, val[ev]);
          });
        } else {
          node.setAttribute(key, String(val));
        }
      });
    }
    if (children !== undefined && children !== null) {
      const list = Array.isArray(children) ? children : [children];
      list.forEach((child) => {
        if (child === undefined || child === null || child === false) return;
        if (typeof child === "string" || typeof child === "number") {
          node.appendChild(document.createTextNode(String(child)));
        } else {
          node.appendChild(child);
        }
      });
    }
    return node;
  }

  function getHKTTimestamp() {
    const now = new Date();
    const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
    const hkt = new Date(utcMs + 8 * 3600000);
    const pad = (n) => String(n).padStart(2, "0");
    return (
      hkt.getFullYear() + "-" + pad(hkt.getMonth() + 1) + "-" + pad(hkt.getDate()) +
      " " + pad(hkt.getHours()) + ":" + pad(hkt.getMinutes()) + ":" + pad(hkt.getSeconds())
    );
  }

  function getCompactDate() {
    const now = new Date();
    const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
    const hkt = new Date(utcMs + 8 * 3600000);
    const pad = (n) => String(n).padStart(2, "0");
    return String(hkt.getFullYear()) + pad(hkt.getMonth() + 1) + pad(hkt.getDate());
  }

  function readValidatedParams() {
    let lang = "zh";
    let caseId = "valid";
    try {
      const params = new URLSearchParams(window.location.search);
      const rawLang = (params.get("lang") || "").trim().toLowerCase();
      const rawCase = (params.get("case") || "").trim().toLowerCase();
      if (ALLOWED_LANGS.has(rawLang)) {
        lang = rawLang;
      }
      if (ALLOWED_CASES.has(rawCase)) {
        caseId = rawCase;
      }
    } catch (_err) {
      // Fallback safely to defaults
    }
    return { lang, caseId };
  }

  function syncUrlParams(lang, activeCase) {
    try {
      const url = new URL(window.location.href);
      if (lang === "zh") {
        url.searchParams.delete("lang");
      } else if (ALLOWED_LANGS.has(lang)) {
        url.searchParams.set("lang", lang);
      }
      if (activeCase === "valid") {
        url.searchParams.delete("case");
      } else if (ALLOWED_CASES.has(activeCase)) {
        url.searchParams.set("case", activeCase);
      }
      window.history.replaceState(null, "", url.toString());
    } catch (_err) {
      // Ignore under restricted origins such as file://
    }
  }

  function buildFormFromCase(caseKey, lang) {
    const safeCase = ALLOWED_CASES.has(caseKey) ? caseKey : "valid";
    const safeLang = ALLOWED_LANGS.has(lang) ? lang : "zh";
    const src = I18N.cases[safeCase].data[safeLang];
    return {
      applicantName: src.applicantName,
      staffNo: src.staffNo,
      applicantEmail: src.applicantEmail,
      dept: src.dept,
      managerEmail: src.managerEmail,
      workDate: src.workDate,
      startTime: src.startTime,
      endTime: src.endTime,
      totalDays: src.totalDays,
      reason: src.reason,
      loneWorkFlag: Boolean(src.loneWorkFlag),
      picsAccepted: true
    };
  }

  const initParams = readValidatedParams();

  let state = {
    lang: initParams.lang,
    activeCase: initParams.caseId,
    step: 1,
    errorMsg: "",
    form: buildFormFromCase(initParams.caseId, initParams.lang),
    caseId: "",
    submitTimeHKT: "",
    directoryValid: true,
    statusCode: "MGR_PENDING",
    tiers: {
      mgr: { action: null, comment: "", time: "" },
      hr: { action: null, comment: "", time: "" },
      cod: { action: null, comment: "", time: "" }
    },
    draftComment: ""
  };

  let root = null;
  let stepperBar = null;

  function tSim() {
    return I18N.sim[state.lang];
  }

  function getDeptLabel(val) {
    const found = I18N.departments.find((d) => d.val === val);
    return found ? found[state.lang] : String(val ?? "");
  }

  function getStatusClass(code) {
    if (code === "MGR_PENDING") return "sp-pill sp-mgr";
    if (code === "HR_PENDING") return "sp-pill sp-hr";
    if (code === "COD_PENDING") return "sp-pill sp-cod";
    if (code === "APPROVED") return "sp-pill sp-ok";
    return "sp-pill sp-rej";
  }

  function getStatusLabel(code) {
    const map = tSim().statuses;
    return map[code] || String(code ?? "");
  }

  function createStatusPill(code) {
    return el("span", {
      className: getStatusClass(code),
      text: getStatusLabel(code)
    });
  }

  function validateManagerEmail(email) {
    const trimmed = String(email ?? "").trim().toLowerCase();
    return /^[^\s@]+@(demo-enterprise\.local|example\.com)$/.test(trimmed);
  }

  function isNightOrLoneWork(form) {
    if (form.loneWorkFlag) return true;
    const startHour = Number(String(form.startTime || "00:00").split(":")[0]);
    const endHour = Number(String(form.endTime || "00:00").split(":")[0]);
    return startHour >= 22 || startHour < 6 || endHour <= 6;
  }

  function downloadTextFile(filename, content) {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function applyStaticI18n() {
    const seo = I18N.seo[state.lang];
    const dict = I18N.ui[state.lang];

    document.documentElement.lang = seo.htmlLang;
    document.title = seo.title;

    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute("content", seo.description);
    }

    document.querySelectorAll("[data-i18n]").forEach((node) => {
      const key = node.getAttribute("data-i18n");
      if (key && Object.prototype.hasOwnProperty.call(dict, key)) {
        node.textContent = dict[key];
      }
    });
  }

  function updateStepper() {
    stepperBar.querySelectorAll(".step-pill").forEach((pill) => {
      const s = Number(pill.dataset.step);
      pill.classList.remove("current", "done");
      if (s === state.step) pill.classList.add("current");
      else if (s < state.step) pill.classList.add("done");
    });
  }

  function makeField(labelText, inputEl, forId) {
    return el("div", { className: "sim-field" }, [
      el("label", { for: forId, text: labelText }),
      inputEl
    ]);
  }

  function loadCasePreset(caseKey) {
    if (!ALLOWED_CASES.has(caseKey)) return;
    state.activeCase = caseKey;
    state.step = 1;
    state.errorMsg = "";
    state.form = buildFormFromCase(caseKey, state.lang);
    syncUrlParams(state.lang, state.activeCase);
    render();
  }

  function renderStep1() {
    const s = tSim();
    const f = state.form;

    const headerRow = el("div", { className: "sim-header-row" }, [
      el("h3", { text: s.s1Title })
    ]);

    const presetBar = el("div", { className: "preset-bar" });
    I18N.allowedCases.forEach((caseKey) => {
      const cfg = I18N.cases[caseKey];
      const classes = ["btn-mini"];
      if (cfg.warnStyle) classes.push("warn-preset");
      if (state.activeCase === caseKey) classes.push("active-case");
      presetBar.appendChild(
        el("button", {
          type: "button",
          className: classes.join(" "),
          text: cfg.btnLabel[state.lang],
          on: { click: () => loadCasePreset(caseKey) }
        })
      );
    });

    const picsDetails = el("details", { className: "expander expander-top" }, [
      el("summary", { text: s.picsSummary }),
      el("p", { className: "expander-note", text: s.picsBody })
    ]);

    const deptSelect = el("select", {
      className: "sim-select",
      id: "fDept",
      on: { change: (e) => { state.form.dept = e.target.value; } }
    }, I18N.departments.map((d) =>
      el("option", {
        value: d.val,
        selected: f.dept === d.val,
        text: d[state.lang]
      })
    ));

    const grid1 = el("div", { className: "sim-grid-3" }, [
      makeField(s.lblName, el("input", {
        className: "sim-input",
        id: "fName",
        type: "text",
        value: f.applicantName,
        on: { input: (e) => { state.form.applicantName = e.target.value; } }
      }), "fName"),
      makeField(s.lblStaffNo, el("input", {
        className: "sim-input",
        id: "fStaffNo",
        type: "text",
        value: f.staffNo,
        on: { input: (e) => { state.form.staffNo = e.target.value; } }
      }), "fStaffNo"),
      makeField(s.lblDept, deptSelect, "fDept")
    ]);

    const grid2 = el("div", { className: "sim-grid-3" }, [
      makeField(s.lblAppEmail, el("input", {
        className: "sim-input",
        id: "fAppEmail",
        type: "email",
        value: f.applicantEmail,
        on: { input: (e) => { state.form.applicantEmail = e.target.value; } }
      }), "fAppEmail"),
      makeField(s.lblMgrEmail, el("input", {
        className: "sim-input",
        id: "fMgrEmail",
        type: "email",
        value: f.managerEmail,
        on: { input: (e) => { state.form.managerEmail = e.target.value; } }
      }), "fMgrEmail"),
      makeField(s.lblWorkDate, el("input", {
        className: "sim-input",
        id: "fWorkDate",
        type: "date",
        value: f.workDate,
        on: { input: (e) => { state.form.workDate = e.target.value; } }
      }), "fWorkDate")
    ]);

    const grid3 = el("div", { className: "sim-grid-3" }, [
      makeField(s.lblStart, el("input", {
        className: "sim-input",
        id: "fStart",
        type: "time",
        value: f.startTime,
        on: { input: (e) => { state.form.startTime = e.target.value; } }
      }), "fStart"),
      makeField(s.lblEnd, el("input", {
        className: "sim-input",
        id: "fEnd",
        type: "time",
        value: f.endTime,
        on: { input: (e) => { state.form.endTime = e.target.value; } }
      }), "fEnd"),
      makeField(s.lblDays, el("input", {
        className: "sim-input",
        id: "fDays",
        type: "number",
        step: "0.5",
        min: "0.5",
        value: f.totalDays,
        on: { input: (e) => { state.form.totalDays = e.target.value; } }
      }), "fDays")
    ]);

    const reasonArea = el("textarea", {
      className: "sim-textarea",
      id: "fReason",
      value: f.reason,
      on: { input: (e) => { state.form.reason = e.target.value; } }
    });
    const reasonField = makeField(s.lblReason, reasonArea, "fReason");

    const declBox = el("div", { className: "decl-box" }, [
      el("label", { className: "decl-label" }, [
        el("input", {
          type: "checkbox",
          id: "fPics",
          checked: f.picsAccepted,
          on: { change: (e) => { state.form.picsAccepted = e.target.checked; } }
        }),
        el("span", { text: s.lblPics })
      ])
    ]);

    const errorAlert = state.errorMsg
      ? el("div", { className: "alert-box alert-warn alert-spaced", text: "⚠️ " + state.errorMsg })
      : null;

    const actionBar = el("div", { className: "action-bar" }, [
      el("span", { className: "sim-hint", text: s.triggerHint }),
      el("button", {
        type: "button",
        className: "btn-primary",
        text: s.btnSubmit,
        on: { click: handleSubmitStep1 }
      })
    ]);

    root.replaceChildren(
      headerRow,
      presetBar,
      picsDetails,
      grid1,
      grid2,
      grid3,
      reasonField,
      declBox,
      ...(errorAlert ? [errorAlert] : []),
      actionBar
    );
  }

  function handleSubmitStep1() {
    const s = tSim();
    const f = state.form;

    if (!f.applicantName.trim() || !f.staffNo.trim() || !f.managerEmail.trim() || !f.reason.trim()) {
      state.errorMsg = s.errMissing;
      render();
      return;
    }

    const parsedDays = Number(f.totalDays);
    if (!String(f.totalDays ?? "").trim() || !Number.isFinite(parsedDays) || parsedDays <= 0) {
      state.errorMsg = s.errDays;
      render();
      return;
    }

    if (!f.picsAccepted) {
      state.errorMsg = s.errPics;
      render();
      return;
    }

    state.errorMsg = "";
    state.submitTimeHKT = getHKTTimestamp();
    state.caseId = "OT-" + getCompactDate() + "-108";
    state.directoryValid = validateManagerEmail(f.managerEmail);
    state.tiers = {
      mgr: { action: null, comment: "", time: "" },
      hr: { action: null, comment: "", time: "" },
      cod: { action: null, comment: "", time: "" }
    };
    state.draftComment = "";

    if (!state.directoryValid) {
      state.statusCode = "REJECTED";
      state.tiers.mgr = {
        action: "Rejected",
        comment: s.autoRejectComment,
        time: state.submitTimeHKT
      };
    } else {
      state.statusCode = "MGR_PENDING";
    }

    state.step = 2;
    render();
    document.getElementById("simulatorSection").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderStep2() {
    const s = tSim();
    const f = state.form;

    if (!state.directoryValid) {
      const headerRow = el("div", { className: "sim-header-row" }, [
        el("h3", { text: s.s2ScopeTitle }),
        createStatusPill(state.statusCode)
      ]);

      const failBanner = el("div", {
        className: "alert-box alert-fail",
        text: s.s2ScopeFailPrefix + f.managerEmail + s.s2ScopeFailSuffix
      });

      const stack = el("div", { className: "tier-stack" }, [
        el("div", { className: "tier-card rej-tier" }, [
          el("div", { className: "tier-head" }, [
            el("span", { className: "tier-title", text: s.s2ScopeCard1Title }),
            el("span", { className: "tier-meta", text: state.submitTimeHKT + " (HKT)" })
          ]),
          el("p", { className: "tier-desc" }, [
            s.s2ScopeCard1Body,
            el("code", { text: state.caseId })
          ])
        ]),
        el("div", { className: "tier-card rej-tier" }, [
          el("div", { className: "tier-head" }, [
            el("span", { className: "tier-title", text: s.s2ScopeCard2Title }),
            el("span", { className: "tier-meta", text: "To: " + f.applicantEmail })
          ]),
          el("p", { className: "tier-desc", text: s.s2ScopeCard2Body })
        ])
      ]);

      const actionBar = el("div", { className: "action-bar" }, [
        el("button", {
          type: "button",
          className: "btn-secondary",
          text: s.btnFixEmail,
          on: { click: () => { state.step = 1; render(); } }
        }),
        el("button", {
          type: "button",
          className: "btn-primary",
          text: s.btnInspectLedger,
          on: { click: () => { state.step = 3; render(); } }
        })
      ]);

      root.replaceChildren(headerRow, failBanner, stack, actionBar);
      return;
    }

    const headerRow = el("div", { className: "sim-header-row" }, [
      el("h3", { text: s.s2ApprovalsTitle }),
      createStatusPill(state.statusCode)
    ]);

    const verifiedBanner = el("div", {
      className: "alert-box alert-pass",
      text: "✅ " + s.s2VerifiedLead + " (" + f.managerEmail + ") • " + state.caseId + " • " + state.submitTimeHKT + " (HKT) • " + s.s2VerifiedTail
    });

    const loneWorkBanner = isNightOrLoneWork(f)
      ? el("div", { className: "alert-box alert-warn", text: s.s2LoneWorkWarn })
      : null;

    const leadText = el("p", { className: "sim-lead", text: s.s2Guide });

    const tierConfigs = [
      { key: "mgr", activeCode: "MGR_PENDING", title: s.tier1Title, approver: f.managerEmail, nextCode: "HR_PENDING" },
      { key: "hr", activeCode: "HR_PENDING", title: s.tier2Title, approver: "hr-compliance@demo-enterprise.local", nextCode: "COD_PENDING" },
      { key: "cod", activeCode: "COD_PENDING", title: s.tier3Title, approver: "cod-office@demo-enterprise.local", nextCode: "APPROVED" }
    ];

    const stack = el("div", { className: "tier-stack" });

    tierConfigs.forEach((tc) => {
      const tData = state.tiers[tc.key];
      const isCurrent = state.statusCode === tc.activeCode;
      let cardClass = "tier-card";
      if (isCurrent) cardClass += " active-tier";
      else if (tData.action === "Approved") cardClass += " done-tier";
      else if (tData.action === "Rejected") cardClass += " rej-tier";

      const head = el("div", { className: "tier-head" }, [
        el("span", { className: "tier-title", text: tc.title }),
        el("span", { className: "tier-meta" }, [
          s.assignedTo,
          el("code", { text: tc.approver })
        ])
      ]);

      let bodyNode;
      if (isCurrent) {
        const handleDecision = (act) => {
          const commentText = state.draftComment.trim() || (act === "Approved" ? s.defaultApproveComment : s.defaultRejectComment);
          state.tiers[tc.key] = {
            action: act,
            comment: commentText,
            time: getHKTTimestamp()
          };
          state.draftComment = "";
          state.statusCode = act === "Approved" ? tc.nextCode : "REJECTED";
          render();
        };

        bodyNode = el("div", { className: "tier-controls" }, [
          el("input", {
            className: "sim-input",
            type: "text",
            value: state.draftComment,
            placeholder: s.commentPlaceholder,
            on: { input: (e) => { state.draftComment = e.target.value; } }
          }),
          el("button", {
            type: "button",
            className: "btn-approve",
            text: s.btnApprove,
            on: { click: () => handleDecision("Approved") }
          }),
          el("button", {
            type: "button",
            className: "btn-reject",
            text: s.btnReject,
            on: { click: () => handleDecision("Rejected") }
          })
        ]);
      } else if (tData.action) {
        bodyNode = el("div", { className: "tier-result" }, [
          el("strong", { text: tData.action === "Approved" ? "✅ Approved" : "❌ Rejected" }),
          " • " + tData.time + " (HKT) • " + s.lblComment + tData.comment
        ]);
      } else {
        bodyNode = el("div", {
          className: "tier-wait",
          text: state.statusCode === "REJECTED" ? s.waitSkipped : s.waitPending
        });
      }

      stack.appendChild(el("div", { className: cardClass }, [head, bodyNode]));
    });

    const isTerminal = state.statusCode === "APPROVED" || state.statusCode === "REJECTED";
    const terminalBanner = isTerminal
      ? el("div", {
          className: "alert-box " + (state.statusCode === "APPROVED" ? "alert-pass" : "alert-fail"),
          text: state.statusCode === "APPROVED" ? s.terminalApproved : s.terminalRejected
        })
      : null;

    const actionBar = el("div", { className: "action-bar" }, [
      el("button", {
        type: "button",
        className: "btn-secondary",
        text: s.btnBack1,
        on: { click: () => { state.step = 1; render(); } }
      }),
      el("button", {
        type: "button",
        className: "btn-primary",
        text: s.btnGo3,
        on: {
          click: () => {
            state.step = 3;
            render();
            document.getElementById("simulatorSection").scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }
      })
    ]);

    root.replaceChildren(
      headerRow,
      verifiedBanner,
      ...(loneWorkBanner ? [loneWorkBanner] : []),
      leadText,
      stack,
      ...(terminalBanner ? [terminalBanner] : []),
      actionBar
    );
  }

  function buildAuditReceiptText() {
    const f = state.form;
    const t = state.tiers;
    if (state.lang === "en") {
      return [
        "Enterprise Demo Framework - Non-Operating Time Attendance Audit Record",
        "Ref: DEMO-ATT-GOV-2026-V1 | SharePoint List: Demo_Non_Operating_OT",
        "======================================================================",
        "Case ID: " + state.caseId,
        "Final Status: " + getStatusLabel(state.statusCode),
        "Submission Time (HKT): " + state.submitTimeHKT,
        "Applicant: " + f.applicantName + " (" + f.staffNo + ") | Dept: " + getDeptLabel(f.dept),
        "Applicant Email: " + f.applicantEmail,
        "Manager Email: " + f.managerEmail + " [Entra ID Verified: " + (state.directoryValid ? "YES" : "NO") + "]",
        "Attendance Schedule: " + f.workDate + " | " + f.startTime + " - " + f.endTime + " (" + f.totalDays + " day(s))",
        "ISO 45001 Night/Lone-Work Flag: " + (isNightOrLoneWork(f) ? "YES" : "NO"),
        "Duty Reason: " + f.reason,
        "",
        "[Multi-Tier Approval Audit Trail]",
        "Tier 1 (Department Manager): " + (t.mgr.action || "Pending") + " | Time: " + (t.mgr.time || "-") + " | Comment: " + (t.mgr.comment || "-"),
        "Tier 2 (HR Compliance): " + (t.hr.action || "Pending") + " | Time: " + (t.hr.time || "-") + " | Comment: " + (t.hr.comment || "-"),
        "Tier 3 (Executive / COD): " + (t.cod.action || "Pending") + " | Time: " + (t.cod.time || "-") + " | Comment: " + (t.cod.comment || "-"),
        "",
        "Retention Policy: Retained for 7 years in accordance with labor recordkeeping & ISO 27001 / 45001 controls."
      ].join("\n");
    }
    return [
      "Enterprise Demo Framework - 非營運時段考勤治理電子審計存證",
      "受控編號：DEMO-ATT-GOV-2026-V1 | SharePoint 清單：Demo_Non_Operating_OT",
      "======================================================================",
      "申報編號 (Title)：" + state.caseId,
      "當前審核狀態 (Status)：" + getStatusLabel(state.statusCode),
      "提交時間 (HKT)：" + state.submitTimeHKT,
      "申報員工：" + f.applicantName + " (" + f.staffNo + ") | 組別：" + getDeptLabel(f.dept),
      "申請人電郵：" + f.applicantEmail,
      "主管公司電郵：" + f.managerEmail + " [Entra ID 目錄驗證：" + (state.directoryValid ? "通過" : "無效攔截") + "]",
      "出勤時段：" + f.workDate + " | " + f.startTime + " - " + f.endTime + "（共 " + f.totalDays + " 日）",
      "ISO 45001 深夜／單獨作業標記：" + (isNightOrLoneWork(f) ? "是" : "否"),
      "上班原因：" + f.reason,
      "",
      "【三級動態審批審計軌跡 (Audit Trail)】",
      "第 1 棒（部門主管）：" + (t.mgr.action || "待處理") + " | 時間：" + (t.mgr.time || "-") + " | 意見：" + (t.mgr.comment || "-"),
      "第 2 棒（人力資源部）：" + (t.hr.action || "待處理") + " | 時間：" + (t.hr.time || "-") + " | 意見：" + (t.hr.comment || "-"),
      "第 3 棒（高階營運主管 COD）：" + (t.cod.action || "待處理") + " | 時間：" + (t.cod.time || "-") + " | 意見：" + (t.cod.comment || "-"),
      "",
      "留存聲明：本紀錄已寫入企業受控 SharePoint 清單，依勞工法規及 ISO 27001 / 45001 體系要求保留至少 7 年。"
    ].join("\n");
  }

  function renderStep3() {
    const s = tSim();
    const f = state.form;
    const t = state.tiers;
    const receiptFilename = state.caseId + "_Audit_Receipt.txt";

    const jsonPayload = JSON.stringify({
      listName: "Demo_Non_Operating_OT",
      Title: state.caseId,
      ApplicantName: f.applicantName,
      StaffNo: f.staffNo,
      Department: getDeptLabel(f.dept),
      ManagerEmail: f.managerEmail,
      DirectoryVerified: state.directoryValid,
      WorkDate: f.workDate,
      TimeRange: f.startTime + " - " + f.endTime,
      TotalDays: Number(f.totalDays),
      LoneWorkSafetyFlag: isNightOrLoneWork(f),
      Status: getStatusLabel(state.statusCode),
      ManagerAction: t.mgr.action,
      ManagerActionDate: t.mgr.time || null,
      HRAction: t.hr.action,
      HRActionDate: t.hr.time || null,
      CODAction: t.cod.action,
      CODActionDate: t.cod.time || null
    }, null, 2);

    const headerRow = el("div", { className: "sim-header-row" }, [
      el("h3", { text: s.s3Title }),
      el("span", { className: "role-badge", text: "List: Demo_Non_Operating_OT" })
    ]);

    const leadText = el("p", { className: "sim-lead", text: s.s3Lead });

    const tableWrap = el("div", { className: "table-container ledger-wrap" }, [
      el("table", null, [
        el("thead", null, [
          el("tr", null, [
            el("th", { text: s.thTitle }),
            el("th", { text: s.thApplicant }),
            el("th", { text: s.thDept }),
            el("th", { text: s.thSchedule }),
            el("th", { text: s.thStatus }),
            el("th", { text: s.thTrail })
          ])
        ]),
        el("tbody", null, [
          el("tr", null, [
            el("td", null, [el("code", { text: state.caseId })]),
            el("td", null, [
              f.applicantName,
              el("span", { className: "cell-sub", text: f.staffNo })
            ]),
            el("td", { text: getDeptLabel(f.dept) }),
            el("td", null, [
              f.workDate,
              el("span", { className: "cell-sub", text: f.startTime + "–" + f.endTime + " (" + f.totalDays + "d)" })
            ]),
            el("td", null, [createStatusPill(state.statusCode)]),
            el("td", { className: "cell-trail" }, [
              el("span", { className: "cell-trail-line", text: "T1: " + (t.mgr.action || "-") }),
              el("span", { className: "cell-trail-line", text: "T2: " + (t.hr.action || "-") }),
              el("span", { className: "cell-trail-line", text: "T3: " + (t.cod.action || "-") })
            ])
          ])
        ])
      ])
    ]);

    const jsonDetails = el("details", { className: "expander", open: true }, [
      el("summary", { text: s.jsonSummary }),
      el("div", { className: "json-preview", text: jsonPayload })
    ]);

    const downloadWrap = el("div", { className: "download-wrap" }, [
      el("button", {
        type: "button",
        className: "btn-secondary full",
        text: s.btnDownloadPrefix + receiptFilename + s.btnDownloadSuffix,
        on: { click: () => downloadTextFile(receiptFilename, buildAuditReceiptText()) }
      })
    ]);

    const actionBar = el("div", { className: "action-bar" }, [
      el("button", {
        type: "button",
        className: "btn-secondary",
        text: s.btnBack2,
        on: { click: () => { state.step = 2; render(); } }
      }),
      el("button", {
        type: "button",
        className: "btn-primary",
        text: s.btnReset,
        on: {
          click: () => {
            loadCasePreset(state.activeCase);
            document.getElementById("simulatorSection").scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }
      })
    ]);

    root.replaceChildren(headerRow, leadText, tableWrap, jsonDetails, downloadWrap, actionBar);
  }

  function render() {
    applyStaticI18n();
    updateStepper();
    if (state.step === 1) renderStep1();
    else if (state.step === 2) renderStep2();
    else renderStep3();
  }

  function toggleLanguage() {
    const prevLang = state.lang;
    const nextLang = prevLang === "zh" ? "en" : "zh";
    state.lang = nextLang;

    // If applicantName & reason still match the active preset in prevLang, translate them smoothly
    const prevPreset = I18N.cases[state.activeCase].data[prevLang];
    const nextPreset = I18N.cases[state.activeCase].data[nextLang];
    if (state.form.applicantName === prevPreset.applicantName) {
      state.form.applicantName = nextPreset.applicantName;
    }
    if (state.form.reason === prevPreset.reason) {
      state.form.reason = nextPreset.reason;
    }

    syncUrlParams(state.lang, state.activeCase);
    render();
  }

  function init() {
    root = document.getElementById("simAppRoot");
    stepperBar = document.getElementById("stepperBar");
    const langBtn = document.getElementById("langBtn");

    if (!root || !stepperBar || !langBtn) return;

    langBtn.addEventListener("click", toggleLanguage);
    render();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
