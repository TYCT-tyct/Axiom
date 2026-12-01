import { en as deactivationEn, zh as deactivationZh } from "../deactivation";
import { en, zh } from "../settings";
import { registerMessages } from "./register";

registerMessages({ settings: zh, deactivation: deactivationZh }, { settings: en, deactivation: deactivationEn });
