# Tutorial: Final Final in ten minutes

You launch a sneaker at $49. The night before, the price changes. You will find out what that broke, then fix it.

You need a Jira site where you are an admin, and a project whose new tasks need no extra required fields. A blank project works best. Confluence and Rovo are optional.

## 1. Install (1 min)

1. Open the installation link and pick your Jira site.
2. For Confluence, open **Atlassian Administration → Apps → Sites → your site → Connected apps → Final Final → Connections**, and connect it. Without Confluence, the app keeps the facts itself.
3. In Jira, open **Apps → Final Final**.

## 2. The guided demo (3 min)

Press **Show me**. The purple note walks you through six steps.

| Do this | You should see |
|---|---|
| **Change the price** | The desk turns orange: *Not final. 3 to check.* The launch email is left alone, because it never mentions the price. |
| Look at **Billboard poster** | *Done in Jira* is struck out, and *Its description still says $49*. |
| **Looks right** on all three | The desk turns green: *Final final.* |
| Hover a **✓ Checked** button and press **Undo** | That task is back to check. |
| **Open the page**, edit the tagline, publish, come back | Two tasks to check. Nobody touched the app. |
| **Open** the task | A new comment, and the **Final Final** panel on the right. Click its title if it is folded. |
| The **History** tab | Who changed what, and who checked what. |

## 3. Your own work (3 min)

1. Press **← Sneaker launch**, then **+ New dossier**.
2. Paste the link of a Confluence page with a two-column table, or choose **I'll type them**:

   | Fact | Value |
   |---|---|
   | Start date | Monday |
   | API limit | 100 requests |

3. Press **Create**, then **Find them for me**. The app looks for recent tasks that mention a fact or its value.
4. Untick what does not belong, and press **Link**.

## 4. Ask Rovo (1 min)

Press **Ask Rovo** at the top of Jira, pick the **Final Final** agent, and try:

- `Can we ship?`
- `What would break if the price changes?`
- `Is this text up to date? "New sneakers, only $49."` It spots the old price once the demo price has changed to $59.

## 5. From another AI tool, through MCP (2 min)

1. In **Connected apps → Final Final**, scroll to **Tools** and press **Enable tools**.
2. In your MCP client, add the server `https://mcp.atlassian.com/forge/268d8bc6-f5b4-4b73-95a5-20f383ef689b` and sign in.
3. Ask: `Check this ad with Final Final: "New sneakers, only $49."`

## What happens if…

| Case | Final Final |
|---|---|
| A task is already Done | Flags it anyway. That is the whole point. |
| The fact changes back | The tasks that were right before are right again. |
| The fact changes while you are checking | Refuses your click and shows you the newer value. |
| A fact is removed | Asks you to check the tasks that used it. |
| You link a task that already shows an old price | Flags it at once. |
| A task is deleted | Says so, and lets you unlink it. |
| You cannot see the project or the page | Shows you nothing from it. |
| You cannot edit the project | Lets you look, not change. |
| Confluence is not connected | Keeps the facts in the app. Everything else works. |
| The comments annoy you | Turn them off in the **Brief** tab. |
| The mistake is inside a file | Does not see it. It tells a person which task to open. |
