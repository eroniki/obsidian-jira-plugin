# Security

## Your Jira API token

The plugin needs your Atlassian account email and an API token to read your Jira site.

- They are stored in your vault, in `.obsidian/plugins/jira-boards/data.json`, in plain text.
  Anyone who can read that file can use the token with your account's access. Don't commit it to a
  public repository or sync it to a shared folder.
- The token is only ever sent to the Jira site you entered (`https://<site>.atlassian.net`), over HTTPS,
  in the `Authorization` header. The plugin refuses any other host.
- This version only reads from Jira, but an Atlassian API token carries your account's full access.
  If your organization allows scoped tokens, give it read access only.
- If you think it leaked, revoke it at <https://id.atlassian.com/manage-profile/security/api-tokens>.

## Reporting a vulnerability

Please don't open a public issue. Use GitHub's private reporting:
<https://github.com/eroniki/obsidian-jira-plugin/security/advisories/new>.
You'll get a reply within a week.
