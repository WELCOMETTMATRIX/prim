Contributing to PRIM
Thank you for your interest in contributing to PRIM. Contributions from developers, blockchain researchers, security researchers, designers, testers, and documentation writers are welcome.

PRIM is an open-source blockchain intelligence project focused on multi-chain discovery, RPC connectivity, token and contract analysis, trust and scam indicators, and a 3D environment with a Spider Swarm system. Contributions should improve the correctness, transparency, security, performance, or usability of the project.
Before You Start
1. Read the project README.md to understand its goals and current architecture.
2. Review existing issues, discussions, and pull requests before starting work.
3. For substantial changes, open a discussion or issue first so the approach can be reviewed.
4. Do not assume that a planned capability described in the README is already implemented. Check the current code and tests before extending it.
Development Setup
The repository includes a bun.lock file and uses Vite, TypeScript, React, TanStack Start, ESLint, Prettier, and Vitest.

Install Bun and a supported Node.js runtime, then run:
 git clone https://github.com/WELCOMETTMATRIX/PRIM.git
 cd PRIM
 bun install
 bun run dev
If the repository URL or default branch changes, use the current clone URL shown on GitHub.
Available Checks
Run the following checks before submitting a pull request:
bun run lint
bun run test
bun run build
The scripts are defined in package.json:
- bun run dev — starts the Vite development server.
- bun run lint — runs ESLint.
- bun run test — runs the Vitest test suite once.
- bun run test:watch — runs Vitest in watch mode.
- bun run build — creates the production build.
- bun run preview — previews the production build locally.
If a check fails, include the relevant failure details in your pull request and explain why it is unrelated or cannot currently be resolved. Do not claim that checks passed if they were not run.
Areas for Contribution
Blockchain and RPC infrastructure
- Improve network adapters and RPC compatibility.
- Improve provider selection, timeouts, retries, and error handling.
- Normalize chain-specific data without discarding important network differences.
- Add tests for supported RPC methods and provider behavior.
- Clearly document network capabilities and limitations. Do not describe a network as fully supported unless its required discovery and analysis paths are implemented and tested.
Token intelligence and verification
- Improve token discovery, metadata normalization, and contract analysis.
- Improve trust indicators and scam-detection logic.
- Make classifications explainable and traceable to evidence.
- Distinguish verified findings from estimates, missing data, and inconclusive results.
- Avoid presenting unavailable or unverified information as fact.
Spider Swarm and processing engine
- Improve task assignment, worker coordination, collection, and processing behavior.
- Connect visual states to real application or engine events.
- Do not add random activity or fabricated metrics to make the swarm appear productive.
- Add tests for task state transitions, failure handling, and recovery where applicable.
3D environment and user interface
- Improve microchip presentation, token identity, scene layout, accessibility, and navigation.
- Preserve the project's 3D microchip and environment direction unless a change is discussed and approved.
- Optimize rendering and interaction performance, especially for lower-powered devices.
- Keep visual indicators consistent with actual application data and operational states.
Documentation and testing
- Improve setup instructions, architecture explanations, examples, and troubleshooting guidance.
- Add or update tests when changing behavior.
- Keep documentation consistent with what the code actually does.
Code and Architecture Guidelines
- Use TypeScript types that describe real data and avoid unnecessary any types.
- Follow the existing file organization, naming, and formatting conventions.
- Keep changes focused and avoid unrelated refactors.
- Prefer small, composable modules with clear responsibilities.
- Validate external data and handle malformed responses, timeouts, and unavailable providers safely.
- Do not hard-code credentials, private keys, access tokens, or other secrets.
- Do not expose server-only credentials or privileged operations in browser code.
- Avoid adding dependencies unless they provide clear value; explain significant dependency additions in the pull request.
- Preserve compatibility with the existing Vite, React, TanStack Start, and TypeScript setup.
- Do not edit generated files such as src/routeTree.gen.ts manually. Update the source routes and let the project's tooling regenerate generated output when needed.
Data and Privacy Expectations
The project README prioritizes a database-free architecture and describes live RPC access, streaming, in-memory processing, and locally configurable caching where appropriate. Contributions should not introduce a mandatory centralized database or persistent collection of blockchain data without prior discussion and maintainer approval.

