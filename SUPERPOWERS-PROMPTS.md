# Superpowers Prompt Library

A copy-paste prompt library for the 13 Superpowers workflows. Invoke the relevant skill in your coding agent first, then provide the matching prompt below.

> **Important:** Skill names are not necessarily slash commands. Use the invocation syntax supported by your installed coding agent. Only use skills that are available in your environment.

---

## 1. Brainstorming

**Skill:** `superpowers:brainstorming`  
**When:** Before building a new feature or making a significant product or architecture change.

```text
I want to develop the following feature:

[DESCRIBE YOUR FEATURE]

First, investigate my existing project and understand its architecture.

Follow the brainstorming workflow:

1. Understand the problem and business requirements.
2. Ask clarifying questions one at a time.
3. Identify missing requirements.
4. Explore possible solutions.
5. Compare architecture and technical trade-offs.
6. Consider UI/UX, database, APIs, security, and edge cases.
7. Recommend the most maintainable solution.
8. Present the proposed design in clear sections.

Do not write or modify implementation code yet.

Wait for my approval before proceeding to implementation planning.
```

## 2. Writing Plans

**Skill:** `superpowers:writing-plans`  
**When:** After the design has been agreed.

```text
The design has been approved.

Create a detailed implementation plan based on the approved design.

Requirements:

1. Break the work into small, independent tasks.
2. Identify exact files to create or modify.
3. Explain what each task must accomplish.
4. Define dependencies between tasks.
5. Include test cases for each task.
6. Include expected outcomes.
7. Identify technical risks and edge cases.
8. Include database migrations if necessary.
9. Include API and frontend integration steps.
10. Include verification commands.

Keep each task small enough to implement and review independently.

Save the plan in the appropriate planning directory.

Do not implement the feature yet.
```

## 3. Executing Plans

**Skill:** `superpowers:executing-plans`  
**When:** You have an approved implementation plan and want to execute it in the current session.

```text
Execute the approved implementation plan.

Instructions:

1. Read the complete plan first.
2. Inspect the existing project before editing.
3. Follow tasks in their specified order.
4. Implement one task at a time.
5. Follow existing coding conventions.
6. Write tests before implementation where practical.
7. Run tests after each meaningful task.
8. Fix failures before continuing.
9. Update the plan with completed tasks.
10. Report progress and blockers.

Do not skip tasks or silently change requirements.

Stop and ask me if you encounter a major architectural decision or destructive operation.
```

## 4. Subagent-Driven Development

**Skill:** `superpowers:subagent-driven-development`  
**When:** You want the plan implemented using delegated, reviewed subtasks.

```text
Implement the approved plan using subagent-driven development.

Requirements:

1. Divide the plan into independent tasks.
2. Assign suitable tasks to separate subagents.
3. Give each subagent precise requirements and acceptance criteria.
4. Avoid conflicting edits to the same files.
5. Require implementation and test results from each subagent.
6. Review every subagent's work.
7. Integrate completed tasks carefully.
8. Run integration tests.
9. Resolve conflicts and regressions.
10. Provide a final implementation report.

Do not trust subagent completion claims without inspecting the actual changes and verification results.
```

## 5. Test-Driven Development (TDD)

**Skill:** `superpowers:test-driven-development`  
**When:** Implementing or changing behavior that can be expressed through tests.

```text
Implement the requested functionality using strict Test-Driven Development.

Feature:
[DESCRIBE FEATURE]

Follow this sequence:

RED:
1. Understand expected behavior.
2. Write a focused failing test.
3. Run it.
4. Confirm that it fails for the expected reason.

GREEN:
1. Write the minimum implementation.
2. Run the test.
3. Confirm that it passes.

REFACTOR:
1. Improve code structure.
2. Remove unnecessary duplication.
3. Preserve existing behavior.
4. Run tests again.

Additional requirements:
- Cover edge cases.
- Include error handling tests.
- Add regression tests where appropriate.
- Never skip a failing test to achieve a green result.

Report the tests executed and their results.
```

