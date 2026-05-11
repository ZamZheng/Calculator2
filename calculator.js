/**
 * Resolve the matching insurance rule from data.js for the current user state.
 */
function getRule(state) {
  const pathRules = INSURANCE_RULES[state.settlementPath];
  if (!pathRules) return null;

  if (state.insuranceType === "employee") {
    const rule = pathRules.employee?.[state.employmentStatus] || null;
    return rule ? { ...rule, settlementPath: state.settlementPath, insuranceType: state.insuranceType } : null;
  }

  if (state.insuranceType === "resident") {
    const rule = pathRules.resident?.[state.residentTier]?.[state.ageGroup] || null;
    return rule ? { ...rule, settlementPath: state.settlementPath, insuranceType: state.insuranceType } : null;
  }

  if (state.insuranceType === "student") {
    const rule = pathRules.student?.[state.studentTier] || null;
    return rule ? { ...rule, settlementPath: state.settlementPath, insuranceType: state.insuranceType } : null;
  }

  return null;
}

/**
 * Calculate one treatment item and return both display fields and debug details.
 */
function calculateTreatment(item, state) {
  const rule = getRule(state);
  const pInfo = parseUsedAmount(state.usedAmount);
  const p = pInfo.value;
  const warnings = buildBaseWarnings(pInfo);
  const R = toMoneyNumber(item.R);
  const Z = toMoneyNumber(item.Z);

  if (!rule) {
    warnings.push("医保参数未完整选择，当前结果仅为原始费用占位。");
    return buildResult({
      item,
      R,
      Z,
      p,
      rule,
      T: 0,
      B: 0,
      warnings,
      formulaType: "missing-rule",
      basicPayDebug: null,
      extraPayDebug: null,
    });
  }

  let calculation;
  if (state.insuranceType === "employee") {
    calculation =
      state.settlementPath === "special"
        ? calculateEmployeeSpecialPay(R, p, rule)
        : calculateEmployeeInpatientPay(R, p, rule);
  } else {
    calculation = calculateResidentLikePay(R, p, rule, warnings);
  }

  if (p + R > rule.b3) {
    warnings.push("低报销率警告：本年度已动用额度叠加本次费用可能超过年度限额。");
  }

  return buildResult({
    item,
    R,
    Z,
    p,
    rule,
    T: calculation.T,
    B: calculation.B,
    warnings,
    formulaType: calculation.formulaType,
    basicPayDebug: calculation.basicPayDebug,
    extraPayDebug: calculation.extraPayDebug,
  });
}

/**
 * Calculate all treatment items configured in data.js.
 */
function calculateAllTreatments(state) {
  return TREATMENT_ITEMS.map((item) => calculateTreatment(item, state));
}

/**
 * Format amount as Chinese yuan text for UI display.
 */
function formatCurrency(amount) {
  return `¥ ${Math.round(toMoneyNumber(amount)).toLocaleString("zh-CN")}`;
}

/**
 * Employee inpatient: basic fund is capped by f2; large-amount aid is capped by b3.
 */
function calculateEmployeeInpatientPay(R, p, rule) {
  const deductible = p < rule.f2 ? rule.s : 0;
  const basicQuotaLeft = Math.max(rule.f2 - p, 0);
  const basicEligible = Math.max(Math.min(R, basicQuotaLeft) - deductible, 0);
  const T = basicEligible * rule.a;

  const aboveBasicAmount = Math.max(R - basicQuotaLeft, 0);
  const largeQuotaLeft = Math.max(rule.b3 - Math.max(p, rule.f2), 0);
  const largeEligible = Math.min(aboveBasicAmount, largeQuotaLeft);
  const largeRate = getLargePayRate(rule);
  const B = largeEligible * largeRate;

  return {
    T,
    B,
    formulaType: "employee-inpatient",
    basicPayDebug: {
      deductible,
      basicQuotaLeft,
      basicEligible,
      rate: rule.a,
      pay: T,
    },
    extraPayDebug: {
      aboveBasicAmount,
      largeQuotaLeft,
      largeEligible,
      rate: largeRate,
      pay: B,
    },
  };
}

/**
 * Employee special disease outpatient: first layer uses f1/a1, second layer uses f2/a2, then large-amount aid.
 */
