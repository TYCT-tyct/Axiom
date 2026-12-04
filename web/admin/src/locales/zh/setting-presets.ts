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
      // login.go: ipLimit, emailLimit, userLimit (token buckets: one attempt takes a token, the bucket refills one per window / size; a success gives back only its own)
      sum: "同一个 IP 一次最多试 {{burst}} 次，之后每分钟补回 {{perMinute}} 次；同一个邮箱最多记 {{emailFail}} 次密码错误，15 分钟补满；同一个用户最多记 {{codeFail}} 次验证码错误，1 小时补满。",
    },
    registrationBot: {
      // register.go: registrationStarted (proofWorked), domainLimit (a bucket of burst, refilled perHour an hour; a success does not give it back)
      sum: "{{proof}}；同一个邮箱域名一次最多注册 {{burst}} 个，之后每小时补回 {{perHour}} 个。",
    },
    accountLimits: {
      sum: "每个账户最多 {{maxKeys}} 个 Key，每小时最多新建 {{perHour}} 个；每个团队最多 {{maxWorkspaces}} 个工作区。",
    },
    gatewayHold: {
      // billing/quote.go: Segments.Allowance (overshoot x the fastest output speed, in tokens); gateway/meter.go: attempt.extend asks for the next segment as output is used
      sum: "没有写输出上限的请求按段预留：每段冻结 {{tokens}} token 的额度，另加 {{overshoot}} 秒按该模型最快输出速度折算的余量，用完一段再追加下一段。",
    },
    gatewayProbe: {
      // quality/breaker.go: Monitor.delay (the first recovery probe waits probe_base, then doubles); quality/verify_loop.go (the fingerprint check: verify_every, verify_retry, verify_max_age)
      sum: "恢复探测每小时最多 {{budget}} 次、同时 {{concurrency}} 个，出问题的端点第一次隔 {{base}} 秒再探，之后越隔越久；指纹检查{{every}}一次，没通过的 {{retry}}后再查，结果 {{maxAge}} 小时后过期。",
    },
    spendDetection: {
      // observability/spend.go: spendAnomalyFor (the floor and the ratio, only for an account with calls in the baseline), addNewValues (a region or model with none in the baseline)
      sum: "只看之前 {{baseline}} 小时里有过调用的账户：最近 {{window}}的花费不少于 {{floor}}，并且至少是之前同样长时间平均花费的 {{ratio}} 倍，就发告警；新地区调用满 {{region}} 次、新模型调用满 {{model}} 次，也会提醒。",
    },
    agentExecution: {
      // accounts/agent_limits.go: Service.spendAgent (a window of grants kept per credential, on each node)
      sum: "每份运营 agent 凭证在每个节点上：每分钟最多 {{requests}} 次请求、{{moneyMinute}} 次资金操作；每小时最多 {{moneyHour}} 次资金操作、{{alerts}} 条告警。",
    },
    agentEnvelope: {
      // operations/prices.go: ProposePrice, ProposePrices (within the envelope a price change is approved; outside it the owner is asked)
      sum: "agent 的调价落在这个范围内就直接生效：毛利率不低于 {{margin}}%，一个模型一个 UTC 日涨跌合计不超过 {{change}}%，一个 UTC 日最多改 {{changes}} 次价、动 {{models}} 个模型；超出的交负责人批准。",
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
      "site_oauth_provider.set": "设置第三方登录",
      "site_oauth_provider.delete": "移除第三方登录",
      "site_logo.update": "修改站点 logo",
      "registration_code.create": "生成注册码",
      "registration_code.revoke": "作废注册码",
      "merchant.create": "添加支付商户",
      "merchant.update": "修改支付商户",
      "merchant.disable": "停用支付商户",
      "alert_channel.rotate_secret": "更换告警渠道的签名密钥",
      "operations_credential.create": "创建运营凭证",
      "operations_credential.rotate": "轮换运营凭证",
      "operations_credential.revoke": "撤销运营凭证",
      "operations_agent.stop": "停止运营 agent",
      "cap_policy.set": "设置上限策略",
      "cap_counters.repair": "修复上限计数",
    },
    actor: { user: "人", operations_agent: "运营 agent", system: "系统任务", management_key: "管理密钥" },
  },
};
