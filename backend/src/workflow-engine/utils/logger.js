// Tiny structured logger for SERVER logs. (Per-execution logs are stored separately.)
// Set LOG_LEVEL=debug|info|warn|error|silent. Tests run silent automatically.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

const threshold = () => {
  const name = process.env.LOG_LEVEL || (process.env.NODE_ENV === "test" ? "silent" : "info");
  return LEVELS[name] ?? LEVELS.info;
};

const write = (level, message, meta) => {
  if (LEVELS[level] < threshold()) return;
  const line = `${new Date().toISOString()} [${level.toUpperCase()}] ${message}`;
  const out = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
  meta === undefined ? out(line) : out(line, meta);
};

module.exports = {
  debug: (m, meta) => write("debug", m, meta),
  info: (m, meta) => write("info", m, meta),
  warn: (m, meta) => write("warn", m, meta),
  error: (m, meta) => write("error", m, meta),
};
