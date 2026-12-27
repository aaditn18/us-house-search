// Pure workflow rules for the Claude Code hooks. No I/O here: run.mjs does the reading and writing.
// The state machine is the single source of truth for "what may the agent do right now".
// Only prompts the user types can move it (UserPromptSubmit), and the agent cannot write the state file.

/** @typedef {"idle" | "align" | "spec" | "tickets" | "build" | "wrapup"} Phase */
/**
 * @typedef {object} WorkflowState
 * @property {Phase} phase
 * @property {string | null} feature
 * @property {number | null} specIssue
 * @property {number | null} ticket
 * @property {boolean} needsClear    a feature finished in this context; /clear before the next one
 * @property {boolean} harnessUnlocked  user allowed edits to hooks, settings, CLAUDE.md, rules
 * @property {Record<string, number>} apiAllowances  per provider, requests the user allowed and the agent has not used
 * @property {string[]} log
 */

/**
 * Every external API the user can allow requests to: how the user names it in a message, and the hosts a request to
 * it goes to (or the CLI that sends it). A request to any other host is blocked, so a new API needs a row here (and
 * `unlock harness`).
 * @type {Record<string, { spoken: RegExp, host?: RegExp, cli?: RegExp }>}
 */
const PROVIDERS = {
  rentcast: { spoken: /^rent ?cast$/, host: /(^|\.)rentcast\.io$/ },
  geoapify: { spoken: /^geo ?apify$/, host: /(^|\.)geoapify\.com$/ },
  reporails: { spoken: /^reporails$/, cli: /\b(npx|uvx)\s+((-y|--yes)\s+)?@?reporails/ },
  // "serp" alone too: a permission's trailing " api" is dropped before the name is matched ("allow serp api once").
  serpapi: { spoken: /^serp( ?api)?$/, host: /(^|\.)serpapi\.com$/ },
  openrouteservice: { spoken: /^open ?route ?service$/, host: /^api\.heigit\.org$/ },
};
const PROVIDER_LIST = Object.keys(PROVIDERS).join(", ");
const ALLOW_PHRASE = `\`allow <provider> once\` or \`allow <provider> <n>\`, for one of: ${PROVIDER_LIST}`;
const MAX_ALLOWED = 50;

/** @returns {WorkflowState} */
export function initialState() {
  return {
    phase: "idle",
    feature: null,
    specIssue: null,
    ticket: null,
    needsClear: false,
    harnessUnlocked: false,
    apiAllowances: {},
    log: [],
  };
}

/** @type {Record<Phase, string>} */
const NEXT_STEP = {
  idle: "No feature in progress. The user starts one with `/start-feature <name>`.",
  align: "Gate 1 (align): run /grill-with-docs until shared understanding. Then the user types `approve design`.",
  spec: "Gate 2 (spec): run /to-spec to publish the spec issue. Then the user types `approve spec #<issue>`.",
  tickets: "Gate 3 (tickets): run /to-tickets to propose vertical slices. Then the user types `approve tickets`.",
  build:
    "Build: the user picks a ticket with `/build-ticket #<n>`. TDD, /review, then a PR. The user merges. When every ticket is merged the user types `/finish-feature`.",
  wrapup:
    "Wrap-up: update docs/ROADMAP.md on a docs branch and open its PR. Code edits are closed. Then the user types `/clear` to start the next feature fresh.",
};

/** One line that tells any agent, in any context, where the workflow stands.
 * @param {WorkflowState} state */
export function statusLine(state) {
  const parts = [`phase=${state.phase}`];
  if (state.feature) parts.push(`feature="${state.feature}"`);
  if (state.specIssue) parts.push(`spec=#${state.specIssue}`);
  if (state.ticket) parts.push(`ticket=#${state.ticket}`);
  if (state.harnessUnlocked) parts.push("harness=UNLOCKED");
  const allowed = Object.entries(state.apiAllowances).filter(([, n]) => n > 0);
  if (allowed.length) parts.push(`api_requests_allowed=${allowed.map(([p, n]) => `${p}:${n}`).join(",")}`);
  return `[workflow] ${parts.join(" ")}. ${NEXT_STEP[state.phase]} Questions to the user: tag [Current feature] or [Follow-up].`;
}

/** Context injected at session start, after /clear and after compaction.
 * @param {WorkflowState} state */
