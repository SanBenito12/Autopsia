// Loaded only by the benchmark child. Do not change the CLI's JSON or stdout.
const fs = require('node:fs');
const write = fs.writeFileSync;
fs.writeFileSync = function (file, ...args) {
  const result = write.call(this, file, ...args);
  if (file === process.env.SCAN_OUTPUT) {
    process.send({ peakKiB: process.resourceUsage().maxRSS, rssKiB: Math.round(process.memoryUsage.rss() / 1024) });
  }
  return result;
};
