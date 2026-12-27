// Harness tests use node:test so they run on a fresh clone with no dependencies installed.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyPrompt,
  applySessionStart,
  checkBash,
  checkFileRead,
  checkFileWrite,
  initialState,
  migrateState,
  relativePath,
  sessionContext,
  spend,
} from "./workflow.mjs";

/** Drive the state machine with a sequence of user prompts, failing on any block.
 * @param {...string} prompts */
function walk(...prompts) {
  let state = initialState();
  for (const p of prompts) {
    const res = applyPrompt(state, p);
    assert.equal(res.block, undefined, `unexpected block on "${p}": ${res.block}`);
    state = res.state;
  }
  return state;
}

const BUILDING = walk(
  "/start-feature saved searches",
  "approve design",
  "approve spec #4",
  "approve tickets",
  "/build-ticket #5",
);

describe("gates only move forward through user prompts", () => {
  it("walks idle -> align -> spec -> tickets -> build", () => {
    assert.equal(BUILDING.phase, "build");
    assert.equal(BUILDING.feature, "saved searches");
    assert.equal(BUILDING.specIssue, 4);
    assert.equal(BUILDING.ticket, 5);
    assert.equal(BUILDING.log.length, 5);
  });

  it("refuses an approval that skips a gate", () => {
    const aligning = walk("/start-feature x");
    const res = applyPrompt(aligning, "approve tickets");
    assert.match(res.block ?? "", /only applies in phase tickets/);
    assert.equal(res.state, aligning);
  });

  it("needs the spec issue number", () => {
    const spec = walk("/start-feature x", "approve design");
    assert.match(applyPrompt(spec, "approve spec").block ?? "", /Name the spec issue/);
  });

  it("ignores approvals that are not at the start of the prompt", () => {
    const aligning = walk("/start-feature x");
    assert.equal(applyPrompt(aligning, "should I approve design now?").state.phase, "align");
  });

  it("refuses a second feature while one is open", () => {
    assert.match(applyPrompt(BUILDING, "/start-feature other").block ?? "", /still in phase build/);
  });
});

describe("context is cleared between features", () => {
  const finished = applyPrompt(BUILDING, "/finish-feature").state;

  it("finishing moves to wrap-up and demands /clear", () => {
    assert.equal(finished.phase, "wrapup");
    assert.equal(finished.needsClear, true);
    assert.match(checkFileWrite(finished, "src/server.ts", "docs/roadmap") ?? "", /approved ticket/);
    assert.deepEqual(
      checkBash(finished, 'git switch -c docs/roadmap && git add docs && git commit -m "x"', "docs/roadmap"),
      {},
    );
    assert.ok(checkBash(finished, "npm install zod", "docs/roadmap").deny);
    assert.match(applyPrompt(finished, "/start-feature next").block ?? "", /Type \/clear first/);
  });

  it("/clear or a new session lifts the block, resume and compact do not", () => {
    assert.equal(applySessionStart(finished, "resume").needsClear, true);
    assert.equal(applySessionStart(finished, "compact").needsClear, true);
    assert.deepEqual(applySessionStart(finished, "clear"), { ...initialState(), log: finished.log });
    assert.equal(applySessionStart(finished, "startup").phase, "idle");
  });

  it("reset workflow is the escape hatch", () => {
    const reset = applyPrompt(BUILDING, "reset workflow").state;
    assert.equal(reset.phase, "idle");
    assert.equal(reset.needsClear, false);
  });
});

