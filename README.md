# 重庆治疗医保预估自付计算器

这是一个纯 HTML + CSS + JavaScript 的移动端优先医保预估自付计算器，用于根据结算路径、医保类型、身份档次和年度已动用医保额度估算五类放疗方案的患者自付金额。

## 文件说明

- `index.html`：页面入口，只保留根节点和必要脚本引用。
- `style.css`：移动端优先页面样式，桌面端居中显示。
- `data.js`：页面步骤配置 `STEPS`、医保参数 `INSURANCE_RULES`、治疗项目费用 `TREATMENT_ITEMS`。
- `calculator.js`：医保费用计算函数，输出自付、医保支付、警告和调试变量。
- `script.js`：步骤状态、继续/返回按钮、分支跳转和结果页渲染。

## 如何运行

直接用浏览器打开 `index.html` 即可运行，不需要安装依赖，也不需要启动开发服务器。

在 Windows 中可双击：

```text
C:\Users\zanza\Desktop\VSCODE\index.html
```

## 计算输出

`calculateAllTreatments(state)` 会基于 `data.js` 中的 `TREATMENT_ITEMS` 返回 5 个治疗项目。每个项目包含：

- `itemName`：治疗项目名称。
- `totalSelfPay`：患者预计自付金额。
- `insurancePay`：医保预计支付金额。
- `warnings`：该项目对应的提示和风险警告。
- `debug`：中间变量，包括 `p`、`R`、`Z`、匹配到的医保规则、基本医保支付、大病/大额支付和公式分支。

为兼容当前页面展示，结果中也保留 `total`、`insurancePayment`、`T`、`B` 等字段。

## 计算逻辑

所有治疗项目费用均从 `data.js` 的 `TREATMENT_ITEMS` 读取：

- `R`：医保结算内费用。
- `Z`：医保结算外自费费用。

所有医保参数均从 `data.js` 的 `INSURANCE_RULES` 读取，包括 `a`、`a1`、`a2`、`s`、`f1`、`f2`、`b`、`b0`、`b3`。大病起付近似判断线从 `POLICY_CONSTANTS.seriousIllnessThreshold` 读取。

通用结果公式：

```text
insurancePay = T + B
totalSelfPay = R + Z - insurancePay
```

其中：

- `T`：基本医保 / 统筹账户预计支付。
- `B`：大病保险 / 大额互助预计支付。
- 起付线 `s` 只在计算 `T` 的可报销金额时扣减一次，不在最终自付中重复相加。

### 职工医保住院

- `f2` 以内部分按 `a` 计算统筹支付。
- 超过 `f2` 的部分按 `b0` 或 `b` 计算大额支付。
- 大额支付受 `b3` 年度上限影响。

### 职工医保门特

- `f1` 以内部分按 `a1` 计算。
- `f1` 到 `f2` 部分按 `a2` 计算。
- 超过 `f2` 的部分按 `b0` 或 `b` 计算大额支付。
- 大额支付受 `b3` 年度上限影响。

### 居民医保 / 大学生医保

- `f2` 以内部分按 `a` 计算基本医保支付。
- 大病保险暂按流程图中的近似逻辑估算：

```text
seriousIllnessBase = p * (1 - a) / a
B = max(seriousIllnessBase - 19856, 0) * b
```

居民医保和大学生医保结果会加入警告：

```text
居民大病保险基于已动用医保额度近似估算，实际以医保系统结算为准。
```

如果 `p` 为 0 或未知，会加入警告：

```text
未核验年度医保已支付/合规自付累计，结果仅供参考。
```

如果 `p + R > b3`，会加入低报销率警告。

## 限制和待核对

- 职工医保一档 / 二档是否影响参数。
- 职工分支的大额支付当前优先使用 `b0`，如无 `b0` 则使用 `b`。
- 居民 / 大学生大病保险仍是基于 `p * (1 - a) / a` 的近似估算。
- `19856` 目前作为居民 / 大学生大病起付近似判断线保存在 `data.js` 的 `POLICY_CONSTANTS.seriousIllnessThreshold`。
- 结果仅用于预估，最终金额以医保系统实时结算为准。
