import { en, zh } from "../request-presets";
import { registerMessages } from "./register";

registerMessages({ requestPresets: { copy: zh } }, { requestPresets: { copy: en } });
