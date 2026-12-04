// The words of a settings group's levels (adPre in admin_set2.js) and of the side column of a settings page. A sentence
// reads the group's current values back; its second sentence in the design, what they would have done to recent traffic,
// needs a number the backend does not give, so it is not here.
export default {
  presets: {
    level: { loose: "宽松", recommended: "推荐", strict: "严格", custom: "自定义" },
    adjust: "逐项调整",
    expand: "展开",
    collapse: "收起",
    changed_one: "改了 {{count}} 项，还没提交",
    changed_other: "改了 {{count}} 项，还没提交",
    differs_one: "{{count}} 项和推荐不一样",
    differs_other: "{{count}} 项和推荐不一样",
    items_one: "{{count}} 项",
    items_other: "{{count}} 项",
    recommended: "推荐 {{value}}",
    useRecommended: "用推荐值",
    incomplete: "有一项填得不对，改好后这里会跟着更新。",
    hourly: "每小时",
    every: "每 {{duration}}",
    proofOn: "注册前浏览器要先算一道 {{bits}} 位的题，每多 1 位，计算量翻一倍",
    proofOff: "注册时不做人机验证",
    sessionKeep: {
      sum: "控制台 {{consoleIdle}} 天不用就退出，最长保持 {{consoleMax}} 天；管理后台 {{adminIdle}} 分钟不操作就退出，最长 {{adminMax}} 小时。",
    },
    sessionTry: {
      sum: "同一个 IP 每分钟最多试 {{perMinute}} 次登录，短时间内最多 {{burst}} 次；同一个邮箱连续输错 {{emailFail}} 次密码，或者同一个用户连续输错 {{codeFail}} 次验证码，会被暂时拦下。",
    },
    registrationBot: {
      sum: "{{proof}}；同一个邮箱域名一小时最多注册 {{perHour}} 个，短时间内最多 {{burst}} 个。",
    },
    accountLimits: {
      sum: "每个账户最多 {{maxKeys}} 个 Key，每小时最多新建 {{perHour}} 个；每个团队最多 {{maxWorkspaces}} 个工作区。",
    },
    gatewayHold: {
      sum: "没有写输出上限的请求，开始时先冻结 {{tokens}} token 的额度；输出超过这个数以后，最多再放行 {{overshoot}} 秒。",
    },
    gatewayProbe: {
      sum: "每个端点{{every}}复查一次，没通过的 {{retry}}后再测；每小时最多测 {{budget}} 次，同时测 {{concurrency}} 个，单次最多等 {{base}} 秒；结果 {{maxAge}} 小时后过期。",
    },
    spendDetection: {
      sum: "花费超过 {{floor}} 的账户，最近 {{window}}的花费比之前 {{baseline}} 小时的平均高出 {{ratio}} 倍，就发告警；从新地区调用满 {{region}} 次、调用新模型满 {{model}} 次，也会提醒。",
    },
    agentExecution: {
      sum: "运营 agent 每分钟最多发 {{requests}} 次请求、做 {{moneyMinute}} 次资金操作；每小时最多 {{moneyHour}} 次资金操作、{{alerts}} 条告警。",
    },
    agentEnvelope: {
      sum: "调价后毛利率不能低于 {{margin}}%，一个模型一天最多变动 {{change}}%；一天最多改 {{changes}} 次价、动 {{models}} 个模型。",
    },
  },
  rail: {
    label: "这一页的设置",
    page: "这一页",
    pending: "还没提交",
    none: "没有",
    recent: "最近的修改",
    allChanges: "全部操作日志",
    changedCount_one: "改了 {{count}} 项",
    changedCount_other: "改了 {{count}} 项",
    items_one: "{{count}} 项",
    items_other: "{{count}} 项",
    noRecent: "{{days}} 天内没有人改过",
    failed: "最近的修改没有读到：{{message}}",
    forbidden: "你没有查看操作日志的权限",
    unknownEvent: "其他修改",
    // The actions the settings pages write, by the audit log's own name (kept whole as the key, as in audit-events.ts).
    // The audit log's full list is the audit page's; these few are here so a settings page does not load all of it.
    events: {
      "site_system.update": "修改站点信息",
      "site_brand.update": "修改站点品牌",
      "site_settings.update": "修改站点设置",
      "admin_settings.update": "修改后台操作设置",
      "site_sign_in.update": "修改登录方式",
      "site_registration.update": "修改注册设置",
      "site_login_limits.update": "修改登录保护",
      "site_key_limits.update": "修改站点的 Key 上限",
      "site_workspace_limit.update": "修改站点的工作区上限",
      "payment_settings.update": "修改充值设置",
      "billing.top_up_buffer.update": "修改充值缓冲",
      "smtp_config.update": "修改邮件设置",
      "segment_settings.update": "修改分段设置",
      "probe_settings.update": "修改质量检测设置",
      "retention.update": "修改记录保留天数",
      "alert_configuration.update": "修改告警规则",
      "agent_limits.set": "设置运营 agent 的上限",
      "price_envelope.set": "设置价格包络",
    },
    actor: { user: "人", operations_agent: "运营 agent", system: "系统任务", management_key: "管理密钥" },
  },
};
