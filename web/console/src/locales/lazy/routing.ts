import { en as failoverEn, zh as failoverZh } from "../routing-failover";
import { en, zh } from "../routing-presets";
import { registerMessages } from "./register";

registerMessages(
  { routingPresets: zh, routingFailover: failoverZh },
  { routingPresets: en, routingFailover: failoverEn },
);
