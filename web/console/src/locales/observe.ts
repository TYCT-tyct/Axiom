// The observability page's messages. The destination cards' text comes from the board's region; these are what the
// connect dialog adds.
import type { Messages } from "@axiom/ui";

export const zh = {
  pending: "待定",
  pendingNote: "转发还没有接上，现在连不了，也不会收下任何密钥。",
  connect: "连接 {{name}}",
  connectButton: "连接",
  close: "关闭",
  host: "地址",
  publicKey: "Public Key",
  secretKey: "Secret Key",
  site: "站点",
  apiKey: "API Key",
  project: "项目",
  url: "地址",
  bucket: "Bucket",
  region: "Region",
  accessKey: "Access Key",
  webhookUrl: "Webhook 地址",
  what: "发什么",
  whatAll: "失败和超额",
  whatOver: "只发超额",
};

export const en: Messages<typeof zh> = {
  pending: "Coming soon",
  pendingNote: "Forwarding is not connected yet: nothing can be connected now, and no key is accepted.",
  connect: "Connect {{name}}",
  connectButton: "Connect",
  close: "Close",
  host: "Address",
  publicKey: "Public Key",
  secretKey: "Secret Key",
  site: "Site",
  apiKey: "API Key",
  project: "Project",
  url: "Address",
  bucket: "Bucket",
  region: "Region",
  accessKey: "Access Key",
  webhookUrl: "Webhook address",
  what: "What to send",
  whatAll: "Failures and overage",
  whatOver: "Overage only",
};