function calculateEmployeeSpecialPay(R, p, rule) {
  const deductible = p < rule.f1 ? rule.s : 0;
  const afterDeductible = Math.max(R - deductible, 0);
  let remaining = afterDeductible;

  const firstQuotaLeft = Math.max(rule.f1 - p, 0);
  const firstEligible = Math.min(remaining, firstQuotaLeft);
  const firstPay = firstEligible * rule.a1;
  remaining -= firstEligible;

  const secondQuotaLeft = Math.max(rule.f2 - Math.max(p, rule.f1), 0);
  const secondEligible = Math.min(remaining, secondQuotaLeft);
  const secondPay = secondEligible * rule.a2;
  remaining -= secondEligible;

  const largeQuotaLeft = Math.max(rule.b3 - Math.max(p, rule.f2), 0);
  const largeEligible = Math.min(Math.max(remaining, 0), largeQuotaLeft);
  const largeRate = getLargePayRate(rule);
  const B = largeEligible * largeRate;

  return {
    T: firstPay + secondPay,
    B,
    formulaType: "employee-special",
    basicPayDebug: {
      deductible,
      afterDeductible,
      firstQuotaLeft,
      firstEligible,
      firstRate: rule.a1,
      firstPay,
      secondQuotaLeft,
      secondEligible,
      secondRate: rule.a2,
      secondPay,
      pay: firstPay + secondPay,
    },
    extraPayDebug: {
      largeQuotaLeft,
      largeEligible,
      rate: largeRate,
      pay: B,
    },
  };
}

/**
 * Resident and student: basic fund uses f2/a; serious illness is an approximation based on p.
 */
function calculateResidentLikePay(R, p, rule, warnings) {
  const seriousIllnessThreshold = POLICY_CONSTANTS.seriousIllnessThreshold;
  const deductible = p < rule.f2 ? rule.s : 0;
  const basicQuotaLeft = Math.max(rule.f2 - p, 0);
  const basicEligible = Math.max(Math.min(R, basicQuotaLeft) - deductible, 0);
  const T = basicEligible * rule.a;

  const seriousIllnessBase = p * (1 - rule.a) / rule.a;
  const seriousEligible = Math.max(seriousIllnessBase - seriousIllnessThreshold, 0);
  const B = seriousEligible * rule.b;

  warnings.push("居民大病保险基于已动用医保额度近似估算，实际以医保系统结算为准。");

  return {
    T,
    B,
    formulaType: "resident-or-student",
    basicPayDebug: {
      deductible,
      basicQuotaLeft,
      basicEligible,
      rate: rule.a,
      pay: T,
    },
    extraPayDebug: {
      seriousIllnessBase,
      seriousIllnessThreshold,
      seriousEligible,
      rate: rule.b,
      pay: B,
      approximation: "p * (1 - a) / a",
    },
  };
}

/**
 * Convert raw calculation numbers into the output shape used by the UI and by audits.
 */
function buildResult({ item, R, Z, p, rule, T, B, warnings, formulaType, basicPayDebug, extraPayDebug }) {
  const basicFundPay = roundMoney(T);
  const extraFundPay = roundMoney(B);
  const insurancePay = roundMoney(basicFundPay + extraFundPay);
  const totalSelfPay = Math.max(roundMoney(R + Z - insurancePay), 0);

  return {
    ...item,
    itemName: item.name,
    totalSelfPay,
    insurancePay,
    warnings: uniqueWarnings(warnings),
    debug: {
      formulaType,
      p,
      R,
      Z,
      rule,
      basicFundPay,
      extraFundPay,
      insurancePay,
      totalSelfPay,
      basicPayDebug,
      extraPayDebug,
      raw: {
        T,
        B,
      },
    },
    insurancePayment: insurancePay,
    total: totalSelfPay,
    T: basicFundPay,
    B: extraFundPay,
  };
}

/**
 * Normalize user-entered used amount while preserving whether it was unknown.
 */
function parseUsedAmount(value) {
  const number = Number(value);
  const isUnknown = value === "" || value === null || value === undefined || !Number.isFinite(number);
  return {
    value: isUnknown ? 0 : Math.max(number, 0),
    isUnknown,
  };
}

/**
 * Shared warnings that do not depend on the selected treatment item.
 */
function buildBaseWarnings(pInfo) {
  return pInfo.isUnknown || pInfo.value === 0 ? ["未核验年度医保已支付/合规自付累计，结果仅供参考。"] : [];
}

/**
 * Use the large-amount reimbursement rate available in data.js.
 */
function getLargePayRate(rule) {
  if (typeof rule.b0 === "number") return rule.b0;
  if (typeof rule.b === "number") return rule.b;
  return 0;
}

/**
 * Keep warning output readable and deterministic.
 */
function uniqueWarnings(warnings) {
  return Array.from(new Set(warnings.filter(Boolean)));
}

/**
 * Round a money amount to cents.
 */
function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

/**
 * Convert possibly empty input into a safe non-negative number.
 */
function toMoneyNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : 0;
}

const getInsuranceRules = getRule;
