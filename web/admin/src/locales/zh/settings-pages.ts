// The words of each settings page: the titles of its cards and their ledes (adPg_* in admin_set.js).
export default {
  site: {
    brand: "品牌",
    brandLede: "用户在登录页、控制台和邮件里看到的样子",
    billing: "计费和展示",
    actions: "后台操作",
    actionsLede: "管理员在后台做的改动怎样留下理由，对整个平台生效",
    help: "帮助链接",
    helpLede: "控制台帮助菜单和网站页脚指向的地址",
    about: "关于",
    id: "站点编号",
    idDetail: "联系支持或接入运营 agent 时会用到",
    copyId: "复制站点编号",
  },
  signIn: {
    domain: "域名和通行密钥",
    providers: "第三方登录",
    providersLede: "用户可以用这些账号直接登录，第一次登录时自动建账号",
  },
  registration: {
    entry: "注册入口",
    bot: "防止批量注册",
    domains: "邮箱域名",
    domainsLede: "限制同一个域名的批量注册，或只允许指定域名的邮箱",
    codes: "注册码",
    codesLede: "仅限邀请时，注册要填一个有效的注册码",
  },
  sessions: {
    keep: "登录保持多久",
    attempts: "登录尝试限制",
    attemptsLede: "同一个来源尝试太多次就暂时拒绝",
  },
  limits: {
    account: "每个账户的默认上限",
    keys: "Key",
    workspaces: "工作区",
  },
  payments: {
    top: "充值",
  },
  mail: {
    service: "发信服务",
    serviceLede: "验证码、余额提醒、告警和订阅到期通知都从这里发",
  },
  gateway: {
    reserve: "额度预留",
    reserveLede: "请求还没结束时，先冻结一部分额度，防止余额被用穿",
    probes: "质量检测",
    probesLede: "定期用真实请求检查每个端点，确认模型没有被换、没有被降级",
    log: "使用记录",
  },
  agent: {
    approvals: "查看审批",
    execution: "执行上限",
    range: "调价范围",
    rangeLede: "agent 提出的售价变更必须落在这个范围里",
  },
};
