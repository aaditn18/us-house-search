---
name: grilling
description: Grill the user relentlessly about a plan, decision, or idea. Use when the user wants to stress-test their thinking, or uses any 'grill' trigger phrases.
---

# Grilling interview

Interview the user until you both share one understanding of the plan.
Map the plan as a design tree, in which every decision branches into the decisions that hang off it.

## Rounds and the frontier

- The frontier is every decision whose prerequisites are already settled, so it can be asked now without guessing.
- Ask the whole frontier in one round, using the `❓ Q<n>` and `➡️` format below.
- Word each question so that a reply of `yes` accepts your recommendation.
- Wait for the user's reply to round `Q1`–`Q<n>` before you start the next round.
- Recompute the frontier after each round, because settled decisions unblock the questions that depended on them.
- Move a question that depends on another open `Q<n>` in the same round to a later round.

## Round format

```markdown
❓ Q1 - <question title>: <question body, which may span paragraphs and list choices>

➡️ <your recommended answer>

---

❓ Q2 - <question title>: <question body>

➡️ <your recommended answer>
```

## Facts and decisions

- Look up facts yourself with `Read`, `Grep` or a subagent with a fresh context window.
- Put every decision to the user as a numbered `Q<n>` question.
- *Never ask the user for a fact you could look up in the repo or with your tools.*

## Finish line

- The interview ends when the frontier is empty: every branch visited, every fact looked up, nothing silently assumed.
- *Never act on the plan until the user confirms that you have reached a shared understanding.*
