import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { AdminState } from "./admin-data.ts";
import { pad, type Schemas, uuid } from "./admin-fixtures.ts";
import { opsControlOf } from "./admin-ops-control-api.ts";
import { policy } from "./admin-policies-api.ts";
import { routingOf } from "./admin-routing.ts";
import { siteExtrasOf } from "./admin-site-api.ts";
import { at, type BoardData, money } from "./design-admin-data.ts";
import { accountId } from "./mock-auth.ts";

// The settings pages' adapters (design-admin-data.ts): the board's saved settings (AD.set) and its merchants, put in the
// mocked API's shape, so a settings scene's rows hold the values the board draws and its fields are compared whole.

type Saved = {
  signin: { domain: string; passkeys: boolean; providers: { id: string; on: boolean; cid: string }[] };
  reg: {
    mode: number;
    human: boolean;
    bits: number;
    burst: number;
    perHour: number;
    allow: string[];
    deny: string[];
  };
  pay: { open: boolean; min: number; max: number; buffer: number };
  mail: { on: boolean; host: string; port: number; user: string; from: string; pass: boolean };
  search: {
    engines: {
      id: string;
      n: string;
      kind: "searxng" | "firecrawl";
      url: string;
      on: boolean;
      def: boolean;
      cost: string;
      extra: string;
      markup: string;
    }[];
  };
  parser: { url: string; key: boolean };
};
type BoardMerchant = {
  id: string;
  n: string;
  kind: string;
  cur: string;
  methods: string[];
  on: boolean;
  refund: boolean;
  userRefund: boolean;
  ttl: number;
};

const saved = (ad: BoardData) => ad.set as unknown as Saved;

// yuan is a whole or decimal amount of the board's ¥ in the contract's nano-units.
const yuan = (value: number): Schemas["Money"] => {
  const [whole = "0", fraction = ""] = String(value).split(".");
  return { amount: `${whole}${fraction.padEnd(9, "0")}`, currency: "CNY" };
};

export function boardMail(state: AdminState, ad: BoardData) {
  const { mail } = saved(ad);
  state.mail = {
    enabled: mail.on,
    host: mail.host,
    port: mail.port,
    username: mail.user,
    from: mail.from,
    has_password: mail.pass,
    restart_required: false,
    source: "database",
  };
}

// The board's third provider is 微信, which the product does not offer (OAuthProvider in api/admin.yaml): the product's
// third, LinuxDO, stands in its place, as unset as the board's.
export function boardSignIn(state: AdminState, ad: BoardData) {
  const { signin } = saved(ad);
  const providers = ["github", "google", "linuxdo"] as const;
  state.signIn = {
    login_domain: signin.domain,
    passkeys: signin.passkeys,
    providers: providers.map((provider, i) => {
      const board = signin.providers[i];
      return board?.on ? { provider, client_id: board.cid, configured: true } : { provider, configured: false };
    }),
  };
}

export function boardPayments(state: AdminState, ad: BoardData) {
  const { pay } = saved(ad);
  const account = state.accounts.get(accountId(state.account));
  if (account) account.balance.balance.currency = "CNY";
  state.paymentSettings = {
    open: pay.open,
    credits_min: yuan(pay.min),
    credits_max: yuan(pay.max),
    top_up_buffer_ppm: Math.round(pay.buffer * 10_000),
  };
  const kinds: Record<string, string> = { 易支付: "easypay", Stripe: "stripe", 支付宝直连: "alipay" };
  const base = state.merchants[0] as Schemas["Merchant"];
  state.merchants = (ad.merchants as unknown as BoardMerchant[]).map((merchant, i) => ({
    ...base,
    id: `${base.id?.slice(0, -1)}${i + 1}` as Schemas["MerchantId"],
    name: merchant.n,
    kind: kinds[merchant.kind] ?? merchant.kind,
    currency: merchant.cur,
    enabled: merchant.on,
    refund_enabled: merchant.refund,
    user_refund: merchant.userRefund,
    ttl_seconds: merchant.ttl,
    sort: i,
    // The board names the methods as a user sees them; the site's method codes are its own words.
    methods: merchant.methods.map((method) => ({ method, upstream: method, enabled: true })),
  }));
}

export function boardRegistration(state: AdminState, ad: BoardData) {
  const { reg } = saved(ad);
  state.registration = {
    mode: (["closed", "invite", "open"] as const)[reg.mode] ?? "invite",
    human_check: reg.human,
    human_check_bits: reg.bits,
    domain_burst: reg.burst,
    domain_per_hour: reg.perHour,
    domain_allow: reg.allow,
    domain_deny: reg.deny,
  };
}

