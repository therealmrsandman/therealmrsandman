# Accessibility

Accessibility matters here because people use this project in many ways: with a keyboard, a screen reader, voice control, magnification, or a plain terminal. Anyone should be able to read the docs, use the tools, and contribute. This document covers what we prioritize, what we expect from contributions, and how to report a barrier.

## Priorities

- **Keyboard use.** Everything that can be done with a mouse can be done with a keyboard, with a visible focus indicator.
- **Screen readers.** Documentation and any generated pages use real headings, lists, tables and descriptive link text. Images and diagrams have text alternatives.
- **Readable content.** Plain language, short sentences, and no information conveyed by color alone.
- **Terminal and tool output.** Output stays understandable without color, emoji, or ASCII art.
- **Language.** Docs are written in clear English. Contributions that improve clarity or add translations are welcome.

We aim for WCAG 2.2 AA on user-facing pages and documents. This is a goal, not a claim of conformance. No formal evaluation has been done yet. If one is done, we will record the scope, date, method and evaluator here.

## Contributor expectations

For any user-facing change (docs, web pages, generated output, interface text):

- Check that it works with the keyboard alone.
- Use semantic headings and lists in Markdown, and do not skip heading levels.
- Give every image a meaningful alt text, or an empty one if it is purely decorative.
- Write link text that makes sense out of context. Avoid "click here".
- Do not rely on color alone. Check contrast for any color you add.
- In your pull request, say how you checked (for example "keyboard only" or "tested with NVDA"). Screenshots are optional.

## Reporting accessibility issues

If something here is hard or impossible to use, please tell us. You do not need to share anything about yourself or any disability.

Open an issue in this repository and describe:

- What you were trying to do.
- What happened instead.
- The page or file, and the browser or operating system, if relevant.
- The assistive technology you use, if you are comfortable sharing it.

Screenshots or recordings are optional. If you cannot use GitHub issues, use the private contact method in [SECURITY.md](SECURITY.md) and mention that it is an accessibility report.

### Severity

Maintainers assign severity during triage. You do not need to.

- **Blocker:** a task cannot be completed (for example a step that cannot be reached by keyboard).
- **Major:** the task can be completed, but only with great effort or a workaround.
- **Minor:** an annoyance that does not stop the task (for example unclear link text).

### How we respond

- We acknowledge accessibility reports as soon as we can, usually within a week.
- We post updates on the issue and share workarounds when we know one.
- Blockers are handled before other work where we can.
- We will ask you to confirm the fix, if you are willing.

These are good-faith targets for a volunteer-run project, not guarantees.

## Ownership and maintenance

The project maintainers are responsible for accessibility. They triage reports, review user-facing changes against the expectations above, and revisit this document at least once a year or when the project changes significantly.
