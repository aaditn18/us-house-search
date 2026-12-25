#!/usr/bin/env node
// Entry point for every Claude Code hook in this repo: `node run.mjs <event>`.
// I/O lives here; the rules live in workflow.mjs (pure, unit tested).
import { execSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  applyPrompt,
  applySessionStart,
  checkBash,
  checkFileRead,
  checkFileWrite,
  classifyPath,
  initialState,
  migrateState,
  relativePath,
  sessionContext,
  spend,
  statusLine,
} from "./workflow.mjs";

const event = process.argv[2];
const input = JSON.parse(readFileSync(0, "utf8") || "{}");
const projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const statePath = join(projectDir, ".claude/state/workflow.json");
const checkStampPath = join(projectDir, ".claude/state/last-green-check");

const lockPath = join(projectDir, ".claude/state/workflow.lock");

function loadState() {
  if (!existsSync(statePath)) return initialState();
  return migrateState(JSON.parse(readFileSync(statePath, "utf8")));
}

/**
 * Run `fn` holding the state lock, so two hooks running in parallel cannot both spend the last API permission.
 * A lock older than 10 seconds is left over from a crash and is taken over.
 * @template T
 * @param {() => T} fn
 * @returns {T}
 */
function withStateLock(fn) {
  mkdirSync(dirname(lockPath), { recursive: true });
  const deadline = Date.now() + 5_000;
  for (;;) {
    try {
      closeSync(openSync(lockPath, "wx"));
      break;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
      if (lockAge() > 10_000) rmSync(lockPath, { force: true });
      else if (Date.now() > deadline) deny("Blocked: another hook holds the workflow state lock. Try again.");
      else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  try {
    return fn();
  } finally {
    rmSync(lockPath, { force: true });
  }
}

function lockAge() {
  try {
    return Date.now() - statSync(lockPath).mtimeMs;
  } catch {
    return 0;
  }
}

/** @param {import("./workflow.mjs").WorkflowState} state */
function saveState(state) {
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`);
}

/** @param {string} command */
function sh(command) {
  try {
    return execSync(command, { cwd: projectDir, stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "";
  }
}

const currentBranch = () => sh("git symbolic-ref --short HEAD") || "main";

/** Run an npm script. Returns null when it passes, or the tail of its output when it fails. */
/** @param {string} script */
function runCheck(script) {
  if (!existsSync(join(projectDir, "node_modules"))) return null;
  const res = spawnSync("npm", ["run", "-s", script], { cwd: projectDir, encoding: "utf8", timeout: 280_000 });
  if (res.status === 0) return null;
  return (
    `${res.stdout ?? ""}${res.stderr ?? ""}`.trim().split("\n").slice(-40).join("\n") || `npm run ${script} failed`
  );
}

/** @param {string} reason
 * @returns {never} */
function deny(reason) {
  process.stderr.write(`${reason}\n`);
  process.exit(2);
}

/** @param {object} obj
 * @returns {never} */
function emit(obj) {
  process.stdout.write(JSON.stringify(obj));
  process.exit(0);
}

switch (event) {
  case "session-start": {
    const state = applySessionStart(loadState(), input.source);
    saveState(state);
    const major = Number(process.versions.node.split(".")[0]);
    const nodeWarning =
      major < 24
        ? `\nWARNING: hooks run on Node ${process.version}; the project needs Node 24. Tell the user to fix PATH (nvm alias default 24).`
        : "";
    emit({
      hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: sessionContext(state) + nodeWarning },
    });
    break;
  }

  case "prompt": {
    const { state, block, note } = applyPrompt(loadState(), input.prompt ?? "");
    if (block) emit({ decision: "block", reason: block });
    saveState(state);
    const context = [note, statusLine(state)].filter(Boolean).join("\n");
    emit({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: context } });
    break;
  }

  case "pre-tool": {
    const state = loadState();
    const tool = input.tool_name;
    const ti = input.tool_input ?? {};
    if (["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(tool)) {
      const rel = relativePath(ti.file_path ?? ti.notebook_path, projectDir);
      const reason = checkFileWrite(state, rel, currentBranch());
      if (reason) deny(reason);
    } else if (tool === "Read") {
      const reason = checkFileRead(relativePath(ti.file_path, projectDir));
      if (reason) deny(reason);
    } else if (tool === "Bash") {
      // Read, check and spend under one lock; deny only after it is released, since deny() exits the process.
      const verdict = withStateLock(() => {
        const current = loadState();
        const result = checkBash(current, ti.command ?? "", currentBranch());
        if (result.spend) saveState(spend(current, result.spend.provider, result.spend.count));
        return result;
      });
      if (verdict.deny) deny(verdict.deny);
      if (verdict.needsChecks) {
        const failure = runCheck("check");
        if (failure) deny(`Blocked: \`npm run check\` fails, so nothing is pushed or opened as a PR.\n${failure}`);
      }
    }
    process.exit(0);
    break;
  }

  case "post-edit": {
    const ti = input.tool_input ?? {};
    const rel = relativePath(ti.file_path, projectDir);
    const lintable = rel && /\.(ts|tsx|js|jsx|mjs|cjs|json|css)$/.test(rel) && classifyPath(rel) !== "outside";
    const biome = join(projectDir, "node_modules/.bin/biome");
    if (!lintable || !existsSync(biome)) process.exit(0);
    const res = spawnSync(biome, ["check", "--write", "--no-errors-on-unmatched", rel], {
      cwd: projectDir,
      encoding: "utf8",
    });
    if (res.status !== 0)
      deny(
        `Biome found problems in ${rel} after formatting. Fix them:\n${(res.stdout + res.stderr).trim().split("\n").slice(-30).join("\n")}`,
      );
    process.exit(0);
    break;
  }

  case "stop": {
    const state = loadState();
    if (state.phase !== "build") process.exit(0);
    const changes = sh("git status --porcelain --untracked-files=all");
    const codeChanged = changes
      .split("\n")
      .map((l) => l.slice(3))
      .some((p) => p && classifyPath(p) === "code");
    if (!codeChanged) process.exit(0);
    const fingerprint = createHash("sha256")
      .update(sh("git diff HEAD") + changes)
      .digest("hex");
    if (existsSync(checkStampPath) && readFileSync(checkStampPath, "utf8") === fingerprint) process.exit(0);
    const failure = runCheck("check");
    // Block once; on the follow-up stop Claude has had its chance to fix or report it.
    if (failure && !input.stop_hook_active) {
      emit({
        decision: "block",
        reason: `Verification before completion: \`npm run check\` fails on the current changes. Fix it, or tell the user plainly what is failing and why, before ending the turn.\n${failure}`,
      });
    }
    if (!failure) writeFileSync(checkStampPath, fingerprint);
    process.exit(0);
    break;
  }

  default:
    process.stderr.write(`unknown hook event: ${event}\n`);
    process.exit(1);
}