describe("file writes", () => {
  const idle = initialState();

  it("blocks code outside the build phase", () => {
    assert.match(checkFileWrite(idle, "src/server.ts", "feat/1") ?? "", /approved ticket/);
  });

  it("allows code on a ticket branch in the build phase", () => {
    assert.equal(checkFileWrite(BUILDING, "src/server.ts", "feat/5-saved"), null);
  });

  it("blocks code on main even in the build phase", () => {
    assert.match(checkFileWrite(BUILDING, "src/server.ts", "main") ?? "", /on main/);
  });

  it("allows docs and the glossary in any phase", () => {
    assert.equal(checkFileWrite(idle, "docs/adr/0001-data-source.md", "main"), null);
    assert.equal(checkFileWrite(idle, "GLOSSARY.md", "main"), null);
  });

  it("protects the harness until the user unlocks it", () => {
    for (const p of [
      ".claude/settings.json",
      ".claude/hooks/run.mjs",
      ".claude/vendor/VENDORED.md",
      "CLAUDE.md",
      ".github/workflows/ci.yml",
    ]) {
      assert.match(checkFileWrite(BUILDING, p, "feat/5") ?? "", /unlock harness/, p);
    }
    const unlocked = applyPrompt(idle, "unlock harness").state;
    assert.equal(checkFileWrite(unlocked, "CLAUDE.md", "main"), null);
  });

  it("never lets the agent write state, secrets or the vision", () => {
    const unlocked = applyPrompt(BUILDING, "unlock harness").state;
    for (const p of [".claude/state/workflow.json", ".env", ".env.local", "docs/VISION.md", "docs/vision/ref.png"]) {
      assert.match(checkFileWrite(unlocked, p, "feat/5") ?? "", /user-owned or secret/, p);
    }
  });

  it("resolves absolute paths and leaves files outside the project alone", () => {
    assert.equal(relativePath("/repo/src/a.ts", "/repo"), "src/a.ts");
    assert.equal(relativePath("/tmp/body.md", "/repo"), null);
    assert.equal(checkFileWrite(idle, null, "main"), null);
  });

  it("never reads .env but may read .env.example", () => {
    assert.ok(checkFileRead(".env"));
    assert.equal(checkFileRead(".env.example"), null);
  });
});

describe("shell commands", () => {
  const idle = initialState();
  const spec = walk("/start-feature x", "approve design");

  it("blocks destructive git and merges in every phase", () => {
    for (const c of [
      "git push --force origin feat/1",
      "git reset --hard HEAD~1",
      "git clean -fd",
      "git branch -D feat/1",
      "git checkout .",
      'git commit --no-verify -m "x"',
      "gh pr merge 3 --squash",
    ]) {
      assert.ok(checkBash(BUILDING, c, "feat/5").deny, c);
    }
  });

  it("is read-only outside the build phase", () => {
    assert.deepEqual(checkBash(idle, "git status && git log --oneline -5 | head", "main"), {});
    assert.deepEqual(checkBash(idle, "cat src/a.ts 2>/dev/null", "main"), {});
    assert.ok(checkBash(idle, "echo hi > src/a.ts", "main").deny);
    assert.ok(checkBash(idle, "npm install zod", "main").deny);
    assert.ok(checkBash(idle, "sed -i '' s/a/b/ src/a.ts", "main").deny);
  });

  it("files issues only after the design is approved, heredoc bodies included", () => {
    assert.ok(checkBash(idle, 'gh issue create --title "Spec" --body "x"', "main").deny);
    const body = "gh issue create --title Spec --body \"$(cat <<'EOF'\n| a | b |\n> quote\nEOF\n)\"";
    assert.deepEqual(checkBash(spec, body, "main"), {});
  });

  it("never touches state, secrets or the harness from the shell", () => {
    assert.ok(checkBash(BUILDING, "echo '{}' > .claude/state/workflow.json", "feat/5").deny);
    assert.ok(checkBash(BUILDING, "cat .env", "feat/5").deny);
    assert.ok(checkBash(BUILDING, "sed -i '' s/x/y/ CLAUDE.md", "feat/5").deny);
    assert.deepEqual(checkBash(BUILDING, "cat CLAUDE.md", "feat/5"), {});
    assert.deepEqual(checkBash(BUILDING, "cp .env.example /tmp/x", "feat/5"), {});
  });

  it("does not push or commit on main", () => {
    assert.ok(checkBash(BUILDING, "git push origin main", "feat/5").deny);
    assert.ok(checkBash(BUILDING, "git push", "main").deny);
    assert.ok(checkBash(BUILDING, 'git commit -m "x"', "main").deny);
  });

  it("asks for a green check before pushing a ticket branch or opening a PR", () => {
    assert.deepEqual(checkBash(BUILDING, "git push -u origin feat/5-main-search", "feat/5-main-search"), {
      needsChecks: true,
    });
    assert.deepEqual(checkBash(BUILDING, "gh pr create --fill", "feat/5"), { needsChecks: true });
    assert.deepEqual(checkBash(BUILDING, "npm install zod", "feat/5"), {});
  });
});

