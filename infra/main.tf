variable "account_id" {
  type = string
  validation {
    condition     = can(regex("^[a-f0-9]{32}$", var.account_id))
    error_message = "Expected a 32-character Cloudflare account ID."
  }
}

locals {
  config      = jsondecode(file("${path.module}/../wrangler.jsonc"))
  worker_name = local.config.name
  db_name     = one(local.config.d1_databases).database_name
  app_name    = "Goodbricks"
  policy_name = "Goodbricks - account members"
}

resource "cloudflare_d1_database" "tracker" {
  account_id = var.account_id
  name       = local.db_name

  lifecycle {
    prevent_destroy = true
  }
}

resource "cloudflare_worker" "tracker" {
  account_id = var.account_id
  name       = local.worker_name
  subdomain = {
    enabled          = true
    previews_enabled = false
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "cloudflare_zero_trust_access_policy" "members" {
  account_id = var.account_id
  name       = local.policy_name
  decision   = "allow"
  include = [{
    cloudflare_account_member = { account_id = var.account_id }
  }]

  lifecycle {
    prevent_destroy = true
  }
}

resource "cloudflare_zero_trust_access_application" "tracker" {
  account_id       = var.account_id
  name             = local.app_name
  type             = "self_hosted"
  session_duration = "24h"
  destinations = [{
    type      = "preview_worker"
    worker_id = cloudflare_worker.tracker.id
  }]
  policies = [{
    id         = cloudflare_zero_trust_access_policy.members.id
    precedence = 1
  }]

  lifecycle {
    prevent_destroy = true
  }
}

output "database_id" {
  value = cloudflare_d1_database.tracker.id
}

output "worker_url" {
  value = cloudflare_worker.tracker.subdomain.url
}