export function sessionContext(state) {
  return [
    "# Project workflow (enforced by hooks, read CLAUDE.md for the full rules)",
    statusLine(state),
    "",
    "Before any planning or code: read docs/VISION.md and docs/ROADMAP.md, and say how the current work serves the vision.",
    "Gates only the user can open: approve design -> approve spec -> approve tickets -> the user merges each PR.",
    "Code edits are blocked outside the build phase. Never merge, never push to main, never skip hooks (--no-verify).",
    "Claim nothing is done or passing without fresh command output in the same message.",
    "Tag every decision you ask the user for as [Current feature] (update the spec and tickets) or [Follow-up] (append to docs/FOLLOWUPS.md, do not build).",
    `Never send an external API request without the user's permission. Reuse a cached response in .cache/api/ or a test fixture first; if none fits, ask, naming the endpoint and the number of requests. The user allows it by typing ${ALLOW_PHRASE}.`,
  ].join("\n");
}

/**
 * Read a user prompt and decide what it does to the workflow: a gate command on its first line, and an API
 * permission on any line of its own, such as `allow geoapify 1` below quoted text.
 * @param {WorkflowState} state
 * @param {string} prompt
 * @returns {{ state: WorkflowState, block?: string, note?: string }}
 */
export function applyPrompt(state, prompt, now = new Date().toISOString()) {
  const res = applyGate(state, prompt, now);
  const first = (prompt.trim().split("\n")[0] ?? "").trim().toLowerCase();
  // A blocked gate grants nothing, and neither does a message that takes permissions away.
  if (res.block || first === "deny api" || first === "reset workflow") return res;
  const notes = [];
  const next = { ...res.state, apiAllowances: { ...res.state.apiAllowances }, log: [...res.state.log] };
  let fenced = false;
  for (const raw of prompt.split("\n")) {
    const line = raw.trimEnd();
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    // Never a line inside a code block, indented as code (a tab or 4 spaces, as markdown has it) or quoted, as pasted
    // text often is; up to 3 typed spaces before it still count.
    const allow = fenced ? null : line.toLowerCase().match(/^ {0,3}allow\s+(.+?)(?:\s+api)?\s+(once|\d+)$/);
    if (!allow) continue;
    const named = (allow[1] ?? "").replace(/\s+/g, " ");
    const provider = Object.keys(PROVIDERS).find((p) => PROVIDERS[p]?.spoken.test(named));
    if (!provider) {
      notes.push(
        `"${line}" allows nothing: the user must name the provider, as \`allow rentcast 1\` or \`allow geoapify 1\` (one of: ${PROVIDER_LIST}). Tell the user.`,
      );
      continue;
    }
    const count = allow[2] === "once" ? 1 : Math.min(Number(allow[2]), MAX_ALLOWED);
    if (count < 1) {
      notes.push(`"${line}" allows nothing: the count must be at least 1.`);
      continue;
    }
    next.apiAllowances[provider] = count;
    next.log.push(`${now} api requests allowed: ${provider} ${count}`);
    notes.push(`The agent may send ${count} request(s) to ${provider}, after checking the cache.`);
  }
  if (!notes.length) return res;
  return { state: next, note: [res.note, ...notes].filter(Boolean).join("\n") };
}

/**
 * The gate command on the first line of a prompt, if any.
 * @param {WorkflowState} state
 * @param {string} prompt
 * @param {string} now
 * @returns {{ state: WorkflowState, block?: string, note?: string }}
 */