// The board's engines have names a request's plugin could not name (SearchEngine.name is lowercase ASCII), which the
// scene's ruling names; their costs and markup are the board's (向用户收 1.2 倍 is a markup of 0.2).
export function boardSearch(state: AdminState, ad: BoardData) {
  state.search = {
    source: "database",
    engines: saved(ad).search.engines.map((engine, i) => ({
      id: `00000000-0000-4000-8000-00000000000${i + 1}`,
      name: engine.n,
      kind: engine.kind,
      url: engine.url,
      has_key: false,
      enabled: engine.on,
      default: engine.def,
      cost_per_search: engine.cost,
      cost_per_extra_result: engine.extra,
      markup: (Number(engine.markup) - 1).toFixed(1),
      price_per_search: "0",
      price_per_extra_result: "0",
      price_version: 1,
    })),
  };
}

export function boardParser(state: AdminState, ad: BoardData) {
  const { parser } = saved(ad);
  state.fileParser = { url: parser.url, has_key: parser.key, source: "database" };
}

type BoardLegal = { kind: string; loc: string; ver: string };

// The board's documents are each published once, on the day its 当前版本 names; the product numbers versions from 1.
export function boardLegal(state: AdminState, ad: BoardData) {
  policy(state).documents = (ad.legal as unknown as BoardLegal[]).map((document) => ({
    kind: document.kind === "隐私政策" ? "privacy" : "terms",
    locale: document.loc === "English" ? "en" : "zh",
    version: 1,
    body: "## 条款\n\n正文。",
    published_at: new Date(`${document.ver}T10:00:00+08:00`).toISOString(),
  }));
}

type BoardCredential = { n: string; scope: string; exp: string; last: string; st: string };

// The board's agent page (运营 agent): its credentials' names, scopes, expiry and last use, its execution limits as the
// recommended level (each limit's *_max is the recommendation, docs/frontend.md「后台系统」) and its price envelope. What a
// credential may do stays the mocked API's permission codes: the board names them in words.
export function boardAgent(state: AdminState, ad: BoardData) {
  const store = opsControlOf(state);
  const [first] = store.credentials;
  if (!first) throw new Error("the mocked operations store has no credential to start from");
  const { sites: _, previous_token_until: __, revoked_at: ___, ...base } = first;
  store.credentials = (ad.creds as unknown as BoardCredential[]).map((credential, i) => ({
    ...base,
    id: `${first.id.slice(0, -1)}${i + 1}`,
    name: credential.n,
    platform: credential.scope === "平台",
    ...(credential.scope === "平台" ? {} : { sites: [state.siteId] }),
    expires_at: new Date(`${credential.exp}T00:00:00+08:00`).toISOString(),
    last_used_at: at(credential.last),
  }));
  const agent = (ad.set as unknown as { agent: { rpm: number; mwm: number; mwh: number; aph: number } }).agent;
  store.agentLimits = {
    ...store.agentLimits,
    requests_per_minute: agent.rpm,
    requests_per_minute_max: agent.rpm,
    money_writes_per_minute: agent.mwm,
    money_writes_per_minute_max: agent.mwm,
    money_writes_per_hour: agent.mwh,
    money_writes_per_hour_max: agent.mwh,
    alerts_per_hour: agent.aph,
    alerts_per_hour_max: agent.aph,
  };
  const env = (ad.set as unknown as { env: { margin: number; change: number; changes: number; models: number } }).env;
  store.envelopes = store.envelopes.map((envelope) => ({
    ...envelope,
    limits: {
      min_margin_bps: env.margin * 100,
      model_daily_change_bps: env.change * 100,
      daily_changes: env.changes,
      daily_models: env.models,
    },
  }));
}

type BoardRule = { n: string; sev: string; to: string[] };
type BoardChannel = { n: string; kind: string; to: string };

// The board's alert rules, channels and spend detection (告警规则). A rule's kind is the API's own code; the board's name
// stands in for it, and its condition, which no field holds, is the scene's ruling.
export function boardAlerts(state: AdminState, ad: BoardData) {
  const config = policy(state).config;
  config.rules = (ad.alertRules as unknown as BoardRule[]).map((rule, i) => ({
    id: `rule-${i + 1}`,
    kind: rule.n,
    minimum_severity: rule.sev === "bad" ? "critical" : "warning",
    threshold: 1,
    duration_seconds: 0,
    channel: rule.to[0] ?? "",
    quiet_start: 0,
    quiet_end: 0,
    repeat_seconds: 0,
  }));
  config.channels = (ad.channels as unknown as BoardChannel[]).map((channel) =>
    channel.kind === "邮件" ? { id: channel.n, email: channel.to } : { id: channel.n, webhook_url: channel.to },
  );
  const spend = (
    ad.set as unknown as {
      spend: {
        on: boolean;
        notify: boolean;
        window: number;
        baseline: number;
        min: number;
        ratio: number;
        region: number;
        model: number;
      };
    }
  ).spend;
  config.spend_detection = {
    enabled: spend.on,
    notify_users: spend.notify,
    window_seconds: spend.window * 60,
    baseline_seconds: spend.baseline * 3600,
    min_spend_nano: spend.min * 1_000_000_000,
    spend_ratio: spend.ratio,
    min_new_region_calls: spend.region,
    min_new_model_calls: spend.model,
  };
}

