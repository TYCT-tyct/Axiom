import { en as boardEn, zh as boardZh } from "../calls";
import { en, zh } from "../calls-list";
import { registerMessages } from "./register";

registerMessages({ callsBoard: boardZh, calls: zh }, { callsBoard: boardEn, calls: en });
