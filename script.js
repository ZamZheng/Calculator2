const app = document.querySelector("#app");

let currentStep = "settlementPath";
let stepHistory = [];
let state = {
  settlementPath: null,
  insuranceType: null,
  employeeTier: null,
  employmentStatus: null,
  residentTier: null,
  ageGroup: null,
  studentTier: null,
  usedAmount: "",
};

function render() {
  const step = STEPS[currentStep];
  app.innerHTML = `
    <main class="app-shell">
      <header class="topbar">
        <button class="back-btn" type="button" ${stepHistory.length ? "" : "disabled"} aria-label="返回">‹</button>
        <h1 class="top-title">${currentStep === "result" ? "预估结果" : "患者本次治疗预估自付"}</h1>
        <button class="ghost-btn" type="button" aria-label="更多">⋯</button>
      </header>
      ${step.type === "result" ? renderResultPage(step) : renderStepPage(step)}
    </main>
  `;

  bindEvents(step);
}

function renderStepPage(step) {
  return `
    <section class="content">
      <div class="step-head">
        <div class="step-icon">${step.icon}</div>
        <div>
          <h2 class="step-title">${step.title}</h2>
          <p class="step-subtitle"><strong>第 ${step.stepNumber} 步</strong>｜${step.subtitle}</p>
          <p class="step-desc">${step.description}</p>
        </div>
      </div>
      ${step.type === "amount" ? renderAmountStep(step) : renderChoiceStep(step)}
      ${step.hint ? `<div class="hint"><span class="hint-icon">i</span><span>${step.hint}</span></div>` : ""}
    </section>
    <footer class="bottom-bar">
      <div class="progress"><div class="progress-fill" style="width: ${(step.stepNumber / step.totalSteps) * 100}%"></div></div>
      <div class="step-count"><strong>${step.stepNumber}</strong> / ${step.totalSteps} 步</div>
      <button class="primary-btn js-next" type="button" ${canContinue(step) ? "" : "disabled"}>
        ${step.key === "usedAmount" ? "查看结果" : "继续"}
      </button>
    </footer>
  `;
}

function renderChoiceStep(step) {
  const selectedValue = state[step.stateKey];
  return `
    <div class="option-list">
      ${step.options
        .map(
          (option) => `
            <button class="option-card ${selectedValue === option.value ? "is-selected" : ""}" type="button" data-value="${option.value}">
              <span class="option-icon">${option.icon}</span>
              <span>
                <p class="option-title">${option.label}</p>
                <p class="option-desc">${option.description}</p>
              </span>
              <span class="option-mark">${selectedValue === option.value ? "✓" : ""}</span>
            </button>
          `
        )
        .join("")}
    </div>
  `;
}

function renderAmountStep(step) {
  const amount = state.usedAmount;
  return `
    <div class="amount-panel">
      <label for="usedAmount">请输入金额（元）</label>
      <input class="amount-input" id="usedAmount" type="text" inputmode="numeric" pattern="[0-9]*" placeholder="0" value="${amount}" />
      <p class="step-desc">若不清楚，可填写 0，系统将在结果页提示仅供参考。</p>
    </div>
    <div class="quick-list">
      ${step.quickValues
        .map(
          (value) => `
            <button class="quick-btn ${Number(amount) === value ? "is-selected" : ""}" type="button" data-amount="${value}">
              ${value === 30000 ? "30000+" : value}
            </button>
          `
        )
        .join("")}
    </div>
  `;
}

function renderResultPage(step) {
  const results = calculateAllTreatments(state);
  const warnings = Array.from(new Set(results.flatMap((item) => item.warnings)));

  return `
    <section class="content result-content">
      <div class="step-head">
        <div class="step-icon">${step.icon}</div>
        <div>
          <h2 class="step-title">${step.title}</h2>
          <p class="step-subtitle">${step.subtitle}</p>
          <p class="step-desc">${step.description}</p>
        </div>
      </div>
      <div class="result-summary">
        ${renderStatePill(getLabel("settlementPath", state.settlementPath), "✚")}
        ${renderInsurancePills()}
        ${renderStatePill(`已动用医保额度 ${formatCurrency(toMoneyNumber(state.usedAmount))}`, "¥")}
      </div>
      ${
        warnings.length
          ? `<div class="warning"><span class="warning-icon">!</span><span><div class="warning-title">警告</div>${warnings.join("<br>")}</span></div>`
          : ""
      }
      <div class="result-list">
        ${results.map(renderResultCard).join("")}
      </div>
      <div class="result-actions">
        <button class="secondary-btn js-reset" type="button">重新计算</button>
        <button class="primary-btn js-export" type="button">导出结果</button>
      </div>
    </section>
  `;
}

function renderResultCard(item) {
  return `
    <article class="result-card">
      <div class="result-icon">${item.icon}</div>
      <div>
        <p class="result-title">${item.resultTitle}</p>
        <p class="result-pay">医保预计支付：${formatCurrency(item.insurancePayment)}</p>
      </div>
      <div class="result-total">${formatCurrency(item.total)}</div>
    </article>
  `;
}

