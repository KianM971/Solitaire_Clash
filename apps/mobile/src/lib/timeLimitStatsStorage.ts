import { phoneStorage } from "./settingsStorage";
import { createTimeLimitStats } from "./timeLimitStats";

export const timeLimitStats = createTimeLimitStats(phoneStorage);