function applyGate(state, prompt, now) {
  const text = prompt.trim();
  const line = (text.split("\n")[0] ?? "").trim();
  const lower = line.toLowerCase();
  const next = { ...state, log: [...state.log] };
  const record = (/** @type {string} */ event) => next.log.push(`${now} ${event}`);

  if (lower === "reset workflow") {
    record(`reset from ${state.phase}`);
    return { state: { ...initialState(), log: next.log }, note: "Workflow reset to idle." };
  }
  if (lower === "unlock harness") {
    next.harnessUnlocked = true;
    record("harness unlocked");
    return {
      state: next,
      note: "Harness unlocked: hooks, settings, CLAUDE.md and rules may be edited until `lock harness`.",
    };
  }
  if (lower === "deny api") {
    next.apiAllowances = {};
    record("api requests denied");
    return { state: next, note: "Outbound API requests are blocked again." };
  }
  if (lower === "lock harness") {
    next.harnessUnlocked = false;
    record("harness locked");
    return { state: next, note: "Harness locked." };
  }

  const start = line.match(/^\/start-feature\b\s*(.*)$/i);
  if (start) {
    if (state.needsClear) {
      return {
        state,
        block:
          "The last feature finished in this conversation. Type /clear first, then /start-feature, so the new feature starts with a clean context.",
      };
    }
    const requested = (start[1] ?? "").trim();
    if (state.phase === "align" && requested.toLowerCase() === (state.feature ?? "").toLowerCase()) {
      // A new session on the same feature: let the skill re-anchor and resume the interview, state unchanged.
      return {
        state,
        note: `Resuming feature "${state.feature}" in phase align. Re-read the repo docs and pick the design interview up where it stopped.`,
      };
    }
    if (state.phase !== "idle") {
      return {
        state,
        block: `Feature "${state.feature}" is still in phase ${state.phase}. Finish it with /finish-feature, or type \`reset workflow\` to abandon it.`,
      };
    }
    next.phase = "align";
    next.feature = (start[1] ?? "").trim() || "unnamed feature";
    record(`start feature "${next.feature}"`);
    return { state: next, note: `Feature "${next.feature}" started. Phase: align.` };
  }

  const approve = lower.match(/^approve (design|spec|tickets)\b(?:\s*#?(\d+))?/);
  if (approve) {
    const gate = /** @type {"design" | "spec" | "tickets"} */ (approve[1]);
    /** @type {Record<typeof gate, [Phase, Phase]>} */
    const transitions = { design: ["align", "spec"], spec: ["spec", "tickets"], tickets: ["tickets", "build"] };
    const [from, to] = transitions[gate];
    if (state.phase !== from) {
      return { state, block: `\`approve ${gate}\` only applies in phase ${from}. Current phase: ${state.phase}.` };
    }
    if (gate === "spec") {
      const issue = approve[2] ? Number(approve[2]) : null;
      if (!issue) return { state, block: "Name the spec issue: `approve spec #<issue number>`." };
      next.specIssue = issue;
    }
    next.phase = to;
    record(`user approved ${gate}`);
    return { state: next, note: `User approved ${gate}. Phase: ${to}.` };
  }

  const build = line.match(/^\/build-ticket\b\s*#?(\d+)/i);
  if (build) {
    if (state.needsClear) return { state, block: "Type /clear first: the last feature finished in this context." };
    if (state.phase !== "build") {
      return { state, block: `Tickets can be built only after \`approve tickets\`. Current phase: ${state.phase}.` };
    }
    next.ticket = Number(build[1]);
    record(`build ticket #${next.ticket}`);
    return { state: next, note: `Building ticket #${next.ticket}.` };
  }

  if (/^\/finish-feature\b/i.test(line)) {
    if (state.phase !== "build") {
      return { state, block: `Only a feature in the build phase can be finished. Current phase: ${state.phase}.` };
    }
    record(`finish feature "${state.feature}"`);
    return {
      state: { ...next, phase: "wrapup", ticket: null, needsClear: true },
      note: `Feature "${state.feature}" finished. After the wrap-up, the user types /clear before the next feature.`,
    };
  }

  return { state };
}

/** A fresh conversation (new session or /clear) satisfies the clear-between-features rule.
 * @param {WorkflowState} state
 * @param {string | undefined} source
 * @returns {WorkflowState} */
export function applySessionStart(state, source) {
  if ((source === "clear" || source === "startup") && state.needsClear) {
    return { ...initialState(), harnessUnlocked: state.harnessUnlocked, log: state.log };
  }
  return state;
}

// ---- tool gating ----------------------------------------------------------

const HARNESS = [
  /^\.claude\/(settings[^/]*\.json|hooks\/|rules\/|agents\/|skills\/|vendor\/)/,
  /^CLAUDE\.md$/,
  /^lefthook\.yml$/,
  /^\.github\//,
  /^docs\/CODING_STANDARDS\.md$/,
];
const NEVER_WRITABLE = [/^\.claude\/state\//, /(^|\/)\.env(\.|$)/, /^docs\/vision\//, /^docs\/VISION\.md$/];
const DOCS = [/^docs\//, /^GLOSSARY(-MAP)?\.md$/, /^README\.md$/];

/** Path relative to the project, or null if it is outside it.
 * @param {string | undefined | null} filePath
 * @param {string} projectDir
 * @returns {string | null} */
export function relativePath(filePath, projectDir) {
  if (!filePath) return null;
  const root = projectDir.endsWith("/") ? projectDir : `${projectDir}/`;
  if (filePath.startsWith(root)) return filePath.slice(root.length);
  if (filePath.startsWith("/")) return null;
  return filePath.replace(/^\.\//, "");
}

/** @param {string | null} rel
 * @returns {"never" | "harness" | "docs" | "code" | "outside"} */
export function classifyPath(rel) {
  if (rel === null) return "outside";
  if (NEVER_WRITABLE.some((r) => r.test(rel))) return "never";
  if (HARNESS.some((r) => r.test(rel))) return "harness";
  if (DOCS.some((r) => r.test(rel))) return "docs";
  return "code";
}

/** @param {WorkflowState} state
 * @param {string | null} rel
 * @param {string} branch
 * @returns {string | null} a reason to deny, or null to allow */
export function checkFileWrite(state, rel, branch) {
  const kind = classifyPath(rel);
  if (kind === "never") return `${rel} is user-owned or secret. Ask the user to change it.`;
  if (kind === "harness" && !state.harnessUnlocked) {
    return `${rel} is part of the workflow harness. The user must type \`unlock harness\` before it can change.`;
  }
  if (kind === "code") {
    if (state.phase !== "build" || !state.ticket) {
      return `Code edits need an approved ticket (phase=${state.phase}, ticket=${state.ticket ?? "none"}). ${NEXT_STEP[state.phase]}`;
    }
    if (branch === "main" || branch === "master") {
      return `You are on ${branch}. Create a branch for ticket #${state.ticket} first (git switch -c feat/${state.ticket}-<slug>).`;
    }
  }
  return null;
}

/** @param {string | null} rel */
export function checkFileRead(rel) {
  return rel !== null && /(^|\/)\.env(\.|$)/.test(rel) && !/\.env\.example$/.test(rel)
    ? `${rel} holds secrets and is never read.`
    : null;
}

/** @type {Array<[RegExp, string]>} */
const DESTRUCTIVE = [
  [/\bgit\s+push\b[^|;&]*(--force\b|-f\b|--force-with-lease\b)/, "force push"],
  [/\bgit\s+reset\s+--hard\b/, "git reset --hard"],
  [/\bgit\s+clean\s+-[a-z]*f/, "git clean -f"],
  [/\bgit\s+branch\s+-D\b/, "git branch -D"],
  [/\bgit\s+(checkout|restore)\s+(--\s+)?\.(\s|$)/, "discarding all changes"],
  [/--no-verify\b/, "skipping git hooks (--no-verify)"],
  [/\bgit\s+commit\b[^|;&]*\s-n\b/, "skipping git hooks (-n)"],
  [/\bgh\s+pr\s+merge\b/, "merging a PR (the user merges)"],
  [/\bgh\s+repo\s+(delete|edit)\b/, "changing the GitHub repo"],
  [/\brm\s+-[a-z]*r[a-z]*f?\s+(\/|~|\.\s|\.$|\*)/, "recursive delete of a broad path"],
];

const SECRETS_IN_SHELL = /(^|[\s/'"=<])\.env(?!\.example)(\.\w+)?(\s|$|['"])/;
const ALWAYS_PROTECTED_IN_SHELL = /\.claude\/state|docs\/vision|docs\/VISION\.md/;
const HARNESS_IN_SHELL =
  /\.claude\/(hooks|settings|rules|agents|skills)|CLAUDE\.md|lefthook\.yml|\.github\/|CODING_STANDARDS\.md/;

// Wrap-up may branch, commit and open the roadmap PR, nothing else.
const WRAPUP_GIT = /^(git\s+(switch|checkout\s+-b|add|commit|push|pull)|gh\s+pr\s+create)\b/;

const READ_ONLY = [
  /^(ls|cat|head|tail|wc|grep|rg|find|tree|pwd|which|jq|diff|stat|file|echo|printf|true|date|sort|uniq|cut)\b/,
  /^git\s+(status|log|diff|show|branch|rev-parse|remote|ls-files|grep|blame|fetch)\b/,
  /^gh\s+(issue|pr)\s+(view|list|diff|status|checks)\b/,
  /^gh\s+(repo\s+view|api\s+(?!.*(-X|--method)\s*(POST|PATCH|PUT|DELETE)))/,
  /^npm\s+(run\s+(check|test|lint|typecheck)|test|ls|view)\b/,
  /^npx\s+(vitest|tsc|@biomejs\/biome\s+(check|lint)(?!.*--write))\b/,
  /^node\s+--version\b/,
];

/** Split a shell command into simple commands. Approximate: good enough for a guard, not a parser.
 * @param {string} command */
export function segments(command) {
  return command
    .split(/&&|\|\||;|\||\n/)
    .map((s) =>
      s
        .trim()
        .replace(/^\(+|\)+$/g, "")
        .trim(),
    )
    .filter(Boolean);
}

/** @param {string} segment */
function writesToFile(segment) {
  const stripped = segment.replace(/\d?>&\d|\d?>\s*\/dev\/null/g, "");
  return />/.test(stripped.replace(/"[^"]*"|'[^']*'/g, ""));
}

// Tools and calls that send a request. git, gh (GitHub) and npm (the registry) are tooling, not APIs.
const REQUEST_TOOL =
  /(^|[\s;&|(/])(curl|wget|http|https|xh|httpie|nc|ncat|telnet)\s|\bopenssl\s+s_client\b|\bfetch\s*\(|\baxios\b|\burlopen\b|\brequests\.\w+\s*\(|\bhttps?\.(get|request)\s*\(/;
const ADDRESS = /\bhttps?:\/\/[^\s'"`<>()]+/gi;
// Request shapes whose real count or destination the command's text does not show.
const UNCOUNTABLE =
  /\s(-x|--proxy|--preproxy|--connect-to|--resolve|-K|--config|--next|--input-file)(\s|=|$)|\bwget\b[^;&|]*\s-i\s|\b(https?|all)_proxy=|\b(HTTPS?|ALL)_PROXY=|\b(for|while|until|xargs|seq|parallel)\b/;

/** @param {string} host */
function providerOfHost(host) {
  return Object.keys(PROVIDERS).find((p) => PROVIDERS[p]?.host?.test(host));
}

/** @param {string} address */
function hostOf(address) {
  try {
    return new URL(address).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Where a shell command sends requests, read from its text: null when it sends none; otherwise the one provider its
 * addresses belong to and how many requests it sends, or why the hook cannot tell.
 * @param {string} command
 * @returns {null | { deny: string } | { provider: string, count: number }}
 */
function requestsIn(command) {
  const addresses = (command.match(ADDRESS) ?? []).map((address) => ({ address, host: hostOf(address) }));
  const viaCli = Object.keys(PROVIDERS).filter((p) => PROVIDERS[p]?.cli?.test(command));
  const reachesProvider = viaCli.length > 0 || addresses.some(({ host }) => host !== null && providerOfHost(host));
  if (!REQUEST_TOOL.test(command) && !reachesProvider) return null;
  if (UNCOUNTABLE.test(command) || addresses.some(({ address }) => /[[{]/.test(address))) {
    return {
      deny: "Blocked: this request goes through a loop, a proxy, an address list or an address range, so the hook cannot count it or see where it goes. Send each request with its full https:// address in the command.",
    };
  }
  const unknown = addresses.find(({ host }) => host === null || !providerOfHost(host));
  if (unknown) {
    return {
      deny: `Blocked: no provider covers ${unknown.host ?? unknown.address}. Reuse a cached response in .cache/api/ or a fixture. A new API needs a row in PROVIDERS in .claude/hooks/workflow.mjs (after \`unlock harness\`), and then the user allows it with ${ALLOW_PHRASE}.`,
    };
  }
  const providers = [...viaCli, ...addresses.map(({ host }) => providerOfHost(host ?? "") ?? "")];
  const distinct = [...new Set(providers)];
  const [provider] = distinct;
  if (!provider) {
    return {
      deny: "Blocked: this looks like an external request (curl, wget, fetch( or similar) but holds no https:// address, so the hook cannot tell where it goes. Write the full address into the command. If it only searches text for the word, quote it, as `git grep -n -e 'curl'`.",
    };
  }
  if (distinct.length > 1) {
    return {
      deny: `Blocked: one command reaches ${distinct.join(" and ")}. Send one provider's requests per command.`,
    };
  }
  return { provider, count: providers.length };
}

/**
 * @param {WorkflowState} state
 * @param {string} command
 * @param {string} branch
 * @returns {{ deny?: string, needsChecks?: boolean, spend?: { provider: string, count: number } }}
 */
export function checkBash(state, command, branch) {
  const requests = requestsIn(command);
  if (!requests) return checkBashRules(state, command, branch);
  if ("deny" in requests) return requests;
  const { provider, count } = requests;
  const left = state.apiAllowances[provider] ?? 0;
  if (left < count) {
    return {
      deny: `Blocked: this sends ${count} request(s) to ${provider}, and the user has allowed ${left}. Reuse a cached response in .cache/api/ or a fixture first. If none fits, ask the user, naming the endpoint and how many requests; they allow it by typing \`allow ${provider} once\` or \`allow ${provider} <n>\` (the form is ${ALLOW_PHRASE}).`,
    };
  }
  const verdict = checkBashRules(state, command, branch);
  return verdict.deny ? verdict : { ...verdict, spend: { provider, count } };
}

/**
 * The state after the agent sends `count` requests to `provider`.
 * @param {WorkflowState} state
 * @param {string} provider
 * @param {number} count
 * @returns {WorkflowState}
 */
export function spend(state, provider, count) {
  const left = (state.apiAllowances[provider] ?? 0) - count;
  return { ...state, apiAllowances: { ...state.apiAllowances, [provider]: left } };
}

/**
 * A saved state file read into the current shape. A permission saved in the old form (`apiAllowance`, one count for
 * every API) is dropped, so the user must allow each provider by name again.
 * @param {any} saved
 * @returns {WorkflowState}
 */
export function migrateState(saved) {
  const { apiAllowance: _oldForm, ...rest } = saved ?? {};
  return { ...initialState(), ...rest };
}

/**
 * @param {WorkflowState} state
 * @param {string} command
 * @param {string} branch
 * @returns {{ deny?: string, needsChecks?: boolean }}
 */
function checkBashRules(state, command, branch) {
  for (const [pattern, what] of DESTRUCTIVE) {
    if (pattern.test(command))
      return { deny: `Blocked: ${what}. Ask the user to do this themselves if it is really needed.` };
  }
  if (SECRETS_IN_SHELL.test(command))
    return { deny: "Blocked: .env files hold secrets and are never read or changed by the agent." };
  const touchesProtected =
    ALWAYS_PROTECTED_IN_SHELL.test(command) || (!state.harnessUnlocked && HARNESS_IN_SHELL.test(command));
  if (touchesProtected && !isReadOnly(command)) {
    return {
      deny: "Blocked: changing workflow state, the harness, secrets or the vision folder from the shell. Only reading is allowed.",
    };
  }

  const isPush = /\bgit\s+push\b/.test(command);
  const isPr = /\bgh\s+pr\s+create\b/.test(command);
  if (
    isPush &&
    (branch === "main" || branch === "master" || /\bgit\s+push\b.*\s(\S+:)?(main|master)(\s|$)/.test(command))
  ) {
    return { deny: "Blocked: pushing to main. Push the ticket branch and open a PR." };
  }
  if (/\bgit\s+commit\b/.test(command) && (branch === "main" || branch === "master")) {
    return { deny: "Blocked: committing on main. Work on the ticket branch." };
  }

  if (
    /\bgh\s+(issue\s+(create|edit)|label\s+create)\b/.test(command) &&
    !["spec", "tickets", "build"].includes(state.phase)
  ) {
    return {
      deny: `Issues are filed after the design is approved. Current phase: ${state.phase}. ${NEXT_STEP[state.phase]}`,
    };
  }

  if (state.phase === "build" && state.ticket) {
    return isPush || isPr ? { needsChecks: true } : {};
  }
  if (state.phase === "wrapup" && segments(command).every((seg) => WRAPUP_GIT.test(seg) || isReadOnly(seg))) {
    return isPush || isPr ? { needsChecks: true } : {};
  }

  // Outside the build phase the shell is read-only, apart from filing issues (heredoc bodies are not split).
  if (/^\s*gh\s+(issue\s+(create|comment|edit)|label\s+(create|list))\b/.test(command)) return {};
  const offending = firstWritingSegment(command);
  if (offending) {
    return {
      deny: `Outside the build phase the shell is read-only (phase=${state.phase}). "${offending.slice(0, 60)}" is not on the read-only list. ${NEXT_STEP[state.phase]}`,
    };
  }
  return {};
}

/** @param {string} command */
function firstWritingSegment(command) {
  return segments(command).find((seg) => writesToFile(seg) || !READ_ONLY.some((r) => r.test(seg))) ?? null;
}

/** @param {string} command */
export function isReadOnly(command) {
  return firstWritingSegment(command) === null;
}