// The board's preset limits (数量上限): how many presets each layer may hold, and the versions each keeps. The platform's
// default preset is the board's 均衡, by the name of the mocked preset it is, and the site has none of its own.
export function boardRouting(state: AdminState, ad: BoardData) {
  const route = (ad.set as unknown as { route: Record<string, number | string> }).route;
  const routing = routingOf(state);
  const held = routing.defaults.get("platform");
  const preset = routing.presets.find((entry) => entry.id === held?.preset_id);
  if (preset) preset.name = String(route.def);
  // The board's site follows the platform's default (route.siteDef is empty).
  if (!route.siteDef) routing.defaults.delete(state.siteId);
  routing.limits = {
    ...routing.limits,
    limits: {
      platform: { active: Number(route.maxPlat) },
      site: { active: Number(route.maxSite) },
      account: { active: Number(route.maxAcct) },
      workspace: { active: Number(route.maxWs) },
      kept_versions: Number(route.kept),
    },
  };
}

// The board's account limits (Key 与工作区): keys an account holds and makes an hour, and a team's workspaces. Its 新账户
// 第一天最多新建 has no field (KeyLimits, api/admin.yaml), which the scene's ruling names.
export function boardLimits(state: AdminState, ad: BoardData) {
  const { limits } = ad.set as unknown as { limits: { maxKeys: number; perHour: number; maxWs: number } };
  state.keyLimits = {
    limits: { max_keys: limits.maxKeys, creations_per_hour: limits.perHour },
    effective: { max_keys: limits.maxKeys, creations_per_hour: limits.perHour },
  };
  siteExtrasOf(state).workspaceLimit = { max_workspaces: limits.maxWs, effective: limits.maxWs };
}

export function boardSite(state: AdminState, ad: BoardData) {
  const logo = readFileSync(new URL("../packages/ui/src/favicon.svg", import.meta.url));
  state.logo = {
    logo: {
      content_type: "image/svg+xml",
      hash: createHash("sha256").update(logo).digest("hex"),
      size: logo.length,
      width: 20,
      height: 20,
      data_url: `data:image/svg+xml;base64,${logo.toString("base64")}`,
    },
  };
  const site = ad.site as { name: string; color: string };
  state.brandName = site.name;
  siteExtrasOf(state).brand = { brand_color: site.color };
}

export function boardMe(state: AdminState, ad: BoardData) {
  state.user.email = (ad.me as { e: string }).e;
  state.totpEnabled = true;
  state.mfaEnabled = true;
}

type BoardAnnouncement = { id: string; title: string; body: string; from: string; to: string; st: string };
export function boardAnnouncements(state: AdminState, ad: BoardData) {
  const rows = policy(state).announcements;
  rows.clear();
  for (const row of ad.ann as unknown as BoardAnnouncement[]) {
    const id = `ann_${pad(Number(row.id.slice(2)))}` as Schemas["AnnouncementId"];
    rows.set(id, {
      id,
      site_id: state.siteId,
      title: row.title,
      body: row.body,
      starts_at: at(row.from),
      ends_at: at(row.to),
      state: row.st === "定时" ? "scheduled" : row.st === "展示中" ? "showing" : "withdrawn",
    });
  }
}

type CashRow = { id: string; order: string; amt: string; dir: string; at: string };
export function boardCash(state: AdminState, ad: BoardData) {
  state.cashMovements = (ad.cash as unknown as CashRow[]).map((row) => ({
    id: uuid(42, Number(row.id.slice(1))),
    order_id: `ord_${pad(Number(row.order.slice(1)))}` as Schemas["OrderId"],
    amount: money(row.amt),
    kind: row.dir === "收款" ? "credit" : "refund",
    at: at(row.at),
  }));
}

export function boardGateway(state: AdminState, ad: BoardData) {
  const { gateway } = ad.set as unknown as {
    gateway: Record<
      "outTokens" | "overshoot" | "budget" | "conc" | "every" | "maxAge" | "retry" | "base" | "hot",
      number
    >;
  };
  siteExtrasOf(state).segments.settings = { output_tokens: gateway.outTokens, overshoot_seconds: gateway.overshoot };
  siteExtrasOf(state).probes.settings = {
    hourly_budget: gateway.budget,
    concurrency: gateway.conc,
    verify_every_seconds: gateway.every * 60,
    verify_max_age_seconds: gateway.maxAge * 3600,
    verify_retry_seconds: gateway.retry * 60,
    probe_base_seconds: gateway.base,
  };
  policy(state).retention = { hot_days: gateway.hot };
}