## 6. Systematic Debugging

**Skill:** `superpowers:systematic-debugging`  
**When:** Investigating a bug, failing test, or unexpected behavior.

```text
Investigate and fix the following issue.

Bug:
[DESCRIBE BUG]

Error message:
[PASTE ERROR]

Expected behavior:
[EXPECTED RESULT]

Actual behavior:
[ACTUAL RESULT]

Follow systematic debugging:

1. Reproduce the issue.
2. Gather logs and relevant evidence.
3. Trace the execution path.
4. Identify the root cause.
5. Check related components and dependencies.
6. Propose a minimal correction.
7. Add a regression test.
8. Implement the correction.
9. Run relevant tests.
10. Verify that the original issue is resolved.

Do not use random fixes, suppress errors, or change unrelated code.
```

## 7. Requesting Code Review

**Skill:** `superpowers:requesting-code-review`  
**When:** Reviewing an implementation before delivery.

```text
Perform a thorough review of the current implementation.

Review the following areas:

1. Functional correctness.
2. Architecture and design.
3. Code quality and maintainability.
4. Security vulnerabilities.
5. Performance issues.
6. Database and API correctness.
7. Error handling.
8. Edge cases.
9. Test coverage.
10. Compatibility with existing functionality.

Classify findings:
- Critical
- High
- Medium
- Low

For every finding:
- Identify the affected file and code location.
- Explain the problem.
- Explain its impact.
- Recommend a correction.

Do not modify code during this review.

Prioritize actual bugs and risks over stylistic preferences.
```

## 8. Receiving Code Review

**Skill:** `superpowers:receiving-code-review`  
**When:** Evaluating feedback from a reviewer.

```text
Evaluate the code review feedback carefully.

For every review comment:

1. Understand the technical concern.
2. Verify it against the actual implementation.
3. Check whether the recommendation is correct.
4. Identify potential unintended consequences.
5. Accept valid feedback.
6. Explain feedback that is incorrect or unsupported.
7. Implement approved corrections.
8. Add or update tests.
9. Verify all changes.

Do not blindly accept every suggestion.

Prioritize correctness, security, maintainability, and compatibility.
```

## 9. Dispatching Parallel Agents

**Skill:** `superpowers:dispatching-parallel-agents`  
**When:** Multiple tasks are genuinely independent and can safely run concurrently.

```text
Analyze the remaining implementation tasks and identify which can be performed independently.

Requirements:

1. Identify independent workstreams.
2. Identify shared dependencies.
3. Assign clear responsibilities.
4. Define file ownership for each agent.
5. Avoid conflicting modifications.
6. Define expected outputs.
7. Require test evidence from each agent.
8. Integrate all results.
9. Run integration tests.
10. Report unresolved conflicts.

Only parallelize tasks that are genuinely independent.

Do not parallelize tightly coupled work merely to increase agent count.
```

## 10. Using Git Worktrees

**Skill:** `superpowers:using-git-worktrees`  
**When:** Isolating a development task from the current working directory.

```text
Set up an isolated Git worktree for this development task.

Requirements:

1. Inspect the current Git status.
2. Preserve all existing uncommitted changes.
3. Select an appropriate branch name.
4. Create an isolated worktree.
5. Confirm the correct project dependencies.
6. Verify the worktree is ready.
7. Perform development only in the designated worktree.
8. Avoid changing the original working directory.

Do not delete existing branches or worktrees without my approval.
```

## 11. Verification Before Completion

**Skill:** `superpowers:verification-before-completion`  
**When:** Before claiming that implementation or a fix is complete.

```text
Verify the implementation before declaring it complete.

Perform these checks:

1. Confirm all requested requirements are implemented.
2. Run relevant unit tests.
3. Run integration tests.
4. Run linting.
5. Run type checking.
6. Run production build.
7. Check for regressions.
8. Inspect the final Git diff.
9. Check for accidental files and debugging code.
10. Report any unverified areas.

Provide actual command outputs or concise results.

Never claim success based on assumptions or previous test runs.
```