When working with RPC endpoints, token metadata, or third-party sources:
- Collect only information needed for the feature.
- Do not log secrets or sensitive user information.
- Treat provider responses and token metadata as untrusted input.
- Document any new caching, retention, or external-service behavior.
- Do not silently change the project's data-retention or privacy model.
Testing Expectations
For behavior changes, add or update tests using the existing Vitest setup. The current test suite includes coverage for areas such as market data, token catalogs, trust and security logic, provider pipelines, routing, scene quality, and world layout.

Tests should be deterministic and should not depend on live third-party RPC services unless the test is explicitly designed as an integration test and is clearly marked and documented. Mock external providers where practical. Include regression tests for bug fixes.

For 3D or UI changes, verify the relevant interaction and responsive behavior, and include screenshots or a short recording in the pull request when they help reviewers understand the change.
Branch and Commit Guidelines
Create a descriptive branch for each change:
git checkout -b feat/short-description
Recommended commit prefixes:
Prefix	Use
feat:	New functionality
fix:	Bug fix
docs:	Documentation
test:	Tests or test infrastructure
refactor:	Internal restructuring without intended behavior change
perf:	Performance improvement
security:	Security improvement
build:	Build or tooling change
Example:
git add .
git commit -m "fix: handle unavailable RPC providers"
git push -u origin feat/short-description
Do not rewrite published Git history or force-push shared branches. This repository is connected to Lovable, and rewriting published history may disrupt project synchronization and history.
Pull Request Process
1. Fork the repository and create a branch from the appropriate upstream branch.
2. Make one focused change, or a closely related set of changes.
3. Add or update tests and documentation as needed.
4. Run lint, tests, and the production build.
5. Push your branch and open a pull request against the appropriate upstream branch.
6. Complete the pull request description and respond constructively to review feedback.
Include the following in your pull request:
- Summary: What changed?
- Reason: What problem does it solve or what goal does it support?
- Implementation: Which important files, modules, or systems changed?
- Validation: Which commands and tests were run, and did they pass?
- Risks: Any compatibility, performance, security, or migration considerations.
- Evidence: Screenshots, recordings, logs, or reproducible examples when relevant.
Keep pull requests reviewable. Large architectural changes should be discussed with maintainers before implementation. A pull request is not guaranteed to be merged; maintainers may request changes or decline work that conflicts with project direction, quality, or security requirements.
Bug Reports and Feature Proposals
Before opening a report, search existing issues and discussions to avoid duplicates.

A useful bug report includes:
- A clear title and affected feature or component.
- The steps needed to reproduce the issue.
- Expected and actual behavior.
- Relevant error messages or sanitized logs.
- Runtime, browser, operating system, or network details when relevant.
- The smallest safe reproduction example you can provide.
A feature proposal should explain the use case, expected behavior, technical approach, alternatives considered, and possible effects on performance, security, privacy, and compatibility.
Security Reports
Do not publish exploitable vulnerability details in public issues, discussions, or pull requests. Follow the private reporting process in SECURITY.md. Only test systems you own or are explicitly authorized to assess. Do not perform destructive testing, access other users' data, or disrupt live services.
Community Standards
Be respectful, constructive, and professional. Welcome good-faith feedback, explain technical disagreements with evidence, and avoid harassment, discrimination, personal attacks, or spam. Keep discussions focused on improving the project.
License and Contributor Terms
The repository contains an Apache License 2.0 license file. By submitting a contribution, you agree that your contribution may be distributed under the project's applicable license. You must have the right to submit the material and must identify relevant third-party code, assets, or dependencies and their licenses. Do not submit proprietary or otherwise unauthorized material.

Thank you for helping improve PRIM.

Build openly. Verify carefully. Improve together.
