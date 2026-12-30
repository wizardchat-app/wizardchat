# Contributing to WizardChat

Thanks for helping out! Bug reports, ideas, translations and code are all welcome.

## Questions and ideas

Not sure whether something is a bug, or want to talk about an idea first? Ask in our Matrix room,
[#wizardchat-app:matrix.org](https://matrix.to/#/#wizardchat-app:matrix.org).

## Reporting a bug

Open an [issue](https://gitlab.com/wizardchat/wizardchat/-/issues). Search first, someone may have reported it already.
A good bug report has:

- **What happened**, and what you expected to happen instead
- **Steps to reproduce it**, as exact as you can
- **Where**: web, desktop (Windows, macOS or Linux), iOS or Android, and the version
- **Screenshots or logs** if they help. Remove anything private, like message content or access tokens.

Please dont report security problems in a public issue. See [Security](SECURITY.md) for how to report them privately.

## Suggesting a feature

Open an [issue](https://gitlab.com/wizardchat/wizardchat/-/issues) and describe the problem it solves: what you are
trying to do. That helps us find the best solution, which may differ from the first idea.

The provided issue templates in this repository can help you write a good first issue, select them when opening a issue.

## Translating

Translations are done on [Weblate](https://hosted.weblate.org/engage/wizardchat/), not in merge requests. Weblate
sends them to this repository as merge requests, credited to you. Please dont edit the files in
`packages/i18n/locales` directly, except `en.json`: English is the source, and changes to it go through a normal merge request.

- **A new language** can be added on Weblate. It shows up in the apps once 80% of it is translated, and any strings
  still missing show in English.
- **Unclear or wrong English?** Leave a comment on the string in Weblate, or open an issue.
- **Questions** go to [#wizardchat-app:matrix.org](https://matrix.to/#/#wizardchat-app:matrix.org).

## Contributing code

- **Small fixes** (typos, obvious bugs) can go straight to a merge request.
- **Bigger changes and new features need an issue first**, so we can agree on the approach before you put time into
  it. A merge request for a large change nobody has discussed may not get merged.
- Keep a merge request to one change, link the issue, and say how you tested it.
- WizardChat runs on the web, desktop, iOS and Android. If you change or add a core feature it needs to be tested on all of those plaforms

To get started, see [Development](docs/DEVELOPMENT.md) for setting up and running the apps, and
[Working on the codebase](docs/CODEBASE.md) for where code goes and our conventions. Run `npm run check` before you
open a merge request.

## Using AI tools

> **Important:** Get to know the project and the Matrix protocol before you start building. Not everything that could
> be implemented should be, or will be. If you want a feature, open an issue and discuss it with the maintainers
> first: thats the best way to get it into the app.

- **You own what you submit.** Understand it, be able to explain it, and make sure it works.
- **The same bar applies to everyone.** Every contribution goes through the same review and checks. Merge requests that
  dont show minimal effort, like code that doesnt build or doesnt do what it says, will be closed.
- **No issues or merge requests opened by AI.** Tools and agents may not open or comment on them on their own. Do it
  yourself, after checking the work.
- **Write descriptions yourself.** Keep issues and merge requests short and in your own words. We dont have the time
  to read generated essays.

[AGENTS.md](AGENTS.md) points AI tools to the docs, so they follow this projects conventions.

## License

WizardChat is licensed under the [AGPL-3.0](LICENSE) with an [app store permission](LICENSE-APP-STORES.md). By
contributing, you agree that your contribution is licensed under both.

### Signing off your commits

If you're not a maintainer, every commit in your merge request needs a sign-off. It confirms the
[Developer Certificate of Origin](DCO): you wrote the change, or have the right to submit it under the license above, including the app store permission.

`git commit -s` adds it for you, with the name and email from your git settings:

```
Signed-off-by: Your Name <you@example.com>
```

A pseudonym is fine. Forgot it? `git rebase --signoff origin/main` adds it to every commit on your branch. Translations
from Weblate dont need one.