function bindEvents(step) {
  document.querySelector(".back-btn")?.addEventListener("click", goBack);
  document.querySelector(".js-next")?.addEventListener("click", goNext);
  document.querySelector(".js-reset")?.addEventListener("click", resetFlow);
  document.querySelector(".js-export")?.addEventListener("click", exportResult);

  if (step.type === "choice") {
    document.querySelectorAll(".option-card").forEach((button) => {
      button.addEventListener("click", () => {
        state[step.stateKey] = button.dataset.value;
        clearDependentState(step.key);
        render();
      });
    });
  }

  if (step.type === "amount") {
    document.querySelector("#usedAmount")?.addEventListener("input", (event) => {
      state.usedAmount = sanitizeAmount(event.target.value);
      event.target.value = state.usedAmount;
      document.querySelector(".js-next").disabled = !canContinue(step);
      updateQuickButtons();
    });

    document.querySelectorAll(".quick-btn").forEach((button) => {
      button.addEventListener("click", () => {
        state.usedAmount = button.dataset.amount;
        render();
      });
    });
  }
}

function goNext() {
  const step = STEPS[currentStep];
  if (!canContinue(step)) return;

  const nextStep = getNextStep();
  stepHistory.push(currentStep);
  currentStep = nextStep;
  render();
  scrollToTop();
}

function goBack() {
  const previousStep = stepHistory.pop();
  if (!previousStep) return;

  currentStep = previousStep;
  render();
  scrollToTop();
}

function resetFlow() {
  currentStep = "settlementPath";
  stepHistory = [];
  state = {
    settlementPath: null,
    insuranceType: null,
    employeeTier: null,
    employmentStatus: null,
    residentTier: null,
    ageGroup: null,
    studentTier: null,
    usedAmount: "",
  };
  render();
  scrollToTop();
}

function getNextStep() {
  if (currentStep === "settlementPath") return "insuranceType";

  if (currentStep === "insuranceType") {
    if (state.insuranceType === "employee") return "employeeTier";
    if (state.insuranceType === "resident") return "residentTier";
    if (state.insuranceType === "student") return "studentTier";
  }

  if (currentStep === "employeeTier") return "employmentStatus";
  if (currentStep === "residentTier") return "ageGroup";
  if (currentStep === "studentTier") return "usedAmount";
  if (currentStep === "employmentStatus") return "usedAmount";
  if (currentStep === "ageGroup") return "usedAmount";
  if (currentStep === "usedAmount") return "result";

  return "settlementPath";
}

function canContinue(step) {
  if (step.type === "amount") return state.usedAmount !== "" && Number(state.usedAmount) >= 0;
  if (step.type === "choice") return Boolean(state[step.stateKey]);
  return true;
}

function clearDependentState(stepKey) {
  if (stepKey === "insuranceType") {
    state.employeeTier = null;
    state.employmentStatus = null;
    state.residentTier = null;
    state.ageGroup = null;
    state.studentTier = null;
    state.usedAmount = "";
  }

  if (stepKey === "employeeTier") {
    state.employmentStatus = null;
    state.usedAmount = "";
  }

  if (stepKey === "residentTier") {
    state.ageGroup = null;
    state.usedAmount = "";
  }

  if (stepKey === "studentTier") {
    state.usedAmount = "";
  }
}

function updateQuickButtons() {
  document.querySelectorAll(".quick-btn").forEach((button) => {
    button.classList.toggle("is-selected", Number(state.usedAmount) === Number(button.dataset.amount));
  });
}

function renderStatePill(label, icon = "•") {
  return label ? `<span class="pill"><span class="pill-icon">${icon}</span>${label}</span>` : "";
}

function renderInsurancePills() {
  if (state.insuranceType === "employee") {
    return [
      getLabel("insuranceType", state.insuranceType),
      getLabel("employeeTier", state.employeeTier),
      getLabel("employmentStatus", state.employmentStatus),
    ]
      .map((label) => renderStatePill(label, "●"))
      .join("");
  }

  if (state.insuranceType === "resident") {
    return [getLabel("insuranceType", state.insuranceType), getLabel("residentTier", state.residentTier), getLabel("ageGroup", state.ageGroup)]
      .map((label) => renderStatePill(label, "●"))
      .join("");
  }

  return [getLabel("insuranceType", state.insuranceType), getLabel("studentTier", state.studentTier)]
    .map((label) => renderStatePill(label, "●"))
    .join("");
}

function getLabel(stepKey, value) {
  const step = STEPS[stepKey];
  return step?.options?.find((option) => option.value === value)?.label || "";
}

function sanitizeAmount(value) {
  if (value === "") return "";
  return String(Math.max(0, Math.floor(Number(value) || 0)));
}

function exportResult() {
  alert("导出功能后续实现。当前基础版本已完成结果页展示。");
}

function scrollToTop() {
  window.scrollTo(0, 0);
}

render();
