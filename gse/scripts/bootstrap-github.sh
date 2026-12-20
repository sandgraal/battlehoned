#!/usr/bin/env bash
# One-time repository settings for sandgraal/GSE-Architect. Idempotent; re-run safely.
# Run by the repository owner or the conductor after the harness PR merges.
# Everything here is reversible in the GitHub UI.
set -euo pipefail

REPO="${REPO:-sandgraal/GSE-Architect}"
RULESET_FILE="$(dirname "$0")/../.github/rulesets/main.json"

echo "→ merge strategy: squash only, delete branch on merge, auto-merge allowed"
gh api -X PATCH "repos/$REPO" --silent \
  -F allow_squash_merge=true -F allow_merge_commit=false -F allow_rebase_merge=false \
  -F delete_branch_on_merge=true -F allow_auto_merge=true \
  -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=PR_BODY

echo "→ Actions: default GITHUB_TOKEN read-only; workflows cannot approve PRs"
gh api -X PUT "repos/$REPO/actions/permissions/workflow" --silent \
  -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false

echo "→ secret scanning + push protection, dependabot security updates"
gh api -X PATCH "repos/$REPO" --silent --input - <<'JSON'
{"security_and_analysis":{"secret_scanning":{"status":"enabled"},"secret_scanning_push_protection":{"status":"enabled"}}}
JSON
gh api -X PUT "repos/$REPO/vulnerability-alerts" --silent
gh api -X PUT "repos/$REPO/automated-security-fixes" --silent

echo "→ ruleset 'main' from $RULESET_FILE"
existing=$(gh api "repos/$REPO/rulesets" --jq '.[] | select(.name=="main") | .id')  # a failed list call aborts (set -e): never create a duplicate
if [ -n "$existing" ]; then
  gh api -X PUT "repos/$REPO/rulesets/$existing" --silent --input "$RULESET_FILE"
  echo "   updated ruleset $existing"
else
  gh api -X POST "repos/$REPO/rulesets" --silent --input "$RULESET_FILE"
  echo "   created ruleset"
fi

echo "→ labels"
for spec in "ticket:0e8a16:agent-sized unit of work" "bug:d73a4a:something is wrong" "blocked:b60205:needs the owner" "harness:5319e7:agent harness or CI" "patch-day:fbca04:WoW patch or GSE release maintenance"; do
  IFS=: read -r name color desc <<<"$spec"
  gh label create "$name" --repo "$REPO" --color "$color" --description "$desc" --force >/dev/null
done

echo "→ GitHub Pages: build from the 'Deploy to GitHub Pages' workflow"
# This is the way Pages gets enabled for this repository. The workflow
# (.github/workflows/pages.yml) does not enable it: actions/configure-pages'
# `enablement` input needs a token other than the workflow's GITHUB_TOKEN, so
# the workflow only reads the existing site and its build job fails with "Get
# Pages site failed" until this has run once. A *private* repository needs
# GitHub Pro or better to serve Pages at all; on the Free plan both calls fail
# and the preview does not exist until the repo is public or the plan changes.
if gh api -X POST "repos/$REPO/pages" --silent -f build_type=workflow; then
  echo "   enabled Pages (workflow build)"
elif gh api -X PUT "repos/$REPO/pages" --silent -f build_type=workflow; then
  echo "   Pages already enabled; build type set to workflow"
else
  echo "   could not configure Pages; see the GitHub API errors above (a private repo on the Free plan needs GitHub Pro or better)" >&2
fi
echo "→ read-back"
gh api "repos/$REPO/rulesets" --jq '.[] | "   ruleset \(.name) enforcement=\(.enforcement)"'
gh repo view "$REPO" --json squashMergeAllowed,mergeCommitAllowed,rebaseMergeAllowed,deleteBranchOnMerge \
  --jq '"   squash=\(.squashMergeAllowed) merge=\(.mergeCommitAllowed) rebase=\(.rebaseMergeAllowed) deleteOnMerge=\(.deleteBranchOnMerge)"'
echo "done. Remaining owner steps: add the ANTHROPIC_API_KEY secret (gh secret set ANTHROPIC_API_KEY)."
