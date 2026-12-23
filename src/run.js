// Runs another program with a list of arguments, never through a shell.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";

// How many programs are running. A board that restarts would leave them behind.
export let running = 0;

// Resolves to { code, stdout, stderr }. It never rejects: `missing` is true when the program isn't installed.
export function run(command, args, { cwd, timeout = 30000, input, env: more } = {}) {
  return new Promise((resolve) => {
    const env = { ...process.env, GH_PROMPT_DISABLED: "1", GIT_OPTIONAL_LOCKS: "0", NO_COLOR: "1", ...more };
    running++;
    const child = execFile(command, args, { cwd, timeout, env, maxBuffer: 1 << 28 }, (error, stdout, stderr) => {
      running--;
      if (!error) return resolve({ code: 0, stdout, stderr });
      if (error.code === "ENOENT") {
        const gone = cwd && !existsSync(cwd);
        return resolve({ code: 127, stdout: "", stderr: gone ? "The project's folder is gone." : "", missing: !gone });
      }
      resolve({ code: Number.isInteger(error.code) ? error.code : 1, stdout, stderr: error.killed ? `${command} took too long to answer.` : stderr });
    });
    child.stdin?.on("error", () => {}); // it can end before it has read its input
    child.stdin?.end(input);
  });
}
