# GitHub runners start empty. Reconstruct state from exact names before applying.
# one() fails closed on ambiguous matches. No state is uploaded to GitHub.
data "cloudflare_d1_databases" "existing" {
  account_id = var.account_id
  name       = local.db_name
}

data "cloudflare_workers" "existing" {
  account_id = var.account_id
}

data "cloudflare_zero_trust_access_applications" "existing" {
  account_id = var.account_id
  name       = local.app_name
}

data "cloudflare_zero_trust_access_policies" "existing" {
  account_id = var.account_id
}

locals {
  db_id     = one([for db in data.cloudflare_d1_databases.existing.result : db.uuid if db.name == local.db_name])
  worker_id = one([for w in data.cloudflare_workers.existing.result : w.id if w.name == local.worker_name])
  app_id    = one([for a in data.cloudflare_zero_trust_access_applications.existing.result : a.id if a.name == local.app_name])
  policy_id = one([for p in data.cloudflare_zero_trust_access_policies.existing.result : p.id if p.name == local.policy_name])
}

import {
  for_each = local.db_id[*]
  to       = cloudflare_d1_database.tracker
  id       = "${var.account_id}/${each.value}"
}

import {
  for_each = local.worker_id[*]
  to       = cloudflare_worker.tracker
  id       = "${var.account_id}/${each.value}"
}

import {
  for_each = local.app_id[*]
  to       = cloudflare_zero_trust_access_application.tracker
  id       = "accounts/${var.account_id}/${each.value}"
}

import {
  for_each = local.policy_id[*]
  to       = cloudflare_zero_trust_access_policy.members
  id       = "${var.account_id}/${each.value}"
}