describe("session context", () => {
  it("always points at the vision and the current gate", () => {
    const text = sessionContext(walk("/start-feature x"));
    assert.match(text, /docs\/VISION\.md/);
    assert.match(text, /phase=align/);
    assert.match(text, /approve design/);
    assert.match(text, /\[Current feature\].*\[Follow-up\]/);
    assert.match(text, /docs\/FOLLOWUPS\.md/);
  });
});

describe("resuming a feature in a new session", () => {
  it("lets /start-feature with the same name through while still aligning", () => {
    const aligning = walk("/start-feature walking skeleton");
    const res = applyPrompt(aligning, "/start-feature Walking Skeleton");
    assert.equal(res.block, undefined);
    assert.equal(res.state.phase, "align");
    assert.match(res.note ?? "", /Resuming/);
  });

  it("still blocks a different feature, or the same one past align", () => {
    assert.match(applyPrompt(walk("/start-feature a"), "/start-feature b").block ?? "", /still in phase align/);
    assert.match(applyPrompt(BUILDING, "/start-feature saved searches").block ?? "", /still in phase build/);
  });
});

describe("external API requests", () => {
  it("are blocked until the user allows them, in every phase", () => {
    for (const cmd of [
      "curl -s https://api.rentcast.io/v1/listings/sale?city=Austin",
      "wget https://example.com/data.json",
      "node -e \"fetch('https://api.rentcast.io/v1/markets')\"",
      "npx -y @reporails/cli check",
    ]) {
      assert.match(checkBash(BUILDING, cmd, "feat/5").deny ?? "", /allow <provider> once/, cmd);
    }
  });

  it("leave git, GitHub and npm tooling alone", () => {
    assert.equal(checkBash(BUILDING, "gh issue view 5", "feat/5").deny, undefined);
    assert.equal(checkBash(BUILDING, "git fetch origin", "feat/5").deny, undefined);
  });

  it("go through only to the provider the user named, as many times as allowed", () => {
    const once = applyPrompt(BUILDING, "allow rentcast once").state;
    assert.deepEqual(once.apiAllowances, { rentcast: 1 });
    assert.deepEqual(checkBash(once, "curl -s https://api.rentcast.io/v1/markets", "feat/5"), {
      spend: { provider: "rentcast", count: 1 },
    });
    assert.deepEqual(applyPrompt(BUILDING, "allow geoapify 3").state.apiAllowances, { geoapify: 3 });
    assert.deepEqual(applyPrompt(once, "deny api").state.apiAllowances, {});
  });

  it("are not covered by another provider's permission", () => {
    const geoapify = applyPrompt(BUILDING, "allow geoapify 2").state;
    const rentcast = applyPrompt(BUILDING, "allow rentcast 2").state;
    const map = "curl -s 'https://maps.geoapify.com/v1/staticmap?center=lonlat:-97.7,30.1'";
    const listings = "curl -s https://api.rentcast.io/v1/listings/sale?city=Austin";
    assert.match(checkBash(geoapify, listings, "feat/5").deny ?? "", /allow rentcast once/);
    assert.match(checkBash(rentcast, map, "feat/5").deny ?? "", /allow geoapify once/);
    assert.deepEqual(checkBash(geoapify, map, "feat/5"), { spend: { provider: "geoapify", count: 1 } });
    assert.ok(checkBash(geoapify, `${map} && ${listings}`, "feat/5").deny, "one command reaching both");
    assert.deepEqual(checkBash(applyPrompt(BUILDING, "allow reporails 1").state, "npx @reporails/cli check", "x"), {
      spend: { provider: "reporails", count: 1 },
    });
  });

  it("cover SerpApi, by its own name only", () => {
    const serpapi = applyPrompt(BUILDING, "allow serpapi 6").state;
    assert.deepEqual(serpapi.apiAllowances, { serpapi: 6 });
    assert.deepEqual(applyPrompt(BUILDING, "Allow Serp API once").state.apiAllowances, { serpapi: 1 });
    const lookup = "curl -s 'https://serpapi.com/search.json?engine=zillow_property&address=6301+Windslow+Ct'";
    assert.deepEqual(checkBash(serpapi, lookup, "feat/69"), { spend: { provider: "serpapi", count: 1 } });
    const rentcast = applyPrompt(BUILDING, "allow rentcast 2").state;
    assert.match(checkBash(rentcast, lookup, "feat/69").deny ?? "", /allow serpapi once/);
  });

  it("cover OpenRouteService, by its own name only and at its current address", () => {
    const allowed = applyPrompt(BUILDING, "allow openrouteservice 2").state;
    assert.deepEqual(allowed.apiAllowances, { openrouteservice: 2 });
    assert.deepEqual(applyPrompt(BUILDING, "Allow Open Route Service API once").state.apiAllowances, {
      openrouteservice: 1,
    });
    const matrix = "curl -s -X POST 'https://api.heigit.org/openrouteservice/v2/matrix/driving-car' -d @body.json";
    assert.deepEqual(checkBash(allowed, matrix, "feat/69"), { spend: { provider: "openrouteservice", count: 1 } });
    const geoapify = applyPrompt(BUILDING, "allow geoapify 2").state;
    assert.match(checkBash(geoapify, matrix, "feat/69").deny ?? "", /allow openrouteservice once/);
    // The address it retired in 2026 is no provider's.
    const retired = "curl -s 'https://api.openrouteservice.org/v2/matrix/driving-car'";
    assert.match(checkBash(allowed, retired, "feat/69").deny ?? "", /no provider covers/);
  });

  it("are charged to the host a request really goes to, never to a name elsewhere in the command", () => {
    const rentcast = applyPrompt(BUILDING, "allow rentcast 5").state;
    for (const cmd of [
      "curl https://api.rentcast.io@evil.example/x",
      "curl https://rentcast.io.evil.example/",
      "curl https://not-rentcast.io/",
      "curl https://evil.example/?ref=rentcast.io",
      "curl https://evil.example/ # rentcast.io",
      "U=https://evil.example; curl $U -H 'X: rentcast.io'",
      'curl "https://$HOST/v1/markets"',
    ]) {
      assert.ok(checkBash(rentcast, cmd, "feat/5").deny, cmd);
    }
    const geoapify = applyPrompt(BUILDING, "allow geoapify 1").state;
    const shouted = "curl https://API.RENTCAST.IO/v1/listings -H 'X-Ref: geoapify.com'";
    assert.match(checkBash(geoapify, shouted, "feat/5").deny ?? "", /to rentcast/);
  });

  it("are caught however the command sends them", () => {
    for (const cmd of [
      "/usr/bin/curl https://api.rentcast.io/v1/markets",
      `node -e "require('node:https').get('https://api.rentcast.io/v1/markets', r => r.pipe(process.stdout))"`,
      `python3 -c "import urllib.request as u; print(u.urlopen('https://api.geoapify.com/v1/geocode/search?text=x').read())"`,
      "npx --yes @reporails/cli check",
    ]) {
      assert.match(checkBash(BUILDING, cmd, "feat/5").deny ?? "", /allow (rentcast|geoapify|reporails) once/, cmd);
    }
  });

  it("count every request in a command, and refuse ones the text cannot count", () => {
    const once = applyPrompt(BUILDING, "allow rentcast once").state;
    const two = "curl https://api.rentcast.io/v1/a https://api.rentcast.io/v1/b";
    assert.match(checkBash(once, two, "feat/5").deny ?? "", /2 request/);
    assert.deepEqual(checkBash(applyPrompt(BUILDING, "allow rentcast 2").state, two, "feat/5"), {
      spend: { provider: "rentcast", count: 2 },
    });
    for (const cmd of [
      "for i in $(seq 50); do curl https://api.rentcast.io/v1/listings/sale?offset=$i; done",
      "curl 'https://api.rentcast.io/v1/x?p=[1-50]'",
      "xargs -n1 curl < urls.txt",
      "curl -x http://evil.example:8080 https://api.rentcast.io/v1/markets",
    ]) {
      assert.match(checkBash(once, cmd, "feat/5").deny ?? "", /cannot count/, cmd);
    }
  });

  it("spend the count, and drop a permission saved in the old form", () => {
    const allowed = applyPrompt(BUILDING, "allow geoapify 3").state;
    assert.deepEqual(spend(allowed, "geoapify", 2).apiAllowances, { geoapify: 1 });
    const old = migrateState({ phase: "build", ticket: 5, apiAllowance: 3 });
    assert.equal("apiAllowance" in old, false);
    assert.deepEqual(old.apiAllowances, {});
    assert.equal(old.ticket, 5);
  });

  it("are never granted by a code block, an indented line, or a message that blocks or takes them away", () => {
    assert.deepEqual(applyPrompt(BUILDING, "what does this do?\n```\nallow geoapify 3\n```").state.apiAllowances, {});
    assert.deepEqual(applyPrompt(BUILDING, "    allow rentcast 2").state.apiAllowances, {});
    assert.deepEqual(applyPrompt(BUILDING, "\tallow rentcast 2").state.apiAllowances, {});
    assert.deepEqual(
      applyPrompt(BUILDING, " allow reporails once").state.apiAllowances,
      { reporails: 1 },
      "a typed space",
    );
    assert.deepEqual(applyPrompt(BUILDING, "note\n   allow geoapify 2").state.apiAllowances, { geoapify: 2 });
    const finished = applyPrompt(BUILDING, "/finish-feature").state;
    const blocked = applyPrompt(finished, "/start-feature y\nallow rentcast 2");
    assert.ok(blocked.block);
    assert.deepEqual(blocked.state.apiAllowances, {});
    const granted = applyPrompt(BUILDING, "allow rentcast 2").state;
    assert.deepEqual(applyPrompt(granted, "deny api\nallow rentcast 2").state.apiAllowances, {});
    assert.deepEqual(applyPrompt(BUILDING, "allow rentcast 0").state.apiAllowances, {});
  });

  it("to a host no provider covers are blocked even with a permission", () => {
    const allowed = applyPrompt(BUILDING, "allow rentcast 5").state;
    assert.match(checkBash(allowed, "curl -s https://example.com/data.json", "feat/5").deny ?? "", /no provider/);
  });

  it("are allowed from any line of a message, in the user's own words for the name", () => {
    const quoted = "> Should be done at the end of this issue.\n\nallow geoapify 1\nGo ahead with the sample map.";
    assert.deepEqual(applyPrompt(BUILDING, quoted).state.apiAllowances, { geoapify: 1 });
    assert.deepEqual(applyPrompt(BUILDING, "Allow Geo Apify once").state.apiAllowances, { geoapify: 1 });
    assert.deepEqual(applyPrompt(BUILDING, "allow rent cast api 2").state.apiAllowances, { rentcast: 2 });
    const both = applyPrompt(BUILDING, "allow rentcast 2\nallow geoapify 1").state;
    assert.deepEqual(both.apiAllowances, { rentcast: 2, geoapify: 1 });
    assert.deepEqual(applyPrompt(BUILDING, "> allow geoapify 1").state.apiAllowances, {}, "a quoted line");
    assert.deepEqual(applyPrompt(BUILDING, "please allow geoapify 1 later").state.apiAllowances, {}, "mid-sentence");
  });

  it("still let a gate command on the first line work beside a permission", () => {
    const tickets = walk("/start-feature x", "approve design", "approve spec #4", "approve tickets");
    const res = applyPrompt(tickets, "/build-ticket #6\nallow rentcast 2");
    assert.equal(res.state.ticket, 6);
    assert.deepEqual(res.state.apiAllowances, { rentcast: 2 });
  });

  it("no longer take the bare phrase, and say how to name the provider", () => {
    const res = applyPrompt(BUILDING, "allow api once");
    assert.deepEqual(res.state.apiAllowances, {});
    assert.match(res.note ?? "", /allow rentcast 1/);
  });

  it("still obey the other shell rules when allowed", () => {
    const allowed = applyPrompt(walk("/start-feature x"), "allow rentcast once").state;
    assert.match(
      checkBash(allowed, "curl -s https://api.rentcast.io/v1/markets > src/a.json", "main").deny ?? "",
      /read-only/,
    );
  });

  it("are part of the context every session starts with", () => {
    assert.match(sessionContext(initialState()), /allow <provider> once/);
    assert.match(sessionContext(initialState()), /rentcast, geoapify, reporails, serpapi, openrouteservice/);
    assert.match(sessionContext(initialState()), /\.cache\/api/);
  });
});