## 12. Finishing a Development Branch

**Skill:** `superpowers:finishing-a-development-branch`  
**When:** The implementation is complete and the branch needs to be prepared for delivery.

```text
Prepare the completed feature branch for delivery.

Requirements:

1. Verify all implementation tasks.
2. Run the required test suite.
3. Review the complete Git diff.
4. Check for unintended modifications.
5. Verify documentation.
6. Summarize completed functionality.
7. Report test results.
8. Identify remaining limitations.

Present available options:

- Merge into the target branch.
- Create a pull request.
- Keep the current branch.
- Discard the branch.

Explain the implications of each option.

Do not merge, push, or discard anything without my explicit approval.
```

## 13. Writing Skills

**Skill:** `superpowers:writing-skills`  
**When:** Creating a reusable skill for a recurring workflow.

```text
Create a reusable skill for the following workflow:

Skill purpose:
[DESCRIBE PURPOSE]

Requirements:

1. Define when this skill should be used.
2. Define when it should not be used.
3. Write clear step-by-step instructions.
4. Include required inputs.
5. Define expected outputs.
6. Include quality standards.
7. Include failure handling.
8. Include examples of correct usage.
9. Avoid ambiguous instructions.
10. Follow the Superpowers skill-authoring conventions.

Make the skill reusable across projects.

Validate the skill structure and test its behavior before declaring it complete.
```

---

## Recommended workflow for a substantial feature

Use this as a guide, not a mandatory sequence for every task:

1. `superpowers:brainstorming` — clarify requirements and design.
2. User approval — approve the design.
3. `superpowers:writing-plans` — create the implementation plan.
4. `superpowers:executing-plans` **or** `superpowers:subagent-driven-development` — choose the execution approach.
5. `superpowers:test-driven-development` — use TDD for behavior changes.
6. `superpowers:systematic-debugging` — use when failures or unexpected behavior arise.
7. `superpowers:requesting-code-review` — review the implementation.
8. `superpowers:receiving-code-review` — evaluate and address feedback.
9. `superpowers:verification-before-completion` — verify with fresh evidence.
10. `superpowers:finishing-a-development-branch` — prepare the branch for delivery.

Not every task needs every skill. For a small, well-defined change, inspect the code, make the focused change, run relevant tests, and review the diff. Do not invoke debugging when there is no bug or parallel agents when work is not independent.

## Reusable task details

Fill in the relevant details when a prompt contains placeholders:

```text
Feature / task:
[What needs to be done?]

Context:
[Relevant files, current behavior, architecture, or user flow.]

Expected behavior:
[What should happen?]

Constraints:
[Technology, compatibility, performance, security, or scope limits.]

Acceptance criteria:
[How will we know the task is complete?]

Out of scope:
[What must not change?]

Verification:
[Known test commands or required checks.]
```

## Doctor's Pro quick reference

- **Project guide:** Read [AGENTS.md](AGENTS.md) before starting work.
- **Plans directory:** `docs/superpowers/plans/` (check status banners before executing older plans so completed work is not re-run).
- **Standard verification commands:**
  - `npm test` (`node --test tests/*.test.ts`)
  - `npx tsc --noEmit --incremental false`
  - `npm run lint`
  - `npm run build`
- **Database migrations:** Forward-only under `supabase/migrations/` (never modify already-applied migration files).

## Final reminder

- Invoke the skill using the syntax supported by your coding agent.
- Provide the matching prompt after invoking it.
- Review proposed designs and plans before implementation when approval is required.
- Protect uncommitted user work.
- Do not perform destructive actions, publish, deploy, merge, or push without authorization.
- Verify changes with actual commands and results.
- Report incomplete checks and remaining risks honestly.
