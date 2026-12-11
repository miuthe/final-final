# Final Final

**Jira says done. The price changed. Jira still says done.**

Final Final is a Forge app for Jira and Confluence. It knows which tasks rely on which facts (a price, a date, a slogan). When a fact changes, it reopens the question on exactly those tasks, including the ones already marked Done, and gives one verdict: **Not final**, or **Final final**.

**[Watch the 90-second demo on YouTube](https://youtu.be/4AHgDLm5D5M)**

![The app says Not final: three tasks to check, one of them already done in Jira](docs/not-final.png)

*The real interface, with sample data.*

## Try it in one minute

1. Install the app on a Jira site. Connecting Confluence is optional.
2. In Jira, open **Apps → Final Final**.
3. Press **Try the demo**. It adds four sample tasks to the project you pick, plus a Confluence page if Confluence is connected.
4. Press **Change the price**. Three tasks out of four need a look, and one of them was already Done.
5. Press **Mark checked** on each one. Final final.

Use a Jira project whose new tasks need no extra required fields.

Want every feature and edge case? Follow the [ten-minute tutorial](TUTORIAL.md).

## Use your own

1. Put your facts in a Confluence table with two columns, the fact and its value. Or type them in the app.
2. Press **Next: find the tasks**. The app proposes the recent tasks that mention those facts, and you confirm.
3. Change the table whenever you like. Every task that relies on the change gets a comment and shows up under **Not final**.

## What it does not do

It does not open your files. It compares the facts, and it spots old values written in a task's title and description. A person always makes the call, which is why there is a **Mark checked** button.

## Ask Rovo

Pick the **Final Final** agent and ask:

- *Can we ship?*
- *What would break if the price changes?*
- *Is this text up to date? "New sneakers, only $49."*

## Use it from any AI tool (MCP)

AI tools write fast, and sometimes with last week's price. Final Final exposes three read-only tools:

| Tool | Answers |
|---|---|
| `get-verdict` | Can this ship, and if not, what is left to check? |
| `get-impact` | Which tasks would a change affect? |
| `check-text` | Does this draft still use an old price, date or name? |

1. A site admin opens **Atlassian Administration → Apps → Sites → your site → Connected apps → Final Final** and presses **Enable tools**.
2. Add the server to your MCP client: `https://mcp.atlassian.com/forge/268d8bc6-f5b4-4b73-95a5-20f383ef689b`
3. Sign in when asked. Answers follow your own Jira permissions.

[`skills/final-final/SKILL.md`](skills/final-final/SKILL.md) teaches an AI tool when to call them.

## How it is built

- **Forge Custom UI**: a Jira page and a panel inside each task.
- **Confluence event**: a page edit updates the brief, with nobody opening the app.
- **Rovo agent, actions and MCP server**: the same three tools everywhere.
- **Forge storage**: everything stays on Atlassian. No outside server, and no names stored.
- `src/core.js` is pure logic, `src/service.js` is the app, `src/index.js` connects it to Forge.

```
npm install
npm test           # 28 tests, against a fake Jira and Confluence
npm run preview    # open preview/out/index.html to see the interface without Jira
npm run build      # then: forge deploy
```

## Licence

Code: MIT. Fonts: League Gothic and Inter Tight, SIL Open Font License 1.1.
