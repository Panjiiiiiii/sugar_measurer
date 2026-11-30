// The receipt is formatted in the operator's browser, which runs in WIB.
// Pin the zone so date assertions are stable on any machine or CI.
process.env.TZ = "Asia/Jakarta";
